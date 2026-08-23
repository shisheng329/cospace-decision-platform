"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import type { CandidateAnalysisComparison, DecisionProposal } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { candidateOperationStatus, candidateOptionEvaluationState, candidateOptionStatus, candidateOptions, isActiveCandidate, projectCandidateLayout } from "@/engines/candidate-layout-engine";
import { compareCandidateAnalysis } from "@/engines/decision-engine/candidate-validation";
import { useLocale } from "@/components/layout/LocaleProvider";
import { presentCandidateOperation, presentDelta, presentGoalSatisfaction, primaryCandidateDelta } from "./candidate-presentation";
import { useStudioStore } from "./studio-store";
import { useRuntimeFailureStore } from "./runtime-failure-store";
import { consumeLastCandidateTransaction, recordStudyEvent } from "@/features/study/study-store";
import { closeCandidatePreview, openCandidatePreview } from "@/features/study/study-view-lifecycle";
import { useStudyStore } from "@/features/study/study-store";

function resultMessage(status: string, chinese: boolean) {
  if (status === "valid") return undefined;
  if (status === "candidate_operation_locked") return chinese ? "当前正在确认新的调整目标，请先完成或取消替换。" : "A new adjustment goal is being confirmed. Complete or cancel the replacement first.";
  if (status === "stale" || status === "stale_operation") return chinese ? "当前布局已变化，请重新生成建议。" : "The layout changed. Generate a new suggestion.";
  return chinese ? "本次调整未能保存，当前方案和建议均未改变。" : "The adjustment could not be saved. The layout and suggestion are unchanged.";
}

