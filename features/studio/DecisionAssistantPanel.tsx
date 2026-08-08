"use client";

import { useEffect, useMemo } from "react";
import { CheckCircle2, Lightbulb, LoaderCircle, Sparkles, XCircle } from "lucide-react";
import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useDecisionAssistantStore } from "./decision-assistant-store";
import { useStudioStore } from "./studio-store";

function operationLabel(kind: string, chinese: boolean) {
  if (!chinese) return kind;
  if (kind === "add") return "新增";
  if (kind === "move") return "移动";
  if (kind === "rotate") return "旋转";
  if (kind === "remove") return "删除";
  return "调整";
}

export function DecisionAssistantPanel({ project }: { project: Project }) {
  const { locale } = useLocale();
  const chinese = locale === "zh";
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const visibilityProbes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const spatialAnalysisParameters = useStudioStore((state) => state.spatialAnalysisParameters);
  const insights = useDecisionAssistantStore((state) => state.insights);
  const insightStatus = useDecisionAssistantStore((state) => state.insightStatus);
  const insightError = useDecisionAssistantStore((state) => state.insightError);
  const proposalInput = useDecisionAssistantStore((state) => state.proposalInput);
  const proposal = useDecisionAssistantStore((state) => state.proposal);
  const candidateSnapshot = useStudioStore((state) => state.candidate?.decisionProposalSnapshot);
  const candidate = useStudioStore((state) => state.candidate);
  const proposalStatus = useDecisionAssistantStore((state) => state.proposalStatus);
  const proposalError = useDecisionAssistantStore((state) => state.proposalError);
  const setProposalInput = useDecisionAssistantStore((state) => state.setProposalInput);
  const restoreProposal = useDecisionAssistantStore((state) => state.restoreProposal);
  const requestProposal = useDecisionAssistantStore((state) => state.requestProposal);
  const createDecisionCandidate = useStudioStore((state) => state.createDecisionCandidate);
  const cancelProposal = useDecisionAssistantStore((state) => state.cancelProposal);
  const setViewIntent = (intent: string) => setProposalInput(intent);
  const revisionId = workingRevisionId ?? `draft-${project.id}`;
  const analysisState = useMemo(() => ({ visibilityProbes, activeProbeId, spatialAnalysisParameters }), [activeProbeId, spatialAnalysisParameters, visibilityProbes]);
  const assistantState = proposalStatus === "calculating"
    ? "generating"
    : proposalStatus === "error" || insightStatus === "error"
      ? "error"
      : proposalStatus === "ready" && proposal && proposal.operations.length === 0 && proposal.unresolvedConstraints.length > 0
        ? "clarification"
        : insightStatus === "calculating"
          ? "analyzing"
          : insights.length > 0
            ? "insights"
            : insightStatus === "ready"
              ? "no-issues"
              : "idle";
  useEffect(() => {
    if (!proposal && candidate && candidateSnapshot) {
      restoreProposal({ ...candidateSnapshot, proposalId: `candidate-${candidate.id}`, projectId: project.id, designId: candidate.designId, baseRevisionId: candidate.baseRevisionId, baseLayoutFingerprint: candidate.baseLayoutFingerprint ?? candidateSnapshot.requestBaseline.layoutFingerprint, baseContextFingerprint: candidate.baseContextFingerprint ?? candidateSnapshot.requestBaseline.contextFingerprint });
    }
  }, [candidate, candidateSnapshot, project.id, proposal, restoreProposal]);

  function generate() {
    void requestProposal({
      project,
      placedUnits,
      workingRevisionId: revisionId,
      designId: activeLayoutId,
      analysisState,
      selectedPlacementId: selectedPlacedId,
      selectedSpaceUnitId,
      isCurrent: () => {
        const state = useStudioStore.getState();
        return state.placedUnits === placedUnits && state.workingRevisionId === workingRevisionId && state.activeLayoutId === activeLayoutId;
      }
    });
  }

  return (
    <section className="flex min-h-0 flex-col border-b border-slate-200 bg-white p-3" aria-label={chinese ? "智能建议" : "Decision assistant"} data-testid="decision-assistant-panel" data-assistant-state={assistantState}>
      <div className="flex items-center gap-2">
        <Sparkles size={15} className="text-blue-600" />
        <div>
          <h2 className="text-sm font-extrabold text-slate-800">{chinese ? "智能建议" : "Decision assistant"}</h2>
          <p className="text-[10px] text-slate-500">{chinese ? "根据当前方案给出可解释的空间调整建议。" : "Get explainable spatial suggestions from the current layout."}</p>
        </div>
      </div>

      {insightStatus === "calculating" ? <div role="status" className="mt-2 flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1.5 text-[10px] text-blue-700"><LoaderCircle size={12} className="animate-spin" />{chinese ? "\u6b63\u5728\u5206\u6790\u5f53\u524d\u5e03\u5c40\u53cd\u9988" : "Analyzing layout feedback"}</div> : null}
      {insightStatus === "ready" && insights.length === 0 ? <div role="status" data-testid="decision-no-insights" className="mt-2 rounded-md bg-emerald-50 px-2 py-1.5 text-[10px] text-emerald-700">{chinese ? "\u5f53\u524d\u5e03\u5c40\u6682\u65e0\u9700\u8981\u4f18\u5148\u5173\u6ce8\u7684\u95ee\u9898" : "No priority issues found in the latest layout."}</div> : null}
      {insightStatus === "error" && insightError ? <div role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700">{insightError}</div> : null}
      {insights.length > 0 ? <div className="mt-2 space-y-1.5" data-testid="decision-insights">{insights.map((insight) => <article key={insight.insightId} className={`rounded-md border p-2 ${insight.severity === "warning" ? "border-rose-200 bg-rose-50" : insight.severity === "attention" ? "border-amber-200 bg-amber-50" : "border-blue-100 bg-blue-50"}`} data-insight-severity={insight.severity}><div className="flex items-center gap-1 text-[11px] font-bold text-slate-800"><Lightbulb size={12} />{insight.title}</div><p className="mt-1 text-[10px] leading-4 text-slate-700">{insight.description}</p>{insight.evidence.length > 0 ? <p className="mt-1 text-[9px] text-slate-500">{chinese ? "依据：" : "Evidence: "}{insight.evidence.map((item) => item.label).join("、")}</p> : null}{insight.suggestedIntent ? <button type="button" className="mt-1 text-[10px] font-bold text-blue-700 underline" onClick={() => setViewIntent(insight.suggestedIntent ?? "")}>{chinese ? "查看调整建议" : "View adjustment suggestions"}</button> : null}</article>)}</div> : null}

      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <label className="block text-[11px] font-bold text-slate-700" htmlFor="decision-requirement">{chinese ? "告诉助手你想改善什么" : "What would you like to improve?"}</label>
        <textarea id="decision-requirement" data-testid="decision-requirement" value={proposalInput} onChange={(event) => setProposalInput(event.target.value)} placeholder={chinese ? "例如：提高中央区域绿化" : "For example: improve greenery in the centre"} className="mt-1 min-h-16 w-full resize-y rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-400" />
        <div className="mt-2 flex gap-1.5">
          <button type="button" data-testid="decision-generate" onClick={generate} disabled={proposalStatus === "calculating"} className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-blue-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300"><Sparkles size={12} />{chinese ? "生成建议" : "Generate suggestions"}</button>
          {proposalStatus === "calculating" ? <button type="button" data-testid="decision-cancel" onClick={cancelProposal} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700"><XCircle size={12} />{chinese ? "取消" : "Cancel"}</button> : null}
        </div>
      </div>

      {proposalStatus === "calculating" ? <div role="status" data-testid="decision-generating" className="mt-2 flex items-center gap-1 rounded-md bg-cyan-50 px-2 py-1.5 text-[10px] text-cyan-700"><LoaderCircle size={12} className="animate-spin" />{chinese ? "\u6b63\u5728\u751f\u6210\u5efa\u8bae" : "Generating suggestions"}</div> : null}
      {proposalStatus === "ready" && proposal && proposal.operations.length === 0 && proposal.unresolvedConstraints.length > 0 ? <div role="status" data-testid="decision-clarification" className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800">{chinese ? "\u8bf7\u8865\u5145\u4e00\u70b9\u7a7a\u95f4\u8303\u56f4\u6216\u64cd\u4f5c\u4fe1\u606f" : "Please clarify the target area or intended action."}</div> : null}
      {proposal ? <article className="mt-2 rounded-lg border border-cyan-200 bg-cyan-50/50 p-2" data-testid="decision-proposal"><div className="flex items-center gap-1 text-[11px] font-bold text-cyan-900"><CheckCircle2 size={12} />{proposal.summary}</div><p className="mt-1 text-[10px] leading-4 text-slate-700">{proposal.rationale}</p>{proposal.operations.length > 0 ? <div className="mt-2 space-y-1">{proposal.operations.map((item) => <div key={item.operation.id} className="rounded bg-white px-2 py-1 text-[10px] text-slate-700"><span className="font-bold">{operationLabel(item.operation.kind, chinese)}</span>{item.operation.kind === "add" || item.operation.kind === "remove" ? ` · ${item.operation.placement.row + 1}-${item.operation.placement.col + 1}` : ""}<span className="block text-[9px] text-slate-500">{item.reason}</span></div>)}</div> : null}{proposal.unresolvedConstraints.length > 0 ? <div className="mt-2 flex items-start gap-1 rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-800"><XCircle size={12} />{proposal.unresolvedConstraints.join("；")}</div> : null}<button type="button" data-testid="decision-review-candidate" disabled={proposal.operations.length === 0} onClick={() => createDecisionCandidate(project, proposal)} className="mt-2 w-full rounded-md bg-cyan-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300">{chinese ? "查看候选预览" : "Review candidate preview"}</button></article> : null}

      {placedUnits.length === 0 && insights.length === 0 && !proposal ? <p className="mt-2 rounded-md bg-slate-50 p-2 text-[10px] text-slate-500">{chinese ? "完成一次布局操作后，这里会显示最新反馈。" : "Feedback appears here after a layout operation."}</p> : null}
    </section>
  );
}
