import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile, appendFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import packageJson from "@/package.json";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import { DecisionInterpreterPromptV1 } from "@/engines/decision-engine/decision-interpreter-prompt";
import { DECISION_SEMANTIC_CONTEXT_VERSION, METRIC_EXPLANATION_CATALOG_VERSION, staticMetricExplanationCatalog } from "@/engines/decision-engine/metric-explanation-catalog";
import { JsonProjectRepository } from "@/repositories/json/JsonProjectRepository";
import type {
  StudyBaseline, StudyEvent, StudyLayoutSnapshot, StudyReproducibilityMetadata,
  StudySessionClassification, StudySessionRecord
} from "@/domain/study";
import { STUDY_PROTOCOL_VERSION, STUDY_SCHEMA_VERSION, studyEventSchema } from "@/domain/study";

type SessionStartInput = {
  participantCode: string;
  projectId: string;
  designId: string;
  baselineId: string;
  baselineHash: string;
  consentConfirmed: true;
};

const sessionLocks = new Map<string, Promise<unknown>>();

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => [key, canonicalize(item)]));
}

export function sha256Canonical(value: unknown) {
  return createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}

function safeGit(args: string[]) {
  try {
    return execFileSync("git", args, { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function csv(value: unknown) {
  const text = value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function dateFolderPart(value: string) {
  return value.slice(0, 10);
}

function assertChild(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("STUDY_PATH_OUTSIDE_ROOT");
}

async function withSessionLock<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
  const previous = sessionLocks.get(sessionId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(operation);
  sessionLocks.set(sessionId, next);
  try {
    return await next;
  } finally {
    if (sessionLocks.get(sessionId) === next) sessionLocks.delete(sessionId);
  }
}

export async function collectStudyReproducibility(baseline: StudyBaseline): Promise<StudyReproducibilityMetadata> {
  const gitCommit = safeGit(["rev-parse", "HEAD"]);
  const gitTag = safeGit(["describe", "--tags", "--exact-match", "HEAD"]);
  const trackedChanges = safeGit(["status", "--porcelain", "--untracked-files=no"]);
  const project = await new JsonProjectRepository().getProject(baseline.projectId);
  const metricExplanationCatalog = project ? staticMetricExplanationCatalog(project) : [];
  return {
    appVersion: packageJson.version,
    gitCommit,
    gitTag: gitTag || undefined,
    trackedWorkingTreeDirty: trackedChanges.length > 0,
    studyReleaseId: process.env.COSPACE_STUDY_RELEASE_ID?.trim() || "unconfigured-study-release",
    studySchemaVersion: STUDY_SCHEMA_VERSION,
    protocolVersion: STUDY_PROTOCOL_VERSION,
    baselineId: baseline.baselineId,
    baselineHash: baseline.baselineHash,
    agentProvider: process.env.DECISION_ASSISTANT_PROVIDER?.trim() || "deepseek",
    configuredModelName: process.env.DECISION_ASSISTANT_MODEL?.trim() || "deepseek-v4-flash",
    modelConfig: { temperature: 0, maxTokens: 1200, timeoutMs: 25_000, thinkingMode: "disabled" },
    promptTemplateVersion: DECISION_INTENT_PROMPT_VERSION,
    promptTemplateHash: sha256Canonical(DecisionInterpreterPromptV1),
    languageInterpreterVersion: DECISION_INTENT_PROMPT_VERSION,
    semanticContextVersion: DECISION_SEMANTIC_CONTEXT_VERSION,
    plannerVersion: "bounded-deterministic-planner-v1",
    proposalSchemaVersion: "1.3.0",
    metricExplanationCatalogVersion: METRIC_EXPLANATION_CATALOG_VERSION,
    metricExplanationCatalogHash: sha256Canonical(metricExplanationCatalog)
  };
}

export class StudyFileRepository {
  readonly root: string;

  constructor(root = process.env.COSPACE_STUDY_DATA_DIR?.trim()) {
    if (!root) throw new Error("STUDY_DATA_DIR_NOT_CONFIGURED");
    this.root = path.resolve(root);
  }

  private baselinePath(baselineId: string) {
    const target = path.join(this.root, "baselines", `${baselineId}.json`);
    assertChild(this.root, target);
    return target;
  }

  private async sessionDirectory(sessionId: string) {
    await mkdir(this.root, { recursive: true });
    const entries = await readdir(this.root, { withFileTypes: true });
    const entry = entries.find((candidate) => candidate.isDirectory() && candidate.name.endsWith(`_${sessionId}`));
    if (!entry) throw new Error("STUDY_SESSION_NOT_FOUND");
    const target = path.join(this.root, entry.name);
    assertChild(this.root, target);
    return target;
  }

  async saveBaseline(input: Omit<StudyBaseline, "baselineId" | "baselineHash">) {
    const digestInput = {
      projectId: input.projectId,
      placedUnits: [...input.placedUnits].sort((a, b) => a.id.localeCompare(b.id)),
      analysisState: input.analysisState,
      nextInstanceNumberBySpaceUnitId: input.nextInstanceNumberBySpaceUnitId
    };
    const baselineHash = sha256Canonical(digestInput);
    const baselineId = `baseline-${baselineHash.slice(0, 16)}`;
    const baseline: StudyBaseline = { ...input, baselineId, baselineHash };
    await mkdir(path.dirname(this.baselinePath(baselineId)), { recursive: true });
    await writeFile(this.baselinePath(baselineId), `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
    return baseline;
  }

  async getBaseline(baselineId: string): Promise<StudyBaseline> {
    return JSON.parse(await readFile(this.baselinePath(baselineId), "utf8")) as StudyBaseline;
  }

  async listBaselines(): Promise<StudyBaseline[]> {
    const directory = path.join(this.root, "baselines");
    try {
      const files = (await readdir(directory)).filter((file) => file.endsWith(".json"));
      return await Promise.all(files.map(async (file) => JSON.parse(await readFile(path.join(directory, file), "utf8")) as StudyBaseline));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async startSession(input: SessionStartInput) {
    const baseline = await this.getBaseline(input.baselineId);
    if (baseline.baselineHash !== input.baselineHash || baseline.projectId !== input.projectId) throw new Error("STUDY_BASELINE_MISMATCH");
    const reproducibility = await collectStudyReproducibility(baseline);
    const formal = !input.participantCode.startsWith("PILOT");
    if (formal && (!reproducibility.gitCommit || reproducibility.trackedWorkingTreeDirty || reproducibility.studyReleaseId === "unconfigured-study-release")) {
      throw new Error("STUDY_FORMAL_VERSION_NOT_FROZEN");
    }
    const now = new Date().toISOString();
    const sessionId = `study-${randomUUID()}`;
    const directory = path.join(this.root, `${input.participantCode}_${dateFolderPart(now)}_${sessionId}`);
    assertChild(this.root, directory);
    await mkdir(path.join(directory, "snapshots"), { recursive: true });
    const session: StudySessionRecord = {
      sessionId,
      participantCode: input.participantCode,
      projectId: input.projectId,
      designId: input.designId,
      baselineId: input.baselineId,
      stage: "introduction",
      classification: formal ? "pending_review" : "pilot",
      consentConfirmed: true,
      startedAt: now,
      lastServerSequence: 0,
      reproducibility
    };
    await writeFile(path.join(directory, "session.json"), `${JSON.stringify(session, null, 2)}\n`, "utf8");
    await writeFile(path.join(directory, "events.jsonl"), "", "utf8");
    await writeFile(path.join(directory, "snapshots", "baseline.json"), `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
    return session;
  }

  async getSession(sessionId: string): Promise<StudySessionRecord> {
    const directory = await this.sessionDirectory(sessionId);
    return JSON.parse(await readFile(path.join(directory, "session.json"), "utf8")) as StudySessionRecord;
  }

  private async writeSession(session: StudySessionRecord) {
    const directory = await this.sessionDirectory(session.sessionId);
    await writeFile(path.join(directory, "session.json"), `${JSON.stringify(session, null, 2)}\n`, "utf8");
  }

  async appendEvents(sessionId: string, incoming: StudyEvent[]) {
    return withSessionLock(sessionId, async () => {
      const directory = await this.sessionDirectory(sessionId);
      const session = await this.getSession(sessionId);
      const eventsPath = path.join(directory, "events.jsonl");
      const existingText = await readFile(eventsPath, "utf8");
      const existing = existingText.trim() ? existingText.trim().split(/\r?\n/).map((line) => JSON.parse(line) as StudyEvent) : [];
      const alreadyCompleted = existing.some((event) => event.eventType === "session.completed");
      const acknowledged: Array<{ eventId: string; serverSequence: number }> = [];
      const accepted: StudyEvent[] = [];
      let nextSequence = session.lastServerSequence;
      for (const raw of incoming) {
        const parsed = studyEventSchema.parse(raw) as StudyEvent;
        if (parsed.sessionId !== sessionId || parsed.participantCode !== session.participantCode || parsed.designId !== session.designId) {
          throw new Error("STUDY_EVENT_SESSION_MISMATCH");
        }
        const duplicate = existing.find((event) => event.eventId === parsed.eventId) ?? accepted.find((event) => event.eventId === parsed.eventId);
        if (duplicate) {
          acknowledged.push({ eventId: parsed.eventId, serverSequence: duplicate.serverSequence! });
          continue;
        }
        // Once the session is completed the study must be frozen: replayed
        // duplicates are acknowledged above so idempotent final flushes still
        // succeed, while new interaction noise recorded after completion is
        // dropped. session.classified stays allowed because formal sessions
        // are classified after completion.
        if (alreadyCompleted && parsed.eventType !== "session.classified") continue;
        nextSequence += 1;
        const event = { ...parsed, serverSequence: nextSequence, serverReceivedAt: new Date().toISOString() };
        accepted.push(event);
        acknowledged.push({ eventId: event.eventId, serverSequence: nextSequence });
      }
      if (accepted.length > 0) await appendFile(eventsPath, accepted.map((event) => JSON.stringify(event)).join("\n") + "\n", "utf8");
      session.lastServerSequence = nextSequence;
      const lastStage = accepted.filter((event) => event.eventType === "stage.started").at(-1)?.payload as { stage?: StudySessionRecord["stage"] } | undefined;
      if (lastStage?.stage) session.stage = lastStage.stage;
      await this.writeSession(session);
      return { acknowledged, lastServerSequence: nextSequence };
    });
  }

  async saveSnapshot(sessionId: string, snapshot: StudyLayoutSnapshot) {
    const session = await this.getSession(sessionId);
    if (snapshot.designId !== session.designId || snapshot.projectId !== session.projectId) throw new Error("STUDY_SNAPSHOT_SESSION_MISMATCH");
    const directory = await this.sessionDirectory(sessionId);
    await writeFile(path.join(directory, "snapshots", `${snapshot.kind}.json`), `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    return snapshot;
  }

  async transition(sessionId: string, input: {
    transitionId: string;
    fromStage: StudySessionRecord["stage"];
    toStage: StudySessionRecord["stage"];
    snapshotId?: string;
    finalRevisionId?: string;
    workingRevisionId?: string;
    evaluationStatus: "complete" | "failed" | "not_required";
    endReason: string;
    snapshot?: StudyLayoutSnapshot;
  }) {
    return withSessionLock(sessionId, async () => {
      const session = await this.getSession(sessionId);
      if (session.lastTransitionId === input.transitionId) return { session, transitionId: input.transitionId, idempotent: true };
      if (session.stage !== input.fromStage) throw new Error("STUDY_TRANSITION_STAGE_MISMATCH");
      if (input.fromStage !== "introduction") {
        if (!input.snapshot || input.snapshot.snapshotId !== input.snapshotId) throw new Error("STUDY_TRANSITION_SNAPSHOT_MISMATCH");
        if (!input.finalRevisionId || input.finalRevisionId !== input.workingRevisionId || input.snapshot.workingRevisionId !== input.finalRevisionId) {
          throw new Error("STUDY_TRANSITION_REVISION_MISMATCH");
        }
        await this.saveSnapshot(sessionId, input.snapshot);
      }
      // Completion is finalized only after the client proves its delivery queue is empty.
      if (input.toStage !== "completed") session.stage = input.toStage;
      session.lastTransitionId = input.transitionId;
      await this.writeSession(session);
      return { session, transitionId: input.transitionId, idempotent: false };
    });
  }

  async classify(sessionId: string, classification: StudySessionClassification, reason?: string) {
    const session = await this.getSession(sessionId);
    if (session.participantCode.startsWith("PILOT") && classification !== "pilot") {
      throw new Error("STUDY_PILOT_CLASSIFICATION_LOCKED");
    }
    if (classification === "valid") {
      const summary = await this.deriveReports(sessionId);
      if (summary.quality.status !== "pass" || summary.studyIntegrity.status !== "pass") throw new Error("STUDY_VALID_CLASSIFICATION_BLOCKED");
    }
    session.classification = classification;
    session.classificationReason = reason || undefined;
    await this.writeSession(session);
    return session;
  }

  async complete(sessionId: string, classification?: StudySessionClassification, reason?: string) {
    const session = await this.getSession(sessionId);
    session.stage = "completed";
    session.completedAt = new Date().toISOString();
    if (classification) session.classification = classification;
    if (reason !== undefined) session.classificationReason = reason || undefined;
    await this.writeSession(session);
    await this.deriveReports(sessionId);
    return session;
  }

  async deriveReports(sessionId: string) {
    const directory = await this.sessionDirectory(sessionId);
    const session = await this.getSession(sessionId);
    const text = await readFile(path.join(directory, "events.jsonl"), "utf8");
    let jsonlParseable = true;
    const events: StudyEvent[] = [];
    for (const line of text.trim() ? text.trim().split(/\r?\n/) : []) {
      try { events.push(JSON.parse(line) as StudyEvent); } catch { jsonlParseable = false; }
    }
    const counts = (type: string) => events.filter((event) => event.eventType === type).length;
    const payload = (event: StudyEvent) => event.payload as Record<string, unknown>;
    const unique = (values: unknown[]) => new Set(values.map(String)).size === values.length;
    const storageOrdered = [...events].sort((left, right) => (left.serverSequence ?? Number.MAX_SAFE_INTEGER) - (right.serverSequence ?? Number.MAX_SAFE_INTEGER));
    const interactionOrdered = [...events].sort((left, right) => left.sessionElapsedMs - right.sessionElapsedMs || left.clientTimestamp.localeCompare(right.clientTimestamp) || (left.serverSequence ?? 0) - (right.serverSequence ?? 0));
    const clientRuns = new Map<string, StudyEvent[]>();
    events.forEach((event) => {
      const key = `${event.clientRunOrdinal ?? 0}:${event.clientRunId}`;
      clientRuns.set(key, [...(clientRuns.get(key) ?? []), event]);
    });
    const runOrdinals = [...new Set(events.map((event) => Number(event.clientRunOrdinal ?? 0)).filter((value) => value > 0))].sort((a, b) => a - b);
    const clientSequencesValid = [...clientRuns.values()].every((run) => {
      const values = run.map((event) => event.clientSequence);
      return unique(values) && [...run].sort((a, b) => a.clientSequence - b.clientSequence).every((event, index, all) => index === 0 || event.clientSequence > all[index - 1].clientSequence);
    });
    const elapsedWithinRuns = [...clientRuns.values()].every((run) => [...run].sort((a, b) => a.clientSequence - b.clientSequence).every((event, index, all) => index === 0 || event.sessionElapsedMs >= all[index - 1].sessionElapsedMs));
    const elapsedAcrossRuns = runOrdinals.every((ordinal, index) => {
      if (index === 0) return true;
      const previous = events.filter((event) => event.clientRunOrdinal === runOrdinals[index - 1]);
      const current = events.filter((event) => event.clientRunOrdinal === ordinal);
      return previous.length === 0 || current.length === 0 || Math.min(...current.map((event) => event.sessionElapsedMs)) >= Math.max(...previous.map((event) => event.sessionElapsedMs));
    });
    const runSummaries = [...clientRuns.entries()].map(([key, run]) => ({
      ordinal: Number(key.split(":")[0]),
      firstElapsed: Math.min(...run.map((event) => event.sessionElapsedMs))
    })).sort((left, right) => left.firstElapsed - right.firstElapsed);
    const ordinalUniqueIncreasing = runSummaries.every((run) => run.ordinal > 0)
      && unique(runSummaries.map((run) => run.ordinal))
      && runSummaries.every((run, index) => index === 0 || run.ordinal > runSummaries[index - 1].ordinal);
    const ordinalGap = runOrdinals.some((value, index) => index > 0 && value !== runOrdinals[index - 1] + 1);
    const serverSequences = storageOrdered.map((event) => event.serverSequence).filter((value): value is number => typeof value === "number");
    const serverSequenceValid = serverSequences.length === events.length && unique(serverSequences)
      && serverSequences.every((value, index) => index === 0 ? value === 1 : value === serverSequences[index - 1] + 1);

    function lifecycleClosed(openType: string, closeType: string, idKey: string) {
      const opens = events.filter((event) => event.eventType === openType).map((event) => String(payload(event)[idKey] ?? "")).filter(Boolean);
      const closes = events.filter((event) => event.eventType === closeType).map((event) => String(payload(event)[idKey] ?? "")).filter(Boolean);
      return unique(opens) && unique(closes) && opens.length === closes.length && opens.every((id) => closes.includes(id));
    }

    const snapshotKinds = ["baseline", "manual-end", "assistant-end", "final"] as const;
    const snapshots = new Map<string, StudyLayoutSnapshot>();
    for (const kind of snapshotKinds) {
      try {
        const value = JSON.parse(await readFile(path.join(directory, "snapshots", `${kind}.json`), "utf8")) as StudyLayoutSnapshot;
        snapshots.set(kind, value);
      } catch { /* quality check reports the missing snapshot */ }
    }
    const transitionEvents = events.filter((event) => event.eventType === "stage.ended");
    const snapshotRevisionConsistent = (["manual-end", "assistant-end", "final"] as const).every((kind) => {
      const snapshot = snapshots.get(kind);
      if (!snapshot) return false;
      const transition = transitionEvents.find((event) => payload(event).snapshotId === snapshot.snapshotId);
      return Boolean(transition && payload(transition).finalRevisionId === snapshot.workingRevisionId && transition.workingRevisionId === snapshot.workingRevisionId);
    });
    const candidateLineageComplete = events.filter((event) => event.eventType === "candidate.generated").every((event) => {
      const value = payload(event);
      return Boolean(value.candidateId && value.proposalId && value.sourceTurnId && value.sourceRequestId && Array.isArray(value.candidateOptionIds) && Array.isArray(value.operationIds));
    });
    const acceptedLineageComplete = events.filter((event) => event.eventType === "candidate.accepted").every((event) => {
      const value = payload(event);
      return Boolean(value.candidateId && value.layoutTransactionId && value.resultingRevisionId && Array.isArray(value.affectedPlacementIds));
    });
    const integrityViolations = counts("study.integrity_violation");
    const qualityChecks = {
      jsonlParseable,
      eventIdsUnique: unique(events.map((event) => event.eventId)),
      serverSequenceContinuous: serverSequenceValid,
      clientSequenceUniqueAndIncreasing: clientSequencesValid,
      clientRunOrdinalUniqueAndIncreasing: ordinalUniqueIncreasing,
      sessionElapsedMonotonic: elapsedWithinRuns && elapsedAcrossRuns,
      evidenceLifecycleClosed: lifecycleClosed("evidence.opened", "evidence.closed", "evidenceViewId"),
      candidatePreviewLifecycleClosed: lifecycleClosed("candidate.preview_opened", "candidate.preview_closed", "candidatePreviewViewId"),
      snapshotsPresent: snapshotKinds.every((kind) => snapshots.has(kind)),
      snapshotRevisionConsistent,
      candidateLineageComplete,
      acceptedCandidateLineageComplete: acceptedLineageComplete,
      completedWithoutPendingEvents: events.some((event) => event.eventType === "session.completed" && payload(event).pendingQueueCountAtCompletion === 0)
    };
    const failedChecks = Object.entries(qualityChecks).filter(([, passed]) => !passed).map(([name]) => name);
    const qualityStatus = failedChecks.length > 0 ? "fail" : ordinalGap ? "warning" : "pass";
    const summary = {
      reportSchemaVersion: "2.0",
      sessionId, participantCode: session.participantCode, classification: session.classification,
      stagesAreContinuousTrajectory: true,
      chronology: { storageOrder: "serverSequence", interactionOrder: "sessionElapsedMs → clientTimestamp → serverSequence" },
      quality: { status: qualityStatus, checks: qualityChecks, failedChecks, warnings: ordinalGap ? ["clientRunOrdinalGap"] : [] },
      studyIntegrity: {
        status: integrityViolations > 0 ? "review_required" : "pass",
        groundingViolationCount: events.filter((event) => event.eventType === "study.integrity_violation" && payload(event).kind === "grounding_violation").length,
        unexpectedPolicyBypassCount: events.filter((event) => event.eventType === "study.integrity_violation" && payload(event).kind === "unexpected_policy_bypass").length
      },
      counts: {
        manualOperations: events.filter((event) => event.stage === "manual" && event.eventType === "layout.operation_committed").length,
        rawEvidenceOpens: counts("evidence.opened"),
        engagedEvidenceViews: events.filter((event) => event.eventType === "evidence.closed" && Number((event.payload as Record<string, unknown>).activeDurationMs ?? 0) >= 2000).length,
        agentTurns: counts("assistant.query_submitted"), candidatesGenerated: counts("candidate.generated"),
        candidatesInspected: counts("candidate.inspected"), accepted: counts("candidate.accepted"), explicitlyRejected: counts("candidate.rejected"),
        participantAbandoned: events.filter((event) => event.eventType === "candidate.abandoned" && payload(event).decisionLifecycleReason !== "superseded_by_new_candidate").length,
        superseded: events.filter((event) => event.eventType === "candidate.abandoned" && payload(event).decisionLifecycleReason === "superseded_by_new_candidate").length,
        staleOrInvalidated: counts("candidate.invalidated") + counts("candidate.stale"),
        generalPostAiRevisions: counts("layout.post_ai_revision"), candidateObjectRevisions: counts("layout.candidate_object_revision"),
        researcherInterventions: counts("researcher.intervention"), bookmarks: counts("researcher.bookmark")
      },
      observedOutcomes: {
        assistantFailures: counts("assistant.request_failed"),
        assistantCancellations: counts("assistant.request_cancelled"),
        noCandidateTurns: events.filter((event) => event.eventType === "assistant.response_received" && !events.some((candidate) => candidate.eventType === "candidate.generated" && payload(candidate).sourceRequestId === payload(event).requestId)).length,
        plannerOutcomes: counts("assistant.plan_outcome")
      }
    };
    await writeFile(path.join(directory, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    const header = ["serverSequence", "clientTimestamp", "sessionElapsedMs", "stage", "eventType", "workingRevisionId", "payload"];
    const rows = interactionOrdered.map((event) => [event.serverSequence, event.clientTimestamp, event.sessionElapsedMs, event.stage, event.eventType, event.workingRevisionId, event.payload]);
    await writeFile(path.join(directory, "timeline.csv"), [header, ...rows].map((row) => row.map(csv).join(",")).join("\r\n") + "\r\n", "utf8");
    const assistantEvents = events.filter((event) => event.eventType.startsWith("assistant.") || event.eventType.startsWith("candidate."));
    await writeFile(path.join(directory, "agent-interactions.csv"), [header, ...assistantEvents.map((event) => [event.serverSequence, event.clientTimestamp, event.sessionElapsedMs, event.stage, event.eventType, event.workingRevisionId, event.payload])].map((row) => row.map(csv).join(",")).join("\r\n") + "\r\n", "utf8");
    const traceHeader = [
      "turnId", "requestId", "userMessage", "responseType", "evidenceRefs", "proposalId", "interpretedGoalIds", "candidateId", "candidateOptionId",
      "inspected", "previewed", "decision", "decisionLifecycleReason", "finalOutcome", "failureCode", "supersededByCandidateId", "decisionEventId",
      "layoutTransactionId", "resultingRevisionId", "affectedPlacementIds", "postAiRevisionCount", "candidateObjectRevisionCount",
      "firstServerSequence", "lastServerSequence", "firstSessionElapsedMs", "lastSessionElapsedMs", "candidateGeneratedElapsedMs", "decisionElapsedMs",
      "participantStatedReason", "participantStatedReasonCode", "participantStatedReasonQuoteRef"
    ];
    const queries = events.filter((event) => event.eventType === "assistant.query_submitted");
    const traceRows: unknown[][] = [];
    for (const query of queries) {
      const queryPayload = payload(query);
      const requestId = String(queryPayload.requestId ?? "");
      const turnId = String(queryPayload.turnId ?? "");
      const related = events.filter((event) => {
        const value = payload(event);
        return value.requestId === requestId || value.sourceRequestId === requestId || value.turnId === turnId || value.sourceTurnId === turnId;
      });
      const response = related.find((event) => event.eventType === "assistant.response_received");
      const failure = related.find((event) => event.eventType === "assistant.request_failed");
      const generated = related.filter((event) => event.eventType === "candidate.generated");
      const candidates = generated.length > 0 ? generated : [undefined];
      for (const candidateEvent of candidates) {
        const generatedPayload = candidateEvent ? payload(candidateEvent) : {};
        const candidateId = String(generatedPayload.candidateId ?? "");
        const candidateRelated = candidateId ? events.filter((event) => payload(event).candidateId === candidateId || payload(event).relatedCandidateId === candidateId) : [];
        const optionIds = Array.isArray(generatedPayload.candidateOptionIds) && generatedPayload.candidateOptionIds.length > 0 ? generatedPayload.candidateOptionIds.map(String) : [""];
        for (const optionId of optionIds) {
          const optionRelated = candidateRelated.filter((event) => !payload(event).candidateOptionId || payload(event).candidateOptionId === optionId);
          const decision = optionRelated.find((event) => ["candidate.accepted", "candidate.rejected", "candidate.abandoned", "candidate.invalidated", "candidate.stale"].includes(event.eventType));
          const decisionPayload = decision ? payload(decision) : {};
          const combined = [...related, ...candidateRelated].filter((event, index, all) => all.findIndex((item) => item.eventId === event.eventId) === index);
          const sequences = combined.map((event) => event.serverSequence).filter((value): value is number => typeof value === "number");
          const elapsedValues = combined.map((event) => event.sessionElapsedMs);
          const lifecycleReason = String(decisionPayload.decisionLifecycleReason ?? "");
          const finalOutcome = decision?.eventType === "candidate.accepted" ? "accepted"
            : decision?.eventType === "candidate.rejected" ? "explicitlyRejected"
              : lifecycleReason === "superseded_by_new_candidate" ? "superseded"
                : decision?.eventType === "candidate.abandoned" ? "participantAbandoned"
                  : decision && (decision.eventType === "candidate.invalidated" || decision.eventType === "candidate.stale") ? "staleOrInvalidated"
                    : failure ? "failure" : candidateEvent ? "pending" : "noCandidate";
          traceRows.push([
            turnId, requestId, queryPayload.message, response ? payload(response).responseType : "", response ? payload(response).evidenceRefs : [], generatedPayload.proposalId,
            generatedPayload.interpretedGoalIds, candidateId, optionId,
            optionRelated.some((event) => event.eventType === "candidate.inspected"), optionRelated.some((event) => event.eventType === "candidate.preview_opened" || event.eventType === "candidate.previewed"),
            decision?.eventType ?? "", lifecycleReason, finalOutcome, failure ? payload(failure).failureCode : "", decisionPayload.supersededByCandidateId, decision?.eventId,
            decisionPayload.layoutTransactionId, decisionPayload.resultingRevisionId, decisionPayload.affectedPlacementIds,
            candidateRelated.filter((event) => event.eventType === "layout.post_ai_revision").length,
            candidateRelated.filter((event) => event.eventType === "layout.candidate_object_revision").length,
            sequences.length ? Math.min(...sequences) : "", sequences.length ? Math.max(...sequences) : "",
            elapsedValues.length ? Math.min(...elapsedValues) : "", elapsedValues.length ? Math.max(...elapsedValues) : "",
            candidateEvent?.sessionElapsedMs ?? "", decision?.sessionElapsedMs ?? "", "", "", ""
          ]);
        }
      }
    }
    await writeFile(path.join(directory, "interaction-traces.csv"), [traceHeader, ...traceRows].map((row) => row.map(csv).join(",")).join("\r\n") + "\r\n", "utf8");
    return summary;
  }

  async exportBundle(sessionId: string) {
    const directory = await this.sessionDirectory(sessionId);
    await this.deriveReports(sessionId);
    const readJson = async (name: string) => JSON.parse(await readFile(path.join(directory, name), "utf8")) as unknown;
    const snapshotsDirectory = path.join(directory, "snapshots");
    const snapshotFiles = (await readdir(snapshotsDirectory)).filter((file) => file.endsWith(".json"));
    return {
      session: await readJson("session.json"),
      summary: await readJson("summary.json"),
      eventsJsonl: await readFile(path.join(directory, "events.jsonl"), "utf8"),
      timelineCsv: await readFile(path.join(directory, "timeline.csv"), "utf8"),
      agentInteractionsCsv: await readFile(path.join(directory, "agent-interactions.csv"), "utf8"),
      interactionTracesCsv: await readFile(path.join(directory, "interaction-traces.csv"), "utf8"),
      snapshots: Object.fromEntries(await Promise.all(snapshotFiles.map(async (file) => [file, JSON.parse(await readFile(path.join(snapshotsDirectory, file), "utf8"))])))
    };
  }

  async exportZip(sessionId: string) {
    const directory = await this.sessionDirectory(sessionId);
    await this.deriveReports(sessionId);
    const zip = new JSZip();
    for (const name of ["session.json", "summary.json", "events.jsonl", "timeline.csv", "agent-interactions.csv", "interaction-traces.csv"]) {
      zip.file(name, await readFile(path.join(directory, name)));
    }
    const snapshots = zip.folder("snapshots");
    for (const name of (await readdir(path.join(directory, "snapshots"))).filter((file) => file.endsWith(".json"))) {
      snapshots?.file(name, await readFile(path.join(directory, "snapshots", name)));
    }
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
    await writeFile(path.join(directory, "export.zip"), buffer);
    return buffer;
  }
}
