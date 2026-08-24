"use client";

import { useEffect } from "react";
import type { Project } from "@/domain/types";
import { StudyControlPanel } from "./StudyControlPanel";
import { useStudyStore } from "./study-store";
import { recordStudyEvent } from "./study-store";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { acquireStudyWriterLock } from "./study-lock";
import { closeAllStudyViews, closeCandidatePreview, closeStaleStudyViews } from "./study-view-lifecycle";

export function StudyRuntime({ project }: { project: Project }) {
  const initialize = useStudyStore((state) => state.initialize);
  const available = useStudyStore((state) => state.available);
  const pauseClock = useStudyStore((state) => state.pauseClock);
  const resumeClock = useStudyStore((state) => state.resumeClock);
  const sessionId = useStudyStore((state) => state.active?.session.sessionId);
  const setWriterAvailable = useStudyStore((state) => state.setWriterAvailable);

  useEffect(() => { void initialize(); }, [initialize]);
  useEffect(() => {
    const onVisibility = () => { void (document.visibilityState === "visible" ? resumeClock() : pauseClock()); };
    const onFocus = () => { void resumeClock(); };
    const onBlur = () => { void pauseClock(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [pauseClock, resumeClock]);
  useEffect(() => useDecisionAssistantStore.subscribe((state, previous) => {
    if (!useStudyStore.getState().active || state.timeline === previous.timeline) return;
    const previousIds = new Set(previous.timeline.map((entry) => entry.entryId));
    state.timeline.filter((entry) => !previousIds.has(entry.entryId)).forEach((entry) => {
      if (entry.kind === "user") void recordStudyEvent("assistant.query_submitted", {
        turnId: entry.turnId, requestId: entry.requestId, message: entry.content
      }, useStudioStore.getState().workingRevisionId);
      if (entry.kind === "assistant") void recordStudyEvent("assistant.response_received", {
        turnId: entry.turnId, requestId: entry.requestId, message: entry.content,
        contextFingerprint: entry.contextFingerprint,
        durationMs: entry.durationMs,
        responseType: entry.providerResponse?.type,
        responseSource: entry.source,
        evidenceRefs: entry.providerResponse && "evidenceRefs" in entry.providerResponse ? entry.providerResponse.evidenceRefs : [],
        interpretedGoals: entry.providerResponse?.type === "intent" ? entry.providerResponse.intent.goals : [],
        intentOperations: entry.providerResponse?.type === "intent" ? {
          mode: entry.providerResponse.intent.mode,
          forbiddenOperations: entry.providerResponse.intent.forbiddenOperations,
          preferredOperations: entry.providerResponse.intent.preferredOperations
        } : undefined
      }, useStudioStore.getState().workingRevisionId);
      if (entry.kind === "assistant" && entry.source === "planner_outcome") void recordStudyEvent("assistant.plan_outcome", {
        turnId: entry.turnId, requestId: entry.requestId, message: entry.content, candidateCount: 0
      }, useStudioStore.getState().workingRevisionId);
      if (entry.kind === "error") void recordStudyEvent("assistant.request_failed", {
        turnId: entry.turnId, requestId: entry.requestId, message: entry.content,
        failureCode: entry.failureCode,
        recoverability: entry.recoverability,
        durationMs: entry.durationMs
      }, useStudioStore.getState().workingRevisionId);
    });
  }), []);
  useEffect(() => useStudioStore.subscribe((state, previous) => {
    if (!useStudyStore.getState().active) return;
    if (state.candidate?.id && state.candidate.id !== previous.candidate?.id) {
      const timeline = useDecisionAssistantStore.getState().timeline;
      const source = [...timeline].reverse().find((entry) => entry.kind === "assistant" && entry.requestId && entry.turnId);
      if (previous.candidate?.id && (previous.candidate.status === "pending" || previous.candidate.status === "partially_accepted")) {
        void closeCandidatePreview(previous.candidate.id, "candidate_replacement");
        void recordStudyEvent("candidate.abandoned", {
          candidateId: previous.candidate.id,
          proposalId: previous.candidate.decisionProposalSnapshot?.proposalId,
          decisionLifecycleReason: "superseded_by_new_candidate",
          supersededByCandidateId: state.candidate.id
        }, state.workingRevisionId);
      }
      void recordStudyEvent("candidate.generated", {
        sourceTurnId: source?.turnId,
        sourceRequestId: source?.requestId,
        candidateId: state.candidate.id,
        proposalId: state.candidate.decisionProposalSnapshot?.proposalId,
        baseRevisionId: state.candidate.baseRevisionId,
        interpretedGoalIds: state.candidate.decisionProposalSnapshot?.groundedGoalSet
          ? [...state.candidate.decisionProposalSnapshot.groundedGoalSet.primaryGoals, ...state.candidate.decisionProposalSnapshot.groundedGoalSet.secondaryGoals].map((goal) => goal.goalId)
          : [],
        candidateOptionIds: state.candidate.options?.map((option) => option.optionId) ?? [],
        operationIds: state.candidate.operations.map((item) => item.operation.id)
      }, state.workingRevisionId);
    }
  }), []);
  useEffect(() => {
    if (!sessionId) return;
    let release: (() => void) | undefined;
    let cancelled = false;
    void acquireStudyWriterLock(sessionId, setWriterAvailable).then((value) => { if (cancelled) value(); else release = value; });
    return () => { cancelled = true; release?.(); };
  }, [sessionId, setWriterAvailable]);
  useEffect(() => {
    if (!sessionId) return;
    void closeStaleStudyViews();
    const closeForRefresh = () => { void closeAllStudyViews("page_refresh"); };
    window.addEventListener("pagehide", closeForRefresh);
    return () => window.removeEventListener("pagehide", closeForRefresh);
  }, [sessionId]);

  return available ? <StudyControlPanel project={project} /> : null;
}
