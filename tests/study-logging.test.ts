import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import type { StudyEvent } from "@/domain/study";
import { participantCodeSchema, studyEventSchema } from "@/domain/study";
import { StudyFileRepository } from "@/repositories/study/StudyFileRepository";
import { deriveCandidateObjectLinks } from "@/features/study/study-store";
import { validateStudyRequest } from "@/app/api/study/common";

const directories: string[] = [];
const originalStudyMode = process.env.COSPACE_STUDY_MODE;

afterEach(async () => {
  if (originalStudyMode === undefined) delete process.env.COSPACE_STUDY_MODE;
  else process.env.COSPACE_STUDY_MODE = originalStudyMode;
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function baselineInput(placedUnits = [
  { id: "placed-b", spaceUnitId: "unit-b", row: 2, col: 2, rotationDeg: 0 },
  { id: "placed-a", spaceUnitId: "unit-a", row: 1, col: 1, rotationDeg: 0 }
]) {
  return {
    snapshotId: "snapshot-baseline-test",
    kind: "baseline" as const,
    capturedAt: "2026-08-23T00:00:00.000Z",
    projectId: "project-study",
    designId: "baseline-design",
    placedUnits,
    analysisState: {
      visibilityProbes: [],
      spatialAnalysisParameters: {
        sunlight: { azimuthDeg: 135, elevationDeg: 42 },
        wind: { directionDeg: 315, referenceSpeed: 4 },
        visibility: { defaultEyeHeightM: 1.6 }
      }
    },
    title: "Frozen baseline",
    nextInstanceNumberBySpaceUnitId: { "unit-a": 2, "unit-b": 2 }
  };
}

function event(sessionId: string, eventId: string, eventType: StudyEvent["eventType"], clientSequence: number, payload: Record<string, unknown> = {}): StudyEvent {
  return {
    schemaVersion: "1.1",
    eventId,
    sessionId,
    participantCode: "PILOT1",
    clientRunId: "run-12345678",
    clientRunOrdinal: 1,
    clientSequence,
    stage: "manual",
    clientTimestamp: "2026-08-23T00:00:01.000Z",
    sessionElapsedMs: clientSequence * 1000,
    stageElapsedMs: clientSequence * 1000,
    projectId: "project-study",
    designId: "study-design-pilot1",
    eventType,
    payload
  };
}

function phaseSnapshot(kind: "manual-end" | "assistant-end" | "final", revision: string) {
  return {
    snapshotId: `snapshot-${kind}-test`, kind, capturedAt: "2026-08-23T00:00:02.000Z",
    projectId: "project-study", designId: "study-design-pilot1", workingRevisionId: revision,
    placedUnits: baselineInput().placedUnits,
    analysisState: baselineInput().analysisState
  };
}

describe("formative Study logging", () => {
  it("accepts only anonymous participant codes and strict semantic events", () => {
    expect(participantCodeSchema.parse("pilot1")).toBe("PILOT1");
    expect(participantCodeSchema.safeParse("张三").success).toBe(false);
    expect(studyEventSchema.safeParse(event("study-12345678", "event-12345678", "candidate.rejected", 1)).success).toBe(true);
  });

  it("guards Study APIs by feature flag, localhost, and same origin", () => {
    delete process.env.COSPACE_STUDY_MODE;
    expect(validateStudyRequest(new Request("http://127.0.0.1/api/study/baselines"))?.status).toBe(404);
    process.env.COSPACE_STUDY_MODE = "1";
    expect(validateStudyRequest(new Request("http://192.168.1.10/api/study/baselines"))?.status).toBe(403);
    expect(validateStudyRequest(new Request("http://127.0.0.1/api/study/baselines", { headers: { origin: "https://example.com" } }))?.status).toBe(403);
    expect(validateStudyRequest(new Request("http://127.0.0.1/api/study/baselines", { headers: { origin: "http://127.0.0.1" } }))).toBeUndefined();
    expect(validateStudyRequest(new Request("http://localhost:3000/api/study/baselines", {
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" }
    }))).toBeUndefined();
    expect(validateStudyRequest(new Request("http://localhost:3000/api/study/baselines", {
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3001" }
    }))?.status).toBe(403);
  });

  it("locks equivalent baselines to one digest and deduplicates retried events with server ordering", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const first = await repository.saveBaseline(baselineInput());
    const second = await repository.saveBaseline(baselineInput([...baselineInput().placedUnits].reverse()));
    expect(first.baselineHash).toBe(second.baselineHash);
    expect(first.baselineId).toBe(second.baselineId);

    const session = await repository.startSession({
      participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1",
      baselineId: first.baselineId, baselineHash: first.baselineHash, consentConfirmed: true
    });
    const opened = event(session.sessionId, "event-opened-1234", "evidence.opened", 1, { evidenceId: "score" });
    const rejected = event(session.sessionId, "event-rejected-1", "candidate.rejected", 2, { candidateId: "candidate-1" });
    const firstBatch = await repository.appendEvents(session.sessionId, [opened, rejected]);
    const retry = await repository.appendEvents(session.sessionId, [opened]);
    expect(firstBatch.acknowledged.map((item) => item.serverSequence)).toEqual([1, 2]);
    expect(retry.acknowledged[0].serverSequence).toBe(1);

    await repository.complete(session.sessionId, "pilot");
    const stored = await repository.getSession(session.sessionId);
    expect(stored.lastServerSequence).toBe(2);
    const bundle = await repository.exportBundle(session.sessionId);
    expect(bundle.summary).toMatchObject({
      stagesAreContinuousTrajectory: true,
      counts: { rawEvidenceOpens: 1, explicitlyRejected: 1, participantAbandoned: 0 }
    });
    expect(bundle.eventsJsonl.trim().split(/\r?\n/)).toHaveLength(2);
  });

  it("keeps rejected, abandoned, and stale outcomes separate in derived reports", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const baseline = await repository.saveBaseline(baselineInput());
    const session = await repository.startSession({ participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1", baselineId: baseline.baselineId, baselineHash: baseline.baselineHash, consentConfirmed: true });
    await repository.appendEvents(session.sessionId, [
      event(session.sessionId, "event-reject-123", "candidate.rejected", 1),
      event(session.sessionId, "event-abandon-12", "candidate.abandoned", 2),
      event(session.sessionId, "event-stale-1234", "candidate.stale", 3)
    ]);
    const summary = await repository.deriveReports(session.sessionId) as { counts: Record<string, number> };
    expect(summary.counts).toMatchObject({ explicitlyRejected: 1, participantAbandoned: 1, staleOrInvalidated: 1 });
  });

  it("keeps PILOT sessions classified as pilot", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const baseline = await repository.saveBaseline(baselineInput());
    const session = await repository.startSession({ participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1", baselineId: baseline.baselineId, baselineHash: baseline.baselineHash, consentConfirmed: true });
    await expect(repository.classify(session.sessionId, "invalid")).rejects.toThrow("STUDY_PILOT_CLASSIFICATION_LOCKED");
    expect((await repository.getSession(session.sessionId)).classification).toBe("pilot");
  });

  it("links later manual changes only to accepted Candidates that touch the same placement", () => {
    const links = deriveCandidateObjectLinks([
      { decisionEventId: "decision-a", candidateId: "candidate-a", candidateOptionId: "option-a", affectedPlacementIds: ["placed-a", "placed-b"] },
      { decisionEventId: "decision-c", candidateId: "candidate-c", affectedPlacementIds: ["placed-c"] }
    ], ["placed-b", "placed-z"]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ lineage: { candidateId: "candidate-a" }, overlap: ["placed-b"] });
  });

  it("derives a passing data-integrity report and a complete ZIP for a closed lifecycle", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const baseline = await repository.saveBaseline(baselineInput());
    const session = await repository.startSession({ participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1", baselineId: baseline.baselineId, baselineHash: baseline.baselineHash, consentConfirmed: true });
    const manual = phaseSnapshot("manual-end", "revision-manual");
    const assistant = phaseSnapshot("assistant-end", "revision-assistant");
    const final = phaseSnapshot("final", "revision-final");
    await repository.saveSnapshot(session.sessionId, manual);
    await repository.saveSnapshot(session.sessionId, assistant);
    await repository.saveSnapshot(session.sessionId, final);
    await repository.appendEvents(session.sessionId, [
      event(session.sessionId, "event-stage-manual", "stage.ended", 1, { snapshotId: manual.snapshotId, finalRevisionId: manual.workingRevisionId }),
      { ...event(session.sessionId, "event-stage-assist", "stage.ended", 2, { snapshotId: assistant.snapshotId, finalRevisionId: assistant.workingRevisionId }), workingRevisionId: assistant.workingRevisionId },
      { ...event(session.sessionId, "event-stage-final", "stage.ended", 3, { snapshotId: final.snapshotId, finalRevisionId: final.workingRevisionId }), workingRevisionId: final.workingRevisionId },
      { ...event(session.sessionId, "event-query-failed", "assistant.query_submitted", 4, { turnId: "turn-failed", requestId: "request-failed", message: "测试真实失败" }), workingRevisionId: final.workingRevisionId },
      { ...event(session.sessionId, "event-request-failed", "assistant.request_failed", 5, { turnId: "turn-failed", requestId: "request-failed", failureCode: "timeout" }), workingRevisionId: final.workingRevisionId },
      { ...event(session.sessionId, "event-session-done", "session.completed", 6, { pendingQueueCountAtCompletion: 0 }), workingRevisionId: final.workingRevisionId }
    ].map((item, index) => index === 0 ? { ...item, workingRevisionId: manual.workingRevisionId } : item));
    const summary = await repository.deriveReports(session.sessionId);
    expect(summary.quality).toMatchObject({ status: "pass", failedChecks: [] });
    expect(summary.studyIntegrity.status).toBe("pass");
    expect(summary.observedOutcomes).toMatchObject({ assistantFailures: 1 });
    const zip = await repository.exportZip(session.sessionId);
    const archive = await JSZip.loadAsync(zip);
    expect(Object.keys(archive.files)).toEqual(expect.arrayContaining([
      "session.json", "summary.json", "events.jsonl", "timeline.csv", "agent-interactions.csv", "interaction-traces.csv",
      "snapshots/baseline.json", "snapshots/manual-end.json", "snapshots/assistant-end.json", "snapshots/final.json"
    ]));
  }, 15_000);

  it("fails data integrity for duplicate client order, elapsed rollback, open lifecycles, and missing Candidate lineage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const baseline = await repository.saveBaseline(baselineInput());
    const session = await repository.startSession({ participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1", baselineId: baseline.baselineId, baselineHash: baseline.baselineHash, consentConfirmed: true });
    const first = { ...event(session.sessionId, "event-open-integrity", "evidence.opened", 1, { evidenceViewId: "evidence-view-open" }), sessionElapsedMs: 2_000 };
    const second = { ...event(session.sessionId, "event-preview-integrity", "candidate.preview_opened", 1, { candidatePreviewViewId: "preview-view-open" }), sessionElapsedMs: 1_000 };
    await repository.appendEvents(session.sessionId, [
      first,
      second,
      { ...event(session.sessionId, "event-lineage-integrity", "candidate.generated", 2, { candidateId: "candidate-missing-source" }), sessionElapsedMs: 3_000 }
    ]);
    const summary = await repository.deriveReports(session.sessionId);
    expect(summary.quality.status).toBe("fail");
    expect(summary.quality.checks).toMatchObject({
      clientSequenceUniqueAndIncreasing: false,
      sessionElapsedMonotonic: false,
      evidenceLifecycleClosed: false,
      candidatePreviewLifecycleClosed: false,
      candidateLineageComplete: false
    });
  }, 15_000);

  it("builds one-row ID-linked traces without inferring a participant reason", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const baseline = await repository.saveBaseline(baselineInput());
    const session = await repository.startSession({ participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1", baselineId: baseline.baselineId, baselineHash: baseline.baselineHash, consentConfirmed: true });
    await repository.appendEvents(session.sessionId, [
      event(session.sessionId, "event-query-trace", "assistant.query_submitted", 1, { turnId: "turn-a", requestId: "request-a", message: "改善绿化" }),
      event(session.sessionId, "event-response-trace", "assistant.response_received", 2, { turnId: "turn-a", requestId: "request-a", responseType: "intent", evidenceRefs: ["ev_indicator_green-ratio"] }),
      event(session.sessionId, "event-generated-trace", "candidate.generated", 3, { sourceTurnId: "turn-a", sourceRequestId: "request-a", proposalId: "proposal-a", interpretedGoalIds: ["goal-a"], candidateId: "candidate-a", candidateOptionIds: ["option-a"], operationIds: ["operation-a"] }),
      event(session.sessionId, "event-inspected-trace", "candidate.inspected", 4, { candidateId: "candidate-a", candidateOptionId: "option-a" }),
      event(session.sessionId, "event-accepted-trace", "candidate.accepted", 5, { candidateId: "candidate-a", candidateOptionId: "option-a", decisionLifecycleReason: "participant_clicked_accept", layoutTransactionId: "transaction-a", resultingRevisionId: "revision-a", affectedPlacementIds: ["placed-a"] })
    ]);
    const bundle = await repository.exportBundle(session.sessionId);
    const lines = bundle.interactionTracesCsv.trim().split(/\r?\n/);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("candidate-a");
    expect(lines[1]).toContain("participant_clicked_accept");
    expect(lines[1].endsWith('\"\",\"\",\"\"')).toBe(true);
  }, 15_000);

  it("freezes event intake after completion while acknowledging replays and allowing classification", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cospace-study-"));
    directories.push(directory);
    const repository = new StudyFileRepository(directory);
    const baseline = await repository.saveBaseline(baselineInput());
    const session = await repository.startSession({ participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1", baselineId: baseline.baselineId, baselineHash: baseline.baselineHash, consentConfirmed: true });
    await repository.appendEvents(session.sessionId, [
      event(session.sessionId, "event-completed-gate", "session.completed", 1, { pendingQueueCountAtCompletion: 0 })
    ]);
    const result = await repository.appendEvents(session.sessionId, [
      event(session.sessionId, "event-noise-after", "evidence.opened", 2, { evidenceViewId: "evidence-view-noise" }),
      event(session.sessionId, "event-completed-gate", "session.completed", 1, { pendingQueueCountAtCompletion: 0 }),
      event(session.sessionId, "event-classified-after", "session.classified", 2, { classification: "pending_review", reason: "post-completion review" })
    ]);
    expect(result.acknowledged.map((item) => item.eventId)).toEqual(["event-completed-gate", "event-classified-after"]);
    const bundle = await repository.exportBundle(session.sessionId);
    const stored = bundle.eventsJsonl.trim().split(/\r?\n/).map((line) => JSON.parse(line) as StudyEvent);
    expect(stored.map((item) => item.eventType)).toEqual(["session.completed", "session.classified"]);
    expect((await repository.getSession(session.sessionId)).lastServerSequence).toBe(2);
  });

  it("drops new client events after completion and stops registering evidence views", async () => {
    const { useStudyStore } = await import("@/features/study/study-store");
    const { openStudyEvidence } = await import("@/features/study/study-view-lifecycle");
    useStudyStore.setState({
      active: {
        session: {
          sessionId: "study-completed", participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1",
          baselineId: "baseline-abc", stage: "completed", classification: "pilot", consentConfirmed: true,
          startedAt: "2026-08-23T00:00:00.000Z", completedAt: "2026-08-23T00:01:00.000Z", lastServerSequence: 1,
          reproducibility: { appVersion: "0.1.0", gitCommit: "abc123", trackedWorkingTreeDirty: false, studyReleaseId: "ICHEC2026-study-v1", studySchemaVersion: "1.1", protocolVersion: "study-protocol-v1", baselineId: "baseline-abc", baselineHash: "a".repeat(64), agentProvider: "deepseek", configuredModelName: "deepseek-v4-flash", modelConfig: { timeoutMs: 25000 }, promptTemplateVersion: "decision-intent-v1", promptTemplateHash: "b".repeat(64), languageInterpreterVersion: "decision-intent-v1", semanticContextVersion: "decision-semantic-context-v3", plannerVersion: "bounded-deterministic-planner-v1", proposalSchemaVersion: "1.3.0", metricExplanationCatalogVersion: "metric-explanation-v1", metricExplanationCatalogHash: "c".repeat(64) }
        },
        clientRunId: "run-completed", clientRunOrdinal: 1, clientSequence: 3,
        sessionElapsedMs: 60_000, stageElapsedMs: 10_000, hasAssistantExposure: true, acceptedCandidates: []
      },
      writerAvailable: true
    });
    await expect(useStudyStore.getState().record("evidence.opened", { evidenceId: "score" })).resolves.toBeUndefined();
    expect(openStudyEvidence("score", { evidenceId: "score" })).toBeUndefined();
  });

  it("does not emit an orphan close when the open event was never recorded", async () => {
    const { useStudyStore } = await import("@/features/study/study-store");
    const lifecycle = await import("@/features/study/study-view-lifecycle");
    useStudyStore.setState({
      active: {
        session: {
          sessionId: "study-open", participantCode: "PILOT1", projectId: "project-study", designId: "study-design-pilot1",
          baselineId: "baseline-abc", stage: "manual", classification: "pilot", consentConfirmed: true,
          startedAt: "2026-08-23T00:00:00.000Z", lastServerSequence: 0,
          reproducibility: { appVersion: "0.1.0", gitCommit: "abc123", trackedWorkingTreeDirty: false, studyReleaseId: "ICHEC2026-study-v1", studySchemaVersion: "1.1", protocolVersion: "study-protocol-v1", baselineId: "baseline-abc", baselineHash: "a".repeat(64), agentProvider: "deepseek", configuredModelName: "deepseek-v4-flash", modelConfig: { timeoutMs: 25000 }, promptTemplateVersion: "decision-intent-v1", promptTemplateHash: "b".repeat(64), languageInterpreterVersion: "decision-intent-v1", semanticContextVersion: "decision-semantic-context-v3", plannerVersion: "bounded-deterministic-planner-v1", proposalSchemaVersion: "1.3.0", metricExplanationCatalogVersion: "metric-explanation-v1", metricExplanationCatalogHash: "c".repeat(64) }
        },
        clientRunId: "run-open", clientRunOrdinal: 1, clientSequence: 1,
        sessionElapsedMs: 1_000, stageElapsedMs: 1_000, hasAssistantExposure: false, acceptedCandidates: []
      },
      writerAvailable: false
    });
    const state = useStudyStore.getState();
    const spy = vi.spyOn(state, "record");
    lifecycle.openStudyEvidence("score", { evidenceId: "score" });
    await Promise.resolve();
    await Promise.resolve();
    useStudyStore.setState({ writerAvailable: true });
    await lifecycle.closeStudyEvidence("score", "ui_closed");
    expect(spy).toHaveBeenCalledWith("evidence.opened", expect.anything(), undefined);
    expect(spy).not.toHaveBeenCalledWith("evidence.closed", expect.anything(), undefined);
    spy.mockRestore();
  });
});
