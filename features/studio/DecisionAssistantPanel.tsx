"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Info, Lightbulb, LoaderCircle, Send, Sparkles, XCircle } from "lucide-react";
import type { AssistantDecisionResponse, DecisionEvidenceCatalogItem } from "@/domain/decision-assistant";
import type { DecisionProposal } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { candidateOperationStatus, candidateOptions, isActiveCandidate } from "@/engines/candidate-layout-engine";
import { buildLocalAssistantExamples } from "@/engines/decision-engine/semantic-context";
import { LocalDeterministicResponseComposer } from "@/engines/decision-engine/response-composer";
import { displayGoalObservation } from "@/engines/decision-engine/metric-evaluation";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { CandidateReview } from "./CandidateReview";
import { recordStudyEvent, useStudyStore } from "@/features/study/study-store";
import { recoveryActionsForFailure, useDecisionAssistantStore } from "./decision-assistant-store";
import { useStudioStore } from "./studio-store";
import { useRuntimeFailureStore } from "./runtime-failure-store";
import { candidateMutationBlocked, type CandidatePlanningGateLease } from "./candidate-planning-gate";
import { getAgentUiProjection, getCurrentGoalSetVersion } from "./agent-runtime-bridge";
import { projectCandidateProvenance } from "@/engines/decision-engine/agent-core/agent-ui-projection";

const responseComposer = new LocalDeterministicResponseComposer();
let assistantGateOperationSequence = 0;

function nextAssistantGateOperationId(prefix: string) {
  assistantGateOperationSequence += 1;
  return `${prefix}-${assistantGateOperationSequence}`;
}

function formatEvidence(item: DecisionEvidenceCatalogItem, chinese: boolean) {
  if (item.value === null || item.value === undefined || item.value === "") return item.status ?? (chinese ? "暂无数据" : "No data");
  const value = typeof item.value === "number" ? Number(item.value.toFixed(1)) : item.value;
  return `${value}${item.unit ? ` ${item.unit}` : ""}`;
}