export function CandidateReview({ project, proposal, onDismissCompletion }: { project: Project; proposal?: DecisionProposal; onDismissCompletion?: () => void }) {
  const { locale } = useLocale();
  const chinese = locale === "zh";
  const candidate = useStudioStore((state) => state.candidate);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const visibilityProbes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const spatialAnalysisParameters = useStudioStore((state) => state.spatialAnalysisParameters);
  const acceptOne = useStudioStore((state) => state.acceptCandidateOperationAsync);
  const acceptOption = useStudioStore((state) => state.acceptCandidateOptionAsync);
  const acceptAll = useStudioStore((state) => state.acceptAllCandidateOperationsAsync);
  const rejectOne = useStudioStore((state) => state.rejectCandidateOperation);
  const abandon = useStudioStore((state) => state.rejectCandidate);
  const setHovered = useStudioStore((state) => state.setHoveredCandidateOperationId);
  const setFocusedOption = useStudioStore((state) => state.setFocusedCandidateOptionId);
  const refreshStatus = useStudioStore((state) => state.candidateRefreshStatus);
  const refreshOptions = useStudioStore((state) => state.refreshCandidateOptionsAsync);
  const candidatePlanningGate = useStudioStore((state) => state.candidatePlanningGate);
  const studySessionId = useStudyStore((state) => state.active?.session.sessionId);
  const [comparison, setComparison] = useState<CandidateAnalysisComparison>();
  const [busy, setBusy] = useState<string>();
  const [feedback, setFeedback] = useState<string>();
  const [failureKey, setFailureKey] = useState<string>();
  const runtimeFailure = useRuntimeFailureStore((state) => {
    const selected = failureKey ? state.failures[failureKey] : undefined;
    const refresh = candidate ? state.failures[`candidate_refresh:${candidate.id}`] : undefined;
    return selected ?? refresh;
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const active = isActiveCandidate(candidate);
  const planningLocked = Boolean(candidatePlanningGate && candidate?.id === candidatePlanningGate.candidateId);
  const pending = useMemo(() => active ? candidate.operations.filter((item) => candidateOperationStatus(candidate, item.operation.id) === "pending") : [], [active, candidate]);
  const acceptedCount = candidate?.operations.filter((item) => candidateOperationStatus(candidate, item.operation.id) === "accepted").length ?? 0;
  const rejectedCount = candidate?.operations.filter((item) => candidateOperationStatus(candidate, item.operation.id) === "rejected").length ?? 0;
  const invalidCount = candidate?.operations.filter((item) => candidateOperationStatus(candidate, item.operation.id) === "invalid").length ?? 0;
  const explicitOptions = candidate?.options?.length ? candidateOptions(candidate) : [];
  const optionsNeedRefresh = Boolean(candidate && explicitOptions.some((option) => candidateOptionEvaluationState(candidate, option.optionId) === "refresh_required"));

  function affectedPlacementIds(operationIds: string[]) {
    if (!candidate) return [];
    return [...new Set(candidate.operations.filter((item) => operationIds.includes(item.operation.id)).flatMap((item) => {
      const operation = item.operation;
      return operation.kind === "add" || operation.kind === "remove" ? [operation.placement.id] : [operation.before.id, operation.after.id];
    }))];
  }

  function inspectCandidate(detailId: string, detailKind: "option" | "operation", opening: boolean) {
    if (!candidate || !opening) return;
    void recordStudyEvent("candidate.inspected", {
      candidateId: candidate.id,
      proposalId: candidate.decisionProposalSnapshot?.proposalId,
      detailId,
      detailKind
    }, workingRevisionId);
  }

  useEffect(() => {
    if (!active || planningLocked || !optionsNeedRefresh || refreshStatus !== "idle") return;
    void refreshOptions(project);
  }, [active, optionsNeedRefresh, planningLocked, project, refreshOptions, refreshStatus]);

  useEffect(() => {
    if (!active || !candidate) return;
    openCandidatePreview(candidate.id, {
      candidateId: candidate.id,
      proposalId: candidate.decisionProposalSnapshot?.proposalId,
      operationIds: candidate.operations.map((item) => item.operation.id)
    }, workingRevisionId);
    return () => { void closeCandidatePreview(candidate.id, "component_unmount"); };
  }, [active, candidate, studySessionId, workingRevisionId]);

  useEffect(() => {
    let mounted = true;
    if (!active || !workingRevisionId) { setComparison(undefined); return () => { mounted = false; }; }
    void compareCandidateAnalysis({ project, candidate, placedUnits, workingRevisionId, designId: activeLayoutId, analysisState: { visibilityProbes, activeProbeId, spatialAnalysisParameters } })
      .then((value) => { if (mounted) setComparison(value); })
      .catch(() => { if (mounted) setComparison(undefined); });
    return () => { mounted = false; };
  }, [active, activeLayoutId, activeProbeId, candidate, placedUnits, project, spatialAnalysisParameters, visibilityProbes, workingRevisionId]);

  async function accept(operationId: string) {
    setBusy(operationId); setFeedback(undefined);
    try {
      const result = await acceptOne(project, operationId);
      if (result.kind === "runtime_failure") { setFailureKey(result.failureKey); setFeedback(undefined); }      else {
        setFeedback(resultMessage(result.status, chinese));
        if (result.status === "valid" && candidate) {
          const transaction = consumeLastCandidateTransaction();
          void recordStudyEvent("candidate.accepted", {
            candidateId: candidate.id, proposalId: candidate.decisionProposalSnapshot?.proposalId,
            operationIds: [operationId], affectedPlacementIds: affectedPlacementIds([operationId]),
            layoutTransactionId: transaction?.transactionId, resultingRevisionId: transaction?.resultingRevisionId,
            decisionLifecycleReason: "participant_clicked_accept"
          }, transaction?.resultingRevisionId ?? useStudioStore.getState().workingRevisionId);
        } else if (result.status === "stale_operation") {
          void recordStudyEvent("candidate.invalidated", { candidateId: candidate?.id, operationId, status: result.status }, workingRevisionId);
        }
      }
    } catch {
      setFeedback(resultMessage("invalid_transaction", chinese));
    } finally {
      setBusy(undefined);
    }
  }

  async function acceptAvailable() {
    setBusy("all"); setFeedback(undefined);
    try {
      const result = await acceptAll(project);
      if (result.kind === "runtime_failure") { setFailureKey(result.failureKey); setFeedback(undefined); }
      else {
        setFeedback(resultMessage(result.status, chinese));
        if (result.status === "valid" && candidate) {
          const operationIds = pending.map((item) => item.operation.id);
          const transaction = consumeLastCandidateTransaction();
          void recordStudyEvent("candidate.accepted", {
            candidateId: candidate.id, proposalId: candidate.decisionProposalSnapshot?.proposalId,
            operationIds, affectedPlacementIds: affectedPlacementIds(operationIds),
            layoutTransactionId: transaction?.transactionId, resultingRevisionId: transaction?.resultingRevisionId,
            decisionLifecycleReason: "participant_clicked_accept"
          }, transaction?.resultingRevisionId ?? useStudioStore.getState().workingRevisionId);
        }
      }
    } catch {
      setFeedback(resultMessage("invalid_transaction", chinese));
    } finally {
      setBusy(undefined);
    }
  }

  function reject(operationId: string) {
    setBusy(operationId); setFeedback(undefined);
    try {
      const status = rejectOne(project, operationId);
      setFeedback(resultMessage(status, chinese));
      if (status === "valid") void recordStudyEvent("candidate.rejected", {
        candidateId: candidate?.id, proposalId: candidate?.decisionProposalSnapshot?.proposalId,
        operationId, affectedPlacementIds: affectedPlacementIds([operationId]),
        decisionLifecycleReason: "participant_clicked_reject"
      }, useStudioStore.getState().workingRevisionId);
    } catch {
      setFeedback(resultMessage("invalid_transaction", chinese));
    } finally {
      setBusy(undefined);
    }
  }

  function abandonRemaining() {
    setBusy("abandon"); setFeedback(undefined);
    try {
      const pendingOperationIds = pending.map((item) => item.operation.id);
      const status = abandon();
      setFeedback(resultMessage(status, chinese));
      if (status === "valid") void recordStudyEvent("candidate.abandoned", {
        candidateId: candidate?.id, proposalId: candidate?.decisionProposalSnapshot?.proposalId,
        operationIds: pendingOperationIds, decisionLifecycleReason: "participant_abandoned_remaining"
      }, useStudioStore.getState().workingRevisionId);
    } catch {
      setFeedback(resultMessage("invalid_transaction", chinese));
    } finally {
      setBusy(undefined);
    }
  }

  async function adoptOption(optionId: string) {
    setBusy(optionId); setFeedback(undefined);
    try {
      const result = await acceptOption(project, optionId);
      if (result.kind === "runtime_failure") { setFailureKey(result.failureKey); setFeedback(undefined); }
      else {
        setFeedback(resultMessage(result.status, chinese));
        if (result.status === "valid" && candidate) {
          const option = explicitOptions.find((item) => item.optionId === optionId);
          const operationIds = option?.operationIds ?? [];
          const transaction = consumeLastCandidateTransaction();
          void recordStudyEvent("candidate.accepted", {
            candidateId: candidate.id, proposalId: candidate.decisionProposalSnapshot?.proposalId,
            candidateOptionId: optionId, operationIds, affectedPlacementIds: affectedPlacementIds(operationIds),
            layoutTransactionId: transaction?.transactionId, resultingRevisionId: transaction?.resultingRevisionId,
            decisionLifecycleReason: "participant_clicked_accept"
          }, transaction?.resultingRevisionId ?? useStudioStore.getState().workingRevisionId);
        }
      }
    } catch {
      setFeedback(resultMessage("invalid_transaction", chinese));
    } finally {
      setBusy(undefined);
    }
  }

  function retryFailedAction() {
    const context = runtimeFailure?.retryContext;
    setFailureKey(undefined);
    if (context?.optionId) return void adoptOption(context.optionId);
    if (context?.operationId) return void accept(context.operationId);
    return void acceptAvailable();
  }

  const proposalBelongsToCandidate = Boolean(
    proposal && candidate?.decisionProposalSnapshot?.proposalId === proposal.proposalId
  );
  const proposalIsNonCandidateResult = Boolean(proposal && proposal.operations.length === 0);
  if (!candidate || (!active && proposalIsNonCandidateResult && !proposalBelongsToCandidate)) {
    if (!proposal) return null;
    if (proposal.issues.length || proposal.unresolvedConstraints.length) return <div className="mt-2 rounded-md bg-amber-50 p-2 text-[11px] text-amber-800" data-testid="proposal-issues">{(proposal.issues.length ? proposal.issues.map((issue) => ({ key: issue.issueId, message: issue.message })) : proposal.unresolvedConstraints.map((message, index) => ({ key: `constraint-${index}`, message }))).map((issue) => <p key={issue.key}>{issue.message}</p>)}</div>;
    if (proposal.operations.length === 0) return <div className="mt-2 rounded-md border border-blue-100 bg-blue-50 p-2 text-[11px] text-blue-900" data-testid="proposal-analysis"><p className="font-extrabold">{proposal.summary}</p><p className="mt-1 leading-4 text-blue-800">{proposal.rationale}</p></div>;
    return null;
  }

  if (candidate.status === "stale") return <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800" role="status" data-testid="candidate-stale-message">{chinese ? "当前方案已经变化，请重新生成调整建议。" : "The layout has changed. Generate a new adjustment suggestion."}</div>;

  if (!active) return <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-800" data-testid="candidate-completion-summary">
    <div className="flex items-start justify-between gap-2"><div><p className="font-extrabold">{chinese ? "本次建议已处理" : "Suggestion processed"}</p><p className="mt-0.5">{chinese ? `接受 ${acceptedCount} 项，拒绝 ${rejectedCount} 项${invalidCount > 0 ? `，${invalidCount} 项无法执行` : ""}。${acceptedCount > 0 ? "当前方案已更新。" : "当前方案未改变。"}` : `${acceptedCount} accepted, ${rejectedCount} rejected${invalidCount > 0 ? `, ${invalidCount} unavailable` : ""}. ${acceptedCount > 0 ? "The layout is up to date." : "The layout is unchanged."}`}</p></div><button type="button" aria-label={chinese ? "关闭处理结果" : "Dismiss result"} onClick={onDismissCompletion} className="rounded p-1 hover:bg-emerald-100"><X size={13} /></button></div>
  </div>;

  if (explicitOptions.length > 0) return <div className="mt-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-cyan-200 bg-white" data-testid="candidate-review" data-candidate-status={candidate.status}>
    <div className="shrink-0 border-b border-cyan-100 bg-cyan-50 px-2.5 py-2">
      <p className="text-[11px] font-extrabold text-cyan-900">{chinese ? `找到 ${explicitOptions.length} 个可行方案` : `${explicitOptions.length} feasible options`}</p>
      <p className="mt-0.5 text-[10px] text-cyan-800">{chinese ? "每个方案是一套完整调整；采用后，其余兼容建议会基于最新布局重新计算。" : "Each option is a complete adjustment. Compatible suggestions are recalculated after adoption."}</p>
      {planningLocked ? <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800" data-testid="candidate-planning-lock">{chinese ? "当前建议已暂时锁定；新的请求处理完成前只能查看。" : "This suggestion is temporarily locked and read-only while the new request is handled."}</p> : null}
      {candidate.source === "ai" && (candidate.coverageCompleteness === "legacy-limited" || candidate.decisionProposalSnapshot?.schemaVersion !== "1.3.0") ? <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-800" data-testid="candidate-legacy-coverage">{chinese ? "该历史建议创建于旧版本，完整目标比较不可用。" : "This historical suggestion has limited goal comparison data."}</p> : null}
    </div>
    {optionsNeedRefresh ? <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] text-amber-800" data-testid="candidate-refresh-required">
      <p>{refreshStatus === "refreshing" ? (chinese ? "正在根据最新方案更新剩余建议……" : "Updating remaining suggestions for the latest layout…") : (chinese ? "剩余建议的比较结果需要重新计算。" : "The remaining comparisons need to be recalculated.")}</p>
      {refreshStatus === "failed" ? <button type="button" onClick={() => void refreshOptions(project)} className="mt-1 rounded bg-white px-2 py-1 font-bold ring-1 ring-amber-300">{chinese ? "重新计算剩余建议" : "Recalculate suggestions"}</button> : null}
    </div> : null}
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2" data-testid="candidate-option-list">
      {explicitOptions.map((option) => {
        const status = candidateOptionStatus(candidate, option.optionId);
        const pendingOption = status === "pending" || status === "partially_accepted";
        const fresh = candidateOptionEvaluationState(candidate, option.optionId) === "fresh";
        const firstOperationId = option.operationIds[0];
        const optionOperations = candidate.operations.filter((item) => option.operationIds.includes(item.operation.id));
        const detailsOpen = expanded[option.optionId] === true;
        return <article key={option.optionId} data-candidate-option-card={option.optionId} tabIndex={0} onMouseEnter={() => { setFocusedOption(option.optionId); setHovered(firstOperationId); }} onMouseLeave={() => { setFocusedOption(undefined); setHovered(undefined); }} onFocus={() => { setFocusedOption(option.optionId); setHovered(firstOperationId); }} onBlur={() => { setFocusedOption(undefined); setHovered(undefined); }} className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-cyan-500">
          <div className="flex items-start justify-between gap-2"><div><p className="font-extrabold text-slate-800">{option.title}</p><p className="mt-0.5 text-[10px] text-slate-500">{fresh ? option.summary : (chinese ? "正在核对最新布局下的改善效果。" : "Checking its benefit against the latest layout.")}</p></div>{fresh && option.recommended ? <span className="rounded-full bg-cyan-100 px-1.5 py-0.5 text-[9px] font-bold text-cyan-800">{chinese ? "推荐" : "Recommended"}</span> : null}</div>
          <div className="mt-2 space-y-1">
            {fresh ? option.goalSatisfaction.filter((goal) => goal.priority === "primary").map((goal) => <p key={goal.goalId} data-goal-support={goal.support} className={`rounded px-2 py-1 font-semibold ${goal.tradeoff ? "bg-amber-50 text-amber-900" : goal.support === "drives-planning" ? "bg-cyan-50 text-cyan-900" : "bg-slate-100 text-slate-700"}`}>{presentGoalSatisfaction(goal, locale)}{goal.support === "evaluation-only" ? (chinese ? " · 仅评价" : " · Evaluation only") : ""}{goal.tradeoff ? (chinese ? " · 存在权衡" : " · Trade-off") : ""}</p>) : null}
          </div>
          <p className="mt-1.5 text-[10px] text-slate-600">{chinese ? `包含 ${optionOperations.length} 项调整` : `${optionOperations.length} operations`}</p>
          {pendingOption ? <button type="button" disabled={planningLocked || Boolean(busy) || !fresh} onClick={() => void adoptOption(option.optionId)} className="mt-2 w-full rounded bg-cyan-600 px-2 py-1.5 font-bold text-white disabled:bg-slate-300">{busy === option.optionId ? (chinese ? "保存中…" : "Saving…") : !fresh ? (chinese ? "等待重新计算" : "Awaiting recalculation") : (chinese ? "采用此方案" : "Adopt this option")}</button> : <p className="mt-2 rounded bg-slate-100 px-2 py-1 text-center font-bold text-slate-500">{status === "accepted" ? (chinese ? "已采用" : "Adopted") : (chinese ? "已结束" : "Closed")}</p>}
          <button type="button" aria-expanded={detailsOpen} onClick={() => { inspectCandidate(option.optionId, "option", !detailsOpen); setExpanded((current) => ({ ...current, [option.optionId]: !detailsOpen })); }} className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">{detailsOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}{chinese ? "查看调整" : "View operations"}</button>
          {detailsOpen ? <div className="mt-1.5 space-y-1 border-t border-slate-200 pt-1.5">{option.goalSatisfaction.filter((goal) => goal.priority === "secondary").map((goal) => <p key={goal.goalId} className="text-[10px] text-slate-600">{presentGoalSatisfaction(goal, locale)}</p>)}{optionOperations.map((item) => { const presentation = presentCandidateOperation(project, item.operation, locale); return <div key={item.operation.id}><p className="font-bold text-slate-700">{presentation.title}</p><p className="text-[10px] text-slate-500">{presentation.location}</p></div>; })}</div> : null}
        </article>;
      })}
      {runtimeFailure || feedback ? <p role="alert" data-runtime-stage={runtimeFailure?.error.stage} className="rounded bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700"><span>{runtimeFailure?.error.safeMessage ?? feedback}</span>{runtimeFailure?.retryContext ? <button type="button" onClick={retryFailedAction} className="ml-2 font-bold underline">{chinese ? "重试" : "Retry"}</button> : null}</p> : null}
    </div>
    <div className="sticky bottom-0 z-10 shrink-0 border-t border-slate-200 bg-white p-2 shadow-[0_-4px_12px_rgba(15,23,42,0.08)]"><button type="button" disabled={planningLocked || Boolean(busy)} onClick={abandonRemaining} className="w-full rounded bg-white px-2 py-1.5 text-[11px] font-bold text-rose-600 ring-1 ring-rose-200 disabled:text-slate-300">{chinese ? "放弃这些方案" : "Abandon options"}</button></div>
  </div>;

  const primaryDelta = primaryCandidateDelta(comparison);
  const targetLabel = comparison?.target?.label;
  const projectedCount = projectCandidateLayout(project, placedUnits, candidate).length;
  return <div className="mt-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-cyan-200 bg-white" data-testid="candidate-review" data-candidate-status={candidate.status}>
    <div className="shrink-0 border-b border-cyan-100 bg-cyan-50 px-2.5 py-2">
      <p className="text-[11px] font-extrabold text-cyan-900">{chinese ? `已生成 ${pending.length} 条调整建议` : `${pending.length} adjustment suggestions`}</p>
      {planningLocked ? <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800" data-testid="candidate-planning-lock">{chinese ? "当前建议已暂时锁定；新的请求处理完成前只能查看。" : "This suggestion is temporarily locked and read-only while the new request is handled."}</p> : null}
      {comparison ? <p className="mt-0.5 text-[10px] text-cyan-800">{chinese ? `当前 ${placedUnits.length} 个单元，调整后 ${projectedCount} 个单元。` : `${placedUnits.length} units now, ${projectedCount} after adjustment.`}</p> : null}
    </div>
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2" data-testid="candidate-operation-list">
      {pending.map((item) => {
        const presentation = presentCandidateOperation(project, item.operation, locale);
        const source = proposal?.operations.find((operation) => operation.operation.id === item.operation.id) ?? candidate.decisionProposalSnapshot?.operations.find((operation) => operation.operation.id === item.operation.id);
        const detailsOpen = expanded[item.operation.id] === true;
        return <article key={item.operation.id} data-candidate-operation-card={item.operation.id} onMouseEnter={() => setHovered(item.operation.id)} onMouseLeave={() => setHovered(undefined)} onFocusCapture={() => setHovered(item.operation.id)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHovered(undefined); }} className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
          <div className="font-extrabold text-slate-800">{presentation.title}</div>
          <div className="mt-0.5 text-[10px] text-slate-500">{presentation.location}</div>
          {source?.reason ? <p className="mt-1.5 leading-4 text-slate-700">{source.reason}</p> : null}
          {primaryDelta ? <p className="mt-1 rounded bg-cyan-50 px-2 py-1 font-semibold text-cyan-900">{targetLabel ? `${targetLabel} · ` : ""}{presentDelta(primaryDelta, locale)}</p> : null}
          <div className="mt-2 flex gap-1.5">
            <button type="button" disabled={planningLocked || Boolean(busy)} onClick={() => void accept(item.operation.id)} className="flex-1 rounded bg-cyan-600 px-2 py-1.5 font-bold text-white disabled:bg-slate-300">{busy === item.operation.id ? (chinese ? "保存中…" : "Saving…") : (chinese ? "接受此项" : "Accept")}</button>
            <button type="button" disabled={planningLocked || Boolean(busy)} onClick={() => reject(item.operation.id)} className="flex-1 rounded bg-white px-2 py-1.5 font-bold text-rose-600 ring-1 ring-rose-200 disabled:text-slate-300">{chinese ? "拒绝此项" : "Reject"}</button>
          </div>
          <button type="button" aria-expanded={detailsOpen} onClick={() => { inspectCandidate(item.operation.id, "operation", !detailsOpen); setExpanded((current) => ({ ...current, [item.operation.id]: !detailsOpen })); }} className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">{detailsOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}{chinese ? "查看详情" : "Details"}</button>
          {detailsOpen ? <div className="mt-1.5 space-y-1 border-t border-slate-200 pt-1.5 text-[10px] text-slate-600">{source?.expectedImpact ? <p>{source.expectedImpact}</p> : null}{source?.risk ? <p>{chinese ? "注意：" : "Risk: "}{source.risk}</p> : null}{comparison?.deltas.filter((delta) => delta.delta !== null).map((delta) => <p key={delta.layerId}>{chinese ? "全局 · " : "Global · "}{presentDelta(delta, locale)}</p>)}</div> : null}
        </article>;
      })}
      {proposal?.issues.map((issue) => <p key={issue.issueId} className="rounded bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800">{issue.message}</p>)}
      {runtimeFailure || feedback ? <p role="alert" data-runtime-stage={runtimeFailure?.error.stage} className="rounded bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700"><span>{runtimeFailure?.error.safeMessage ?? feedback}</span>{runtimeFailure?.retryContext ? <button type="button" onClick={retryFailedAction} className="ml-2 font-bold underline">{chinese ? "重试" : "Retry"}</button> : null}</p> : null}
    </div>
    {pending.length > 0 ? <div className="sticky bottom-0 z-10 flex shrink-0 gap-1.5 border-t border-slate-200 bg-white p-2 shadow-[0_-4px_12px_rgba(15,23,42,0.08)]" data-testid="candidate-sticky-actions">
      <button type="button" disabled={planningLocked || Boolean(busy)} onClick={() => void acceptAvailable()} className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-cyan-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300"><Check size={12} />{busy === "all" ? (chinese ? "保存中…" : "Saving…") : (chinese ? "接受全部" : "Accept all")}</button>
      <button type="button" disabled={planningLocked || Boolean(busy)} onClick={abandonRemaining} className="flex-1 rounded bg-white px-2 py-1.5 text-[11px] font-bold text-rose-600 ring-1 ring-rose-200 disabled:text-slate-300">{chinese ? "放弃剩余" : "Abandon"}</button>
    </div> : null}
  </div>;
}
