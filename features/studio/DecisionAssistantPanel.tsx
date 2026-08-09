"use client";

import { useEffect, useMemo, useState } from "react";
import { Lightbulb, LoaderCircle, Sparkles, XCircle } from "lucide-react";
import type { Project } from "@/domain/types";
import { isActiveCandidate } from "@/engines/candidate-layout-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { CandidateReview } from "./CandidateReview";
import { useDecisionAssistantStore } from "./decision-assistant-store";
import { useStudioStore } from "./studio-store";

export function DecisionAssistantPanel({ project }: { project: Project }) {
  const { locale } = useLocale();
  const chinese = locale === "zh";
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const visibilityProbes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const spatialAnalysisParameters = useStudioStore((state) => state.spatialAnalysisParameters);
  const candidate = useStudioStore((state) => state.candidate);
  const createDecisionCandidate = useStudioStore((state) => state.createDecisionCandidate);
  const rejectCandidate = useStudioStore((state) => state.rejectCandidate);
  const resumeCandidateReview = useStudioStore((state) => state.resumeCandidateReview);
  const ensureWorkingRevision = useStudioStore((state) => state.ensureWorkingRevision);
  const insights = useDecisionAssistantStore((state) => state.insights);
  const insightStatus = useDecisionAssistantStore((state) => state.insightStatus);
  const insightError = useDecisionAssistantStore((state) => state.insightError);
  const proposalInput = useDecisionAssistantStore((state) => state.proposalInput);
  const proposal = useDecisionAssistantStore((state) => state.proposal);
  const proposalStatus = useDecisionAssistantStore((state) => state.proposalStatus);
  const proposalError = useDecisionAssistantStore((state) => state.proposalError);
  const setProposalInput = useDecisionAssistantStore((state) => state.setProposalInput);
  const restoreProposal = useDecisionAssistantStore((state) => state.restoreProposal);
  const requestProposal = useDecisionAssistantStore((state) => state.requestProposal);
  const cancelProposal = useDecisionAssistantStore((state) => state.cancelProposal);
  const [showReplacementChoice, setShowReplacementChoice] = useState(false);
  const [candidateError, setCandidateError] = useState<string>();
  const [dismissedCompletionId, setDismissedCompletionId] = useState<string>();
  const activeCandidate = isActiveCandidate(candidate);
  const analysisState = useMemo(() => ({ visibilityProbes, activeProbeId, spatialAnalysisParameters }), [activeProbeId, spatialAnalysisParameters, visibilityProbes]);

  useEffect(() => {
    const snapshot = candidate?.decisionProposalSnapshot;
    if (!proposal && activeCandidate && snapshot) restoreProposal({ ...snapshot, proposalId: `candidate-${candidate.id}`, projectId: project.id, designId: candidate.designId, baseRevisionId: candidate.baseRevisionId, baseLayoutFingerprint: candidate.baseLayoutFingerprint ?? snapshot.requestBaseline.layoutFingerprint, baseContextFingerprint: candidate.baseContextFingerprint ?? snapshot.requestBaseline.contextFingerprint });
  }, [activeCandidate, candidate, project.id, proposal, restoreProposal]);

  async function runGeneration() {
    setCandidateError(undefined);
    setDismissedCompletionId(candidate?.id);
    const ensuredRevisionId = workingRevisionId ?? ensureWorkingRevision(project);
    if (!ensuredRevisionId) {
      setCandidateError(chinese ? "当前方案未能保存，暂时无法生成建议。" : "The current layout could not be saved, so a suggestion cannot be generated yet.");
      return;
    }
    const baseline = useStudioStore.getState();
    const capturedPlacedUnits = baseline.placedUnits;
    const capturedRevisionId = baseline.workingRevisionId;
    const capturedDesignId = baseline.activeLayoutId;
    const nextProposal = await requestProposal({
      project,
      placedUnits: capturedPlacedUnits,
      workingRevisionId: ensuredRevisionId,
      designId: capturedDesignId,
      analysisState,
      selectedPlacementId: selectedPlacedId,
      selectedSpaceUnitId,
      isCurrent: () => {
        const state = useStudioStore.getState();
        return state.placedUnits === capturedPlacedUnits && state.workingRevisionId === capturedRevisionId && state.activeLayoutId === capturedDesignId;
      }
    });
    if (!nextProposal || nextProposal.operations.length === 0) return;
    const status = createDecisionCandidate(project, nextProposal);
    if (status !== "valid") setCandidateError(chinese ? "未能形成可执行调整，当前方案没有改变。" : "No executable adjustment could be formed. The layout is unchanged.");
  }

  function generate() {
    if (activeCandidate) { setShowReplacementChoice(true); return; }
    void runGeneration();
  }

  const assistantState = activeCandidate ? "candidate-review" : proposalStatus === "calculating" ? "generating" : proposalStatus === "error" || insightStatus === "error" ? "error" : proposal?.operations.length === 0 ? "clarification" : insights.length > 0 ? "insights" : insightStatus === "ready" ? "no-issues" : "idle";

  return <section className="flex h-full min-h-0 flex-col bg-white p-3" aria-label={chinese ? "智能建议" : "Decision assistant"} data-testid="decision-assistant-panel" data-assistant-state={assistantState}>
    <div className="flex shrink-0 items-center gap-1.5"><Sparkles size={14} className="text-blue-600" /><h2 className="text-sm font-extrabold text-slate-800">{chinese ? "智能建议" : "Decision assistant"}</h2></div>

    {!activeCandidate ? <div className="shrink-0">
      {insightStatus === "calculating" ? <div role="status" className="mt-2 flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1.5 text-[10px] text-blue-700"><LoaderCircle size={12} className="animate-spin" />{chinese ? "正在分析布局" : "Analyzing layout"}</div> : null}
      {insightStatus === "ready" && insights.length === 0 ? <div role="status" data-testid="decision-no-insights" className="mt-2 rounded-md bg-emerald-50 px-2 py-1.5 text-[10px] text-emerald-700">{chinese ? "当前布局暂无优先问题" : "No priority issues found"}</div> : null}
      {insightError ? <div role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700">{insightError}</div> : null}
      {insights.length > 0 ? <div className="mt-2 space-y-1.5" data-testid="decision-insights">{insights.map((insight) => <article key={insight.insightId} className="rounded-md border border-blue-100 bg-blue-50 p-2" data-insight-severity={insight.severity}><div className="flex items-center gap-1 text-[11px] font-bold text-slate-800"><Lightbulb size={12} />{insight.title}</div><p className="mt-0.5 text-[10px] leading-4 text-slate-700">{insight.description}</p>{insight.suggestedIntent ? <button type="button" className="mt-1 text-[10px] font-bold text-blue-700 underline" onClick={() => { setProposalInput(insight.suggestedIntent ?? ""); document.getElementById("decision-requirement")?.focus(); }}>{chinese ? "查看调整建议" : "View suggestion"}</button> : null}</article>)}</div> : null}

      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <label className="block text-[11px] font-bold text-slate-700" htmlFor="decision-requirement">{chinese ? "你想改善什么？" : "What would you like to improve?"}</label>
        <textarea id="decision-requirement" data-testid="decision-requirement" value={proposalInput} onChange={(event) => setProposalInput(event.target.value)} placeholder={chinese ? "例如：提高中央区域绿化" : "For example: improve central greenery"} className="mt-1 min-h-14 w-full resize-y rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-400" />
        <div className="mt-1.5 flex gap-1.5"><button type="button" data-testid="decision-generate" onClick={generate} disabled={proposalStatus === "calculating"} className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-blue-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300"><Sparkles size={12} />{proposalStatus === "calculating" ? (chinese ? "生成中…" : "Generating…") : (chinese ? "生成建议" : "Generate")}</button>{proposalStatus === "calculating" ? <button type="button" data-testid="decision-cancel" onClick={cancelProposal} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700"><XCircle size={12} />{chinese ? "取消" : "Cancel"}</button> : null}</div>
      </div>
    </div> : null}

    {showReplacementChoice && activeCandidate ? <div className="mt-2 shrink-0 rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900" data-testid="candidate-replacement-choice"><p className="font-bold">{chinese ? "当前仍有建议未处理" : "A suggestion is still active"}</p><div className="mt-2 flex gap-1.5"><button type="button" onClick={() => { resumeCandidateReview(); setShowReplacementChoice(false); }} className="flex-1 rounded bg-white px-2 py-1.5 font-bold ring-1 ring-amber-200">{chinese ? "继续处理" : "Continue"}</button><button type="button" onClick={() => { rejectCandidate(); setShowReplacementChoice(false); void runGeneration(); }} className="flex-1 rounded bg-amber-600 px-2 py-1.5 font-bold text-white">{chinese ? "放弃并重新生成" : "Abandon and regenerate"}</button></div></div> : null}
    {proposalError || candidateError ? <div role="alert" className="mt-2 shrink-0 rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700">{candidateError ?? proposalError}</div> : null}
    {proposalStatus === "ready" && proposal && proposal.operations.length === 0 ? <p className="mt-2 shrink-0 text-[11px] font-bold text-amber-800">{chinese ? "未能形成可执行调整" : "No executable adjustment was formed"}</p> : null}
    {candidate?.id !== dismissedCompletionId || activeCandidate ? <CandidateReview project={project} proposal={proposal} onDismissCompletion={() => setDismissedCompletionId(candidate?.id)} /> : proposal?.issues.length ? <CandidateReview project={project} proposal={proposal} /> : null}
  </section>;
}
