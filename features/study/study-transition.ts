"use client";

import type { StageEndReason, StudyLayoutSnapshot, StudyStage } from "@/domain/study";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { closeAllStudyViews } from "./study-view-lifecycle";
import { recordStudyEvent, useStudyStore } from "./study-store";

const EVALUATION_TIMEOUT_MS = 15_000;
const AGENT_CANCEL_SETTLE_MS = 2_000;

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function waitForStableEvaluation() {
  const started = performance.now();
  let previousRevisionId = useStudioStore.getState().workingRevisionId;
  let stableReads = 0;
  while (performance.now() - started <= EVALUATION_TIMEOUT_MS) {
    const state = useStudioStore.getState();
    if (state.workingRevisionId === previousRevisionId) stableReads += 1;
    else {
      previousRevisionId = state.workingRevisionId;
      stableReads = 0;
    }
    if (stableReads >= 2 && (state.evaluationStatus === "complete" || state.evaluationStatus === "failed")) {
      return state.evaluationStatus;
    }
    await delay(50);
  }
  throw new Error("STUDY_TRANSITION_EVALUATION_TIMEOUT");
}

function captureSnapshot(kind: StudyLayoutSnapshot["kind"]): StudyLayoutSnapshot {
  const studio = useStudioStore.getState();
  const active = useStudyStore.getState().active;
  if (!active || !studio.workingRevisionId) throw new Error("STUDY_TRANSITION_REVISION_UNAVAILABLE");
  return {
    snapshotId: `snapshot-${crypto.randomUUID()}`,
    kind,
    capturedAt: new Date().toISOString(),
    projectId: active.session.projectId,
    designId: active.session.designId,
    workingRevisionId: studio.workingRevisionId,
    placedUnits: studio.placedUnits.map((placed) => ({ ...placed })),
    evaluationResult: studio.evaluationResult,
    environmentLayers: studio.environmentLayers,
    analysisState: {
      visibilityProbes: studio.visibilityProbes,
      activeProbeId: studio.activeProbeId,
      spatialAnalysisParameters: studio.spatialAnalysisParameters
    }
  };
}

async function prepareBarrier(reason: "stage_transition" | "session_completion") {
  const study = useStudyStore.getState();
  if (!study.active || study.transitioning) throw new Error("STUDY_TRANSITION_ALREADY_RUNNING");
  study.setTransitioning(true, "正在锁定布局并等待当前计算完成…");
  await closeAllStudyViews(reason);
  const assistant = useDecisionAssistantStore.getState();
  if (assistant.interactionStatus === "interpreting" || assistant.interactionStatus === "planning") {
    const identity = assistant.activeRequestIdentity;
    assistant.cancelAssistantRequest();
    await recordStudyEvent("assistant.request_cancelled", { turnId: identity?.turnId, requestId: identity?.requestId, reason, stage: study.active.session.stage });
    const cancelStarted = performance.now();
    while (performance.now() - cancelStarted < AGENT_CANCEL_SETTLE_MS) {
      const status = useDecisionAssistantStore.getState().interactionStatus;
      if (status !== "interpreting" && status !== "planning") break;
      await delay(25);
    }
  }
}

export async function performStudyStageTransition(input: {
  toStage: StudyStage;
  endReason: StageEndReason;
  snapshotKind?: "manual-end" | "assistant-end";
}) {
  const transitionId = `transition-${crypto.randomUUID()}`;
  try {
    await prepareBarrier("stage_transition");
    const evaluationStatus = input.snapshotKind ? await waitForStableEvaluation() : "not_required";
    const snapshot = input.snapshotKind ? captureSnapshot(input.snapshotKind) : undefined;
    useStudyStore.getState().setTransitioning(true, "正在保存阶段快照和日志…");
    await useStudyStore.getState().changeStage({ transitionId, stage: input.toStage, endReason: input.endReason, evaluationStatus, snapshot });
    useStudyStore.getState().setTransitioning(false, "阶段切换完成");
  } catch (error) {
    const message = error instanceof Error ? error.message : "STUDY_TRANSITION_FAILED";
    await recordStudyEvent("stage.transition_failed", { transitionId, message });
    await recordStudyEvent("system.error", { code: message, scope: "stage_transition", transitionId });
    useStudyStore.getState().setTransitioning(false, message);
    throw error;
  }
}

export async function performStudyCompletion(endReason: StageEndReason) {
  try {
    await prepareBarrier("session_completion");
    const evaluationStatus = await waitForStableEvaluation();
    const studio = useStudioStore.getState();
    const candidate = studio.candidate;
    if (candidate && (candidate.status === "pending" || candidate.status === "partially_accepted")) {
      await recordStudyEvent("candidate.abandoned", {
        candidateId: candidate.id,
        proposalId: candidate.decisionProposalSnapshot?.proposalId,
        decisionLifecycleReason: "session_completed_with_pending_candidate"
      }, studio.workingRevisionId);
    }
    const snapshot = captureSnapshot("final");
    useStudyStore.getState().setTransitioning(true, "正在保存最终快照并核对待发送事件…");
    await useStudyStore.getState().complete(endReason, snapshot, evaluationStatus);
    useStudyStore.getState().setTransitioning(false, "研究数据已保存");
  } catch (error) {
    const message = error instanceof Error ? error.message : "STUDY_COMPLETION_FAILED";
    await recordStudyEvent("system.error", { code: message, scope: "session_completion" });
    useStudyStore.getState().setTransitioning(false, message);
    throw error;
  }
}

export function studyMutationLocked() {
  return useStudyStore.getState().transitioning;
}