function AssistantResponseCard({ response, evidence, onPlan, planning, planningLabel, chinese }: {
  response: AssistantDecisionResponse;
  evidence: DecisionEvidenceCatalogItem[];
  onPlan: () => void;
  planning: boolean;
  planningLabel?: string;
  chinese: boolean;
}) {
  const evidenceIds = response.type === "clarification"
    ? []
    : [...new Set([...response.evidenceRefs, ...response.claims.map((claim) => claim.evidenceId)])];
  const facts = evidenceIds.flatMap((evidenceId) => {
    const item = evidence.find((candidate) => candidate.evidenceId === evidenceId);
    return item ? [item] : [];
  });
  const assumptions = response.type === "answer" ? [] : response.assumptions;
  const canPlan = Boolean(planningLabel);
  const tone = response.type === "clarification"
    ? "border-amber-200 bg-amber-50 text-amber-900"
    : "border-blue-100 bg-blue-50 text-blue-900";
  return <article className={`mt-2 rounded-lg border p-2.5 text-[11px] ${tone}`} data-testid={`assistant-response-${response.type}`}>
    <p className="font-extrabold">{response.type === "clarification" ? (chinese ? "还需要一点信息" : "A little more information is needed") : (chinese ? "助手回复" : "Assistant response")}</p>
    <p className="mt-1 whitespace-pre-wrap leading-4">{response.message}</p>
    {facts.length > 0 ? <dl className="mt-2 grid grid-cols-2 gap-1" data-testid="assistant-evidence">
      {facts.map((item) => <div key={item.evidenceId} className="rounded bg-white/80 px-2 py-1"><dt className="text-[9px] text-slate-500">{item.label}</dt><dd className="font-bold text-slate-800">{formatEvidence(item, chinese)}</dd></div>)}
    </dl> : null}
    {assumptions.length > 0 ? <div className="mt-2 space-y-1 text-[10px] text-slate-600" data-testid="assistant-assumptions">
      {assumptions.map((assumption, index) => <p key={`${assumption.description}-${index}`}>{chinese ? "理解：" : "Assumption: "}{assumption.description}{assumption.requiresConfirmation ? (chinese ? "（需要确认）" : " (confirmation required)") : ""}</p>)}
    </div> : null}
    {canPlan ? <button type="button" data-testid="assistant-plan-intent" disabled={planning} onClick={onPlan} className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md bg-blue-600 px-2 py-1.5 font-bold text-white disabled:bg-slate-300"><Sparkles size={12} />{planning ? (chinese ? "正在计算…" : "Planning…") : planningLabel}</button> : null}
  </article>;
}

export function DecisionAssistantPanel({ project, showHeader = true }: { project: Project; showHeader?: boolean }) {
  const { locale } = useLocale();
  const chinese = locale === "zh";
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const evaluationResult = useStudioStore((state) => state.evaluationResult);
  const visibilityProbes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const spatialAnalysisParameters = useStudioStore((state) => state.spatialAnalysisParameters);
  const candidate = useStudioStore((state) => state.candidate);
  const createDecisionCandidateDetailed = useStudioStore((state) => state.createDecisionCandidateDetailed);
  const resumeCandidateReview = useStudioStore((state) => state.resumeCandidateReview);
  const candidatePlanningGate = useStudioStore((state) => state.candidatePlanningGate);
  const beginCandidatePlanningGate = useStudioStore((state) => state.beginCandidatePlanningGate);
  const resolveCandidatePlanningTurn = useStudioStore((state) => state.resolveCandidatePlanningTurn);
  const stageCandidateReplacement = useStudioStore((state) => state.stageCandidateReplacement);
  const cancelPendingCandidateReplacement = useStudioStore((state) => state.cancelPendingCandidateReplacement);
  const confirmCandidateReplacement = useStudioStore((state) => state.confirmCandidateReplacement);
  const ensureWorkingRevision = useStudioStore((state) => state.ensureWorkingRevision);
  const insights = useDecisionAssistantStore((state) => state.insights);
  const insightStatus = useDecisionAssistantStore((state) => state.insightStatus);
  const insightError = useDecisionAssistantStore((state) => state.insightError);
  const proposalInput = useDecisionAssistantStore((state) => state.proposalInput);
  const proposal = useDecisionAssistantStore((state) => state.proposal);
  const proposalStatus = useDecisionAssistantStore((state) => state.proposalStatus);
  const proposalError = useDecisionAssistantStore((state) => state.proposalError);
  const repeatedCandidateNote = useDecisionAssistantStore((state) => state.repeatedCandidateNote);
  const interactionStatus = useDecisionAssistantStore((state) => state.interactionStatus);
  const assistantResponse = useDecisionAssistantStore((state) => state.assistantResponse);
  const assistantEvidenceCatalog = useDecisionAssistantStore((state) => state.assistantEvidenceCatalog);
  const conversation = useDecisionAssistantStore((state) => state.conversation);
  const timeline = useDecisionAssistantStore((state) => state.timeline);
  const failedTurn = useDecisionAssistantStore((state) => state.failedTurn);
  const recoveryState = useDecisionAssistantStore((state) => state.recoveryState);
  const planningContinuation = useDecisionAssistantStore((state) => state.planningContinuation);
  const continuationFailureKey = useDecisionAssistantStore((state) => state.continuationFailureKey);
  const contextualPrompt = useDecisionAssistantStore((state) => state.contextualPrompt);
  const setProposalInput = useDecisionAssistantStore((state) => state.setProposalInput);
  const restoreProposal = useDecisionAssistantStore((state) => state.restoreProposal);
  const requestAssistant = useDecisionAssistantStore((state) => state.requestAssistant);
  const recoverFailedAssistant = useDecisionAssistantStore((state) => state.recoverFailedAssistant);
  const planRetainedIntent = useDecisionAssistantStore((state) => state.planRetainedIntent);
  const regenerateRetainedFromCurrent = useDecisionAssistantStore((state) => state.regenerateRetainedFromCurrent);
  const endCurrentGoal = useDecisionAssistantStore((state) => state.endCurrentGoal);
  const cancelAssistantRequest = useDecisionAssistantStore((state) => state.cancelAssistantRequest);
  const clearConversation = useDecisionAssistantStore((state) => state.clearConversation);
  const appendCandidateReference = useDecisionAssistantStore((state) => state.appendCandidateReference);
  const [showDataNotice, setShowDataNotice] = useState(false);
  const [candidateError, setCandidateError] = useState<string>();
  const [candidateFailureKey, setCandidateFailureKey] = useState<string>();
  const candidateFailure = useRuntimeFailureStore((state) => candidateFailureKey ? state.failures[candidateFailureKey] : undefined);
  const continuationFailure = useRuntimeFailureStore((state) => continuationFailureKey ? state.failures[continuationFailureKey] : undefined);
  const [dismissedCompletionId, setDismissedCompletionId] = useState<string>();
  const [newMessageAvailable, setNewMessageAvailable] = useState(false);
  const timelineRef = useRef<HTMLDivElement>(null);
  const activeGateLease = useRef<CandidatePlanningGateLease | undefined>(undefined);
  const previousEntryId = useRef<string | undefined>(undefined);
  const timelineWasNearBottom = useRef(true);
  const candidateId = candidate?.id;
  const studyStage = useStudyStore((state) => state.active?.session.stage);
  const studyBlocked = studyStage === "introduction" || studyStage === "manual" || studyStage === "completed";
  const activeCandidate = isActiveCandidate(candidate);
  const [agentUiRevision, setAgentUiRevision] = useState(0);
  const agentProjection = getAgentUiProjection(locale);
  const currentGoalVersion = getCurrentGoalSetVersion();
  const currentGoalSummary = agentProjection.currentGoalSummary;
  const goalTransitions = agentProjection.goalTransitions;
  const candidateProvenance = candidate
    ? projectCandidateProvenance(candidate.generatedAgainstGoalSetVersionId, currentGoalVersion?.versionId)
    : undefined;
  const hasActiveGoal = currentGoalVersion
    ? currentGoalVersion.goals.some((goal) => goal.status !== "cancelled" && goal.status !== "superseded")
    : false;
  const analysisState = useMemo(() => ({ visibilityProbes, activeProbeId, spatialAnalysisParameters }), [activeProbeId, spatialAnalysisParameters, visibilityProbes]);
  const selectedPlacement = placedUnits.find((placement) => placement.id === selectedPlacedId);
  const selectedDisplayCode = selectedPlacement ? getPlacementDisplayCode(project, selectedPlacement) : undefined;
  const weakestDimension = evaluationResult?.dimensions
    .filter((dimension) => dimension.score !== null)
    .sort((left, right) => (left.score ?? 0) - (right.score ?? 0))[0];
  const weakestDimensionRule = project.scoringRuleSet.dimensions.find((dimension) => dimension.id === weakestDimension?.dimensionId);
  const examples = useMemo(() => buildLocalAssistantExamples({
    locale,
    selectedDisplayCode,
    weakestDimensionLabel: weakestDimensionRule ? (chinese ? weakestDimensionRule.name.zh : weakestDimensionRule.name.en) : undefined,
    hasGreenAnalysis: true
  }), [chinese, locale, selectedDisplayCode, weakestDimensionRule]);

  useEffect(() => {
    const snapshot = candidate?.decisionProposalSnapshot;
    if (!proposal && activeCandidate && snapshot) restoreProposal({ ...snapshot, proposalId: `candidate-${candidate.id}`, projectId: project.id, designId: candidate.designId, baseRevisionId: candidate.baseRevisionId, baseLayoutFingerprint: candidate.baseLayoutFingerprint ?? snapshot.requestBaseline?.layoutFingerprint ?? "", baseContextFingerprint: candidate.baseContextFingerprint ?? snapshot.requestBaseline?.contextFingerprint ?? "" });
  }, [activeCandidate, candidate, project.id, proposal, restoreProposal]);

  useEffect(() => {
    if (!activeCandidate || !candidate || timeline.length > 0) return;
    appendCandidateReference(candidate.id, true);
  }, [activeCandidate, appendCandidateReference, candidate, timeline.length]);

  const latestEntry = timeline.at(-1);
  useEffect(() => {
    const element = timelineRef.current;
    const previous = previousEntryId.current;
    previousEntryId.current = latestEntry?.entryId;
    if (!element || !latestEntry || previous === latestEntry.entryId) return;
    const review = latestEntry.kind === "candidate" || latestEntry.kind === "resumed-candidate";
    if (previous && !timelineWasNearBottom.current && latestEntry.kind !== "user" && !review) {
      setNewMessageAvailable(true);
      return;
    }
    // Scroll only the conversation. The bottom of a long review is the dismissal action.
    const firstOption = review && element.querySelector<HTMLElement>("[data-candidate-option-card]");
    if (firstOption) {
      element.scrollTop += firstOption.getBoundingClientRect().top - element.getBoundingClientRect().top - 6;
    } else {
      element.scrollTop = element.scrollHeight;
    }
    timelineWasNearBottom.current = true;
    setNewMessageAvailable(false);
  }, [latestEntry]);

  function requestInput() {
    const ensuredRevisionId = workingRevisionId ?? ensureWorkingRevision(project);
    if (!ensuredRevisionId) return undefined;
    const baseline = useStudioStore.getState();
    const capturedPlacedUnits = baseline.placedUnits;
    const capturedRevisionId = baseline.workingRevisionId;
    const capturedDesignId = baseline.activeLayoutId;
    return {
      project,
      placedUnits: capturedPlacedUnits,
      workingRevisionId: ensuredRevisionId,
      designId: capturedDesignId,
      analysisState,
      selectedPlacementId: baseline.selectedPlacedId,
      selectedSpaceUnitId: baseline.selectedSpaceUnitId,
      candidateGate: () => {
        const { candidate: current, candidatePlanningGate: gate } = useStudioStore.getState();
        const lease = activeGateLease.current;
        const activeId = isActiveCandidate(current) ? current.id : undefined;
        return {
          activeCandidateId: activeId, gatePhase: gate?.phase, mutationBlocked: Boolean(activeId && gate?.candidateId === activeId),
          planningAuthorizedByHostGate: Boolean(gate && lease && gate.candidateId === activeId
            && gate.gateId === lease.gateId && gate.activeAssistantOperationId === lease.assistantOperationId
            && gate.workingRevisionId === capturedRevisionId)
        };
      },
      activeCandidate: candidate ? {
        stale: !activeCandidate,
        options: candidateOptions(candidate).map((option) => ({
          optionId: option.optionId,
          title: option.title,
          recommended: option.recommended,
          primaryGoalLabels: option.goalSatisfaction.filter((goal) => goal.priority === "primary" && goal.support === "drives-planning" && goal.satisfied).map((goal) => goal.label),
          overallScoreDelta: option.overallScoreDelta,
          observations: option.goalSatisfaction.map((goal) => {
            const display = displayGoalObservation(goal);
            return { metricId: display.metricId, label: display.label, before: display.before, after: display.after, delta: display.delta, unit: display.unit };
          })
        }))
      } : undefined,
      locale,
      isCurrent: () => {
        const state = useStudioStore.getState();
        return state.placedUnits === capturedPlacedUnits && state.workingRevisionId === capturedRevisionId && state.activeLayoutId === capturedDesignId;
      }
    };
  }

  async function handleEndCurrentGoal() {
    const input = requestInput();
    if (!input) return;
    await endCurrentGoal(input);
    setAgentUiRevision((value) => value + 1);
  }

  function createCandidateFromProposal(nextProposal?: DecisionProposal, lease?: CandidatePlanningGateLease) {
    if (!nextProposal) return;
    if (nextProposal.operations.length === 0) {
      if (lease) resolveCandidatePlanningTurn(lease, "planning_blocked");
      return;
    }
    if (activeCandidate) {
      if (lease) stageCandidateReplacement(lease, nextProposal);
      return;
    }
    const result = createDecisionCandidateDetailed(project, nextProposal);
    if (result.status !== "valid") {
      if (result.command.kind === "runtime_failure") {
        setCandidateFailureKey(result.command.failureKey);
        setCandidateError(undefined);
      } else {
        setCandidateFailureKey(undefined);
        setCandidateError(chinese ? "未能形成可执行调整，当前方案没有改变。" : "No executable adjustment could be formed. The layout is unchanged.");
      }
      return;
    }
    setCandidateFailureKey(undefined);
    setCandidateError(undefined);
    const created = useStudioStore.getState().candidate;
    if (created) {
      const presentation = responseComposer.composePlanningResult({ groundedGoalSet: nextProposal.groundedGoalSet, proposal: nextProposal, locale });
      appendCandidateReference(created.id, false, presentation.message);
    }
  }

  async function runGeneration() {
    setCandidateError(undefined);
    setDismissedCompletionId(candidate?.id);
    // A partially-consumed candidate (one option accepted, others not
    // dismissed) must not leave its preview overlay stuck on the canvas when
    // the user moves on to chat; the candidate data itself stays available
    // for "方案 X 提高了多少" questions and the review can be resumed.
    const currentCandidate = useStudioStore.getState().candidate;
    if (currentCandidate && currentCandidate.operations.some((operation) => candidateOperationStatus(currentCandidate, operation.operation.id) !== "pending")) {
      useStudioStore.getState().exitCandidatePreview();
    }
    const input = requestInput();
    if (!input) {
      setCandidateError(chinese ? "当前方案未能保存，暂时无法使用助手。" : "The current layout could not be saved, so the assistant is unavailable.");
      return;
    }
    const assistantOperationId = nextAssistantGateOperationId("assistant-operation");
    const lease = beginCandidatePlanningGate(assistantOperationId);
    activeGateLease.current = lease;
    const result = await requestAssistant(input);
    if (result?.proposal) createCandidateFromProposal(result.proposal, lease);
    else if (lease) resolveCandidatePlanningTurn(lease, result?.response.type === "answer" || result?.response.type === "clarification" ? "ordinary" : result ? "planning_blocked" : "turn_failed");
    if (activeGateLease.current?.assistantOperationId === assistantOperationId) activeGateLease.current = undefined;
  }

  async function continuePlanning(refresh = false) {
    setCandidateError(undefined);
    const input = requestInput();
    if (!input) {
      setCandidateError(chinese ? "当前方案未能保存，暂时无法生成调整方案。" : "The current layout could not be saved, so an adjustment cannot be generated.");
      return;
    }
    const assistantOperationId = nextAssistantGateOperationId("assistant-continuation");
    const lease = beginCandidatePlanningGate(assistantOperationId);
    activeGateLease.current = lease;
    const nextProposal = await (refresh ? regenerateRetainedFromCurrent(input) : planRetainedIntent(input));
    if (nextProposal) createCandidateFromProposal(nextProposal, lease);
    else if (lease) resolveCandidatePlanningTurn(lease, "turn_failed");
    if (activeGateLease.current?.assistantOperationId === assistantOperationId) activeGateLease.current = undefined;
  }

  function generate() {
    void runGeneration();
  }

  async function replaceWithLatestProposal() {
    const pendingGate = candidatePlanningGate?.phase === "pending_replacement" ? candidatePlanningGate : undefined;
    if (!pendingGate) return;
    const pendingProposal = pendingGate.proposalSnapshot;
    const capturedGateId = pendingGate.gateId;
    const result = await confirmCandidateReplacement(project, capturedGateId);
    if (!result) return;
    if (result.status !== "valid") {
      if (result.command.kind === "runtime_failure") {
        setCandidateFailureKey(result.command.failureKey);
        setCandidateError(undefined);
      } else if (result.status === "stale_operation") {
        setCandidateFailureKey(undefined);
        setCandidateError(undefined);
      } else {
        setCandidateFailureKey(undefined);
        setCandidateError(chinese ? "新方案创建失败，原有方案仍可继续处理。" : "The replacement plan could not be created. The original option remains available.");
      }
      return;
    }
    setCandidateFailureKey(undefined);
    setCandidateError(undefined);
    const created = useStudioStore.getState().candidate;
    if (created) {
      const presentation = responseComposer.composePlanningResult({ groundedGoalSet: pendingProposal.groundedGoalSet, proposal: pendingProposal, locale });
      appendCandidateReference(created.id, false, presentation.message);
    }
  }

  async function recoverFailedTurn(mode: "remote" | "local") {
    const input = requestInput();
    if (!input) {
      setCandidateError(chinese ? "当前方案未能保存，暂时无法恢复这次请求。" : "The current layout could not be saved, so this request cannot be recovered.");
      return;
    }
    const assistantOperationId = nextAssistantGateOperationId("assistant-recovery");
    const lease = beginCandidatePlanningGate(assistantOperationId);
    activeGateLease.current = lease;
    const result = await recoverFailedAssistant(input, mode);
    if (result?.proposal) createCandidateFromProposal(result.proposal, lease);
    else if (lease) resolveCandidatePlanningTurn(lease, result?.response.type === "answer" || result?.response.type === "clarification" ? "ordinary" : result ? "planning_blocked" : "turn_failed");
    if (activeGateLease.current?.assistantOperationId === assistantOperationId) activeGateLease.current = undefined;
  }

  function cancelCurrentAssistantRequest() {
    const lease = activeGateLease.current;
    const activeRequestIdentity = useDecisionAssistantStore.getState().activeRequestIdentity;
    void recordStudyEvent("assistant.request_cancelled", {
      turnId: activeRequestIdentity?.turnId,
      requestId: activeRequestIdentity?.requestId,
      reason: "participant_cancelled",
      proposalStatus,
      interactionStatus
    }, workingRevisionId);
    cancelAssistantRequest();
    if (lease) resolveCandidatePlanningTurn(lease, "cancelled");
    activeGateLease.current = undefined;
  }

  function regenerateStaleReplacement() {
    if (candidatePlanningGate?.phase !== "replacement_stale") return;
    setProposalInput(candidatePlanningGate.proposalSnapshot.userRequirement);
    void runGeneration();
  }

  const busy = proposalStatus === "calculating" || interactionStatus === "interpreting" || interactionStatus === "planning";
  const clearDisabled = busy || Boolean(candidatePlanningGate && candidateId && candidateMutationBlocked(candidatePlanningGate, candidateId));
  const goalSummaryText = currentGoalSummary && currentGoalSummary.labels.length > 0
    ? `${chinese ? "当前目标：" : "Current goal: "}${currentGoalSummary.labels.join(" · ")}${currentGoalSummary.overflowCount > 0 ? ` +${currentGoalSummary.overflowCount}` : ""}`
    : currentGoalVersion
      ? (chinese ? "当前无进行中的目标" : "No active goal")
      : undefined;
  const goalTransitionTexts = goalTransitions.map((item) =>
    item.transition === "new" ? (chinese ? "已设定目标" : "Goal set")
      : item.transition === "refine" ? (chinese ? "目标已更新" : "Goal updated")
        : (chinese ? "当前目标已结束" : "Current goal ended")
  );
  const assistantState = activeCandidate
    ? "candidate-review"
    : busy
      ? interactionStatus
      : proposalStatus === "error"
        ? "error"
        : assistantResponse?.type
          ?? (proposal?.operations.length === 0
            ? proposal.issues.length > 0 ? "clarification" : "analysis"
            : insights.length > 0 ? "insights" : insightStatus === "ready" ? "no-issues" : "idle");

  const latestAssistantRequestId = [...timeline].reverse().find((entry) => entry.kind === "assistant")?.requestId;
  const showExamples = !timeline.some((entry) => entry.kind === "user");
  const composerPrompts = [...new Set([
    ...(contextualPrompt && insightStatus !== "calculating" ? [contextualPrompt.text] : []),
    ...(showExamples ? examples : [])
  ])].slice(0, 2);
  const recoveryActions = recoveryActionsForFailure(failedTurn);
  const recoveryRunning = recoveryState === "retrying" || recoveryState === "local_fallback_running";
  const visibleProposalError = !failedTurn && proposalError && !timeline.some((entry) => entry.kind === "error" && entry.content === proposalError)
    ? proposalError
    : undefined;

  return <section className="studio-assistant flex h-full min-h-0 flex-col overflow-y-auto bg-white" aria-label={chinese ? "智能助手" : "Decision assistant"} data-testid="decision-assistant-panel" data-assistant-state={assistantState} data-agent-ui-revision={agentUiRevision}>
    <header className="flex shrink-0 items-center gap-1.5 px-3 pt-1.5">
      {showHeader ? <><Sparkles size={14} className="text-blue-600" /><h2 className="text-sm font-extrabold text-slate-800">{chinese ? "智能助手" : "Decision assistant"}</h2></> : null}
      {hasActiveGoal ? <button type="button" data-testid="assistant-end-current-goal" disabled={busy} onClick={() => void handleEndCurrentGoal()} className="rounded px-1.5 py-0.5 text-[9px] font-bold text-slate-500 underline">{chinese ? "结束当前目标" : "End current goal"}</button> : null}
      {conversation.length > 0 ? <button type="button" disabled={clearDisabled} onClick={() => { clearConversation(); }} className="ml-auto text-[9px] font-bold text-slate-500 underline disabled:text-slate-300 disabled:no-underline">{chinese ? "清空对话" : "Clear"}</button> : null}
      <button type="button" aria-label={chinese ? "查看AI数据说明" : "View AI data notice"} aria-expanded={showDataNotice} onClick={() => setShowDataNotice((value) => !value)} className="ml-auto inline-flex items-center gap-1 rounded p-1 text-[11px] text-slate-500 hover:bg-slate-100"><Info size={13} />{chinese ? "AI 数据说明" : "AI data notice"}</button>
    </header>
    {goalSummaryText ? <div className="shrink-0 border-b border-slate-100 px-3 py-1.5 text-[10px] font-semibold text-slate-700" data-testid="assistant-current-goal-summary">{goalSummaryText}</div> : null}
    {goalTransitionTexts.length > 0 ? <div className="shrink-0 border-b border-slate-100 px-3 py-1.5 text-[10px] text-slate-600" data-testid="assistant-goal-transitions">{goalTransitionTexts.join(" · ")}</div> : null}
    {candidateProvenance === "different" ? <div className="shrink-0 border-b border-slate-100 px-3 py-1.5 text-[10px] font-semibold text-amber-700" data-testid="assistant-candidate-old-goal">{chinese ? "基于旧目标生成" : "Generated for previous goals"}</div> : null}
    {showDataNotice ? <p className="mx-3 mt-2 shrink-0 rounded-md bg-slate-50 p-2 text-[10px] leading-4 text-slate-600" data-testid="assistant-data-notice">{chinese ? "部分追问可直接用本地评分回答。需要 AI 服务时，会附上最近的对话，仅发送理解需求所需的方案摘要，包括当前目标和最近操作的单元代号。空间计算和布局修改由 CoSpace 完成。" : "Some questions use local scores directly. When interpretation needs an AI service, it receives your request, recent conversation and a layout summary including the current goals and recently edited unit codes. CoSpace computes scores and applies layout changes locally."}</p> : null}

    <div ref={timelineRef} className="relative min-h-20 flex-1 scroll-pb-32 space-y-2 overflow-y-auto px-3 pb-4 pt-2" data-testid="assistant-conversation-timeline" onScroll={(event) => { const element = event.currentTarget; const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 72; timelineWasNearBottom.current = nearBottom; if (nearBottom) setNewMessageAvailable(false); }}>
      {timeline.length === 0 && insights.length === 0 ? <p className="px-1 text-xs leading-5 text-slate-600">{chinese ? "试着问“哪一项得分最低？”或说“保留宿舍，增加绿地”。调整建议可先预览，采用后才生效。" : "Try “Which score is lowest?” or “Keep the dorms and add greenery.” Preview suggestions before accepting them."}</p> : null}
      {insightStatus === "calculating" ? <div role="status" className="flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1.5 text-[10px] text-blue-700"><LoaderCircle size={12} className="animate-spin" />{chinese ? "正在分析布局" : "Analyzing layout"}</div> : null}
      {insightStatus === "error" && insightError ? <div role="alert" className="rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700">{chinese ? `布局分析暂时未能完成（${insightError}），下一次布局调整会自动重试。` : `Layout analysis could not finish (${insightError}); it will retry on the next adjustment.`}</div> : null}
      {insights.length > 0 ? <div className="space-y-2" data-testid="decision-insights">{insights.map((insight) => <article key={insight.insightId} className="mr-6 rounded-lg border border-blue-100 bg-blue-50 p-2" data-insight-severity={insight.severity}><div className="flex items-center gap-1 text-[11px] font-bold text-slate-800"><Lightbulb size={12} />{insight.title}</div><p className="mt-0.5 text-[10px] leading-4 text-slate-700">{insight.description}</p></article>)}</div> : null}
      {timeline.map((entry) => {
        if (entry.kind === "candidate" || entry.kind === "resumed-candidate") return entry.candidateId === candidateId && (activeCandidate || candidateId !== dismissedCompletionId) ? <div key={entry.entryId}><p className="mr-6 rounded-lg bg-blue-50 px-2.5 py-2 text-[11px] text-blue-900">{entry.content}</p>{repeatedCandidateNote ? <p className="mr-6 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800" data-testid="assistant-repeated-note">{repeatedCandidateNote}</p> : null}<CandidateReview project={project} proposal={proposal} onDismissCompletion={() => setDismissedCompletionId(candidateId)} /></div> : null;
        if (entry.kind === "user") return <div key={entry.entryId} className="ml-8 rounded-lg bg-blue-600 px-2.5 py-2 text-[11px] leading-4 text-white" data-testid="assistant-user-message">{entry.content}</div>;
        if (entry.kind === "error") return <div key={entry.entryId} role="alert" className="mr-6 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] text-rose-700">{entry.content}</div>;
        if (entry.kind === "assistant" && entry.requestId === latestAssistantRequestId && assistantResponse) return <div key={entry.entryId}><AssistantResponseCard response={assistantResponse} evidence={assistantEvidenceCatalog} onPlan={() => void continuePlanning()} planning={interactionStatus === "planning"} planningLabel={planningContinuation?.ctaLabel} chinese={chinese} />{proposal && proposal.operations.length === 0 ? <CandidateReview project={project} proposal={proposal} /> : null}</div>;
        return <div key={entry.entryId} className="mr-6 rounded-lg bg-slate-100 px-2.5 py-2 text-[11px] leading-4 text-slate-700" data-testid="assistant-message" data-message-source={entry.source}>{entry.content || (chinese ? "（无文字说明，请查看下方方案。）" : "(No text; see the options below.)")}</div>;
      })}
      {timeline.length === 0 && assistantResponse ? <AssistantResponseCard response={assistantResponse} evidence={assistantEvidenceCatalog} onPlan={() => void continuePlanning()} planning={interactionStatus === "planning"} planningLabel={planningContinuation?.ctaLabel} chinese={chinese} /> : null}
      {timeline.length === 0 && !assistantResponse && proposal ? <CandidateReview project={project} proposal={proposal} onDismissCompletion={() => setDismissedCompletionId(candidateId)} /> : null}
      {visibleProposalError || candidateError || candidateFailure || continuationFailure ? <div role="alert" data-runtime-stage={candidateFailure?.error.stage ?? continuationFailure?.error.stage} className="rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700"><span>{candidateFailure?.error.safeMessage ?? continuationFailure?.error.safeMessage ?? candidateError ?? visibleProposalError}</span>{candidateFailure && proposal ? <button type="button" onClick={() => createCandidateFromProposal(proposal)} className="ml-2 font-bold underline">{chinese ? "重试" : "Retry"}</button> : null}{continuationFailure && continuationFailure.error.recoverability === "retry" ? <button type="button" onClick={() => void continuePlanning()} className="ml-2 font-bold underline">{chinese ? "重试" : "Retry"}</button> : null}{continuationFailure && continuationFailure.error.recoverability === "regenerate_current" ? <button type="button" onClick={() => void continuePlanning(true)} className="ml-2 font-bold underline">{chinese ? "基于最新方案重新生成" : "Regenerate from current layout"}</button> : null}</div> : null}
      {failedTurn && recoveryActions.length > 0 ? <div className="flex gap-1.5" data-testid="assistant-recovery-actions" data-recovery-state={recoveryState}>
        {recoveryActions.includes("retry") || recoveryActions.includes("regenerate_current") ? <button type="button" disabled={busy || recoveryRunning} data-testid={recoveryActions.includes("regenerate_current") ? "assistant-regenerate-current" : "assistant-retry"} onClick={() => void recoverFailedTurn("remote")} className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700 disabled:bg-slate-100 disabled:text-slate-400">{recoveryRunning ? (chinese ? "正在恢复…" : "Recovering…") : recoveryActions.includes("regenerate_current") ? (chinese ? "基于最新方案重新生成" : "Regenerate from current layout") : (chinese ? "重试" : "Retry")}</button> : null}
        {recoveryActions.includes("local_fallback") ? <button type="button" disabled={busy || recoveryRunning} data-testid="assistant-use-basic" onClick={() => void recoverFailedTurn("local")} className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700 disabled:bg-slate-100 disabled:text-slate-400">{recoveryRunning ? (chinese ? "正在恢复…" : "Recovering…") : (chinese ? "使用基础解析" : "Use basic parser")}</button> : null}
      </div> : null}
      {recoveryState === "recovered" && timeline.at(-1)?.recoveryOfRequestId ? <p className="rounded-md bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700" data-testid="assistant-recovered-note">{chinese ? "上次的失败已恢复，新的结果已显示在上方。" : "The previous failure was recovered; the new result is shown above."}</p> : null}
      {candidatePlanningGate && activeCandidate ? <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900" data-testid="candidate-replacement-choice" data-gate-phase={candidatePlanningGate.phase}><p className="font-bold">{candidatePlanningGate.phase === "turn_pending" ? (chinese ? "正在判断新请求，当前建议暂时锁定。" : "Checking the new request. The current suggestion is temporarily locked.") : candidatePlanningGate.phase === "pending_replacement" ? (chinese ? "当前建议已暂时锁定。请选择继续当前建议，或根据最新目标替换。" : "The current suggestion is locked. Continue it or replace it using the latest goal.") : candidatePlanningGate.phase === "replacement_stale" ? (chinese ? "当前建议已在其他操作中变化。请基于最新方案重新生成，或取消本次新规划。" : "The current suggestion changed elsewhere. Regenerate from the latest layout or cancel this new plan.") : (chinese ? "新规划尚未生效。请重试，或明确继续当前建议。" : "The new plan is not active. Retry it or explicitly continue the current suggestion.")}</p>{candidatePlanningGate.phase === "pending_replacement" || candidatePlanningGate.phase === "replacement_stale" ? <div className="mt-1.5 rounded bg-white/70 px-2 py-1"><p className="font-bold">{candidatePlanningGate.proposalSnapshot.summary}</p><p className="mt-0.5 text-[10px]">{candidatePlanningGate.proposalSnapshot.groundedGoalSet?.primaryGoals.map((goal) => goal.sourceMeaning).join(" · ")}</p></div> : null}<div className="mt-2 flex gap-1.5"><button type="button" disabled={Boolean(candidatePlanningGate.activeAssistantOperationId)} onClick={() => { cancelPendingCandidateReplacement(candidatePlanningGate.gateId); resumeCandidateReview(); }} className="flex-1 rounded bg-white px-2 py-1.5 font-bold ring-1 ring-amber-200 disabled:text-slate-300">{chinese ? "继续当前建议" : "Continue current"}</button>{candidatePlanningGate.phase === "pending_replacement" ? <button type="button" disabled={Boolean(candidatePlanningGate.activeAssistantOperationId)} onClick={() => void replaceWithLatestProposal()} className="flex-1 rounded bg-amber-600 px-2 py-1.5 font-bold text-white disabled:bg-slate-300">{chinese ? "按最新目标替换建议" : "Replace using latest goal"}</button> : candidatePlanningGate.phase === "replacement_stale" ? <button type="button" disabled={Boolean(candidatePlanningGate.activeAssistantOperationId)} onClick={regenerateStaleReplacement} className="flex-1 rounded bg-amber-600 px-2 py-1.5 font-bold text-white disabled:bg-slate-300">{chinese ? "基于最新方案重新生成" : "Regenerate from latest"}</button> : null}</div></div> : null}
    </div>
      {newMessageAvailable ? <button type="button" className="mx-auto -mt-8 mb-1 z-20 rounded-full bg-slate-800 px-3 py-1 text-[10px] font-bold text-white shadow" onClick={() => { const element = timelineRef.current; if (element) element.scrollTo({ top: element.scrollHeight, behavior: "smooth" }); timelineWasNearBottom.current = true; setNewMessageAvailable(false); }}>{chinese ? "↓ 新消息" : "↓ New message"}</button> : null}

    <div className="assistant-compose sticky bottom-0 z-10 shrink-0 border-t border-slate-200 bg-white p-3" data-testid="assistant-composer">
      {studyBlocked ? <p className="mb-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[10px] font-semibold text-amber-800">{chinese ? "研究流程当前未进入AI辅助阶段。" : "The study has not entered the AI-assisted stage."}</p> : null}
      <textarea id="decision-requirement" data-testid="decision-requirement" maxLength={2000} disabled={studyBlocked} value={proposalInput} onChange={(event) => setProposalInput(event.target.value)} aria-label={chinese ? "输入问题或调整目标" : "Question or design goal"} placeholder={chinese ? "输入问题或调整目标…" : "Describe an idea, question, or desired spatial change."} className="block min-h-14 w-full resize-y select-text rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100" />
      {composerPrompts.length > 0 ? <div className="assistant-prompts mt-1.5 grid grid-cols-1 gap-0.5" data-testid="assistant-local-examples">{composerPrompts.map((example) => <button key={example} type="button" onClick={() => { setProposalInput(example); document.getElementById("decision-requirement")?.focus(); }} className="truncate rounded px-1 py-1 text-left text-[11px] text-slate-600 before:mr-1.5 before:text-slate-400 before:content-['↗'] hover:bg-slate-50 hover:text-blue-700">{example}</button>)}</div> : null}
      <div className="mt-1.5 flex justify-end gap-1.5"><button type="button" data-testid="decision-generate" onClick={generate} disabled={busy || studyBlocked} className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-950 disabled:bg-slate-300">{busy ? <LoaderCircle size={12} className="animate-spin" /> : <Send size={12} />}{busy ? (chinese ? interactionStatus === "planning" ? "正在计算…" : "正在理解…" : interactionStatus === "planning" ? "Planning…" : "Interpreting…") : (chinese ? "发送" : "Send")}</button>{busy ? <button type="button" data-testid="decision-cancel" onClick={cancelCurrentAssistantRequest} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700"><XCircle size={12} />{chinese ? "取消" : "Cancel"}</button> : null}</div>
    </div>
  </section>;
}
