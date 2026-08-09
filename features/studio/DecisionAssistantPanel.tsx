"use client";

import { useEffect, useMemo, useState } from "react";
import { Info, Lightbulb, LoaderCircle, Send, Sparkles, XCircle } from "lucide-react";
import type { AssistantDecisionResponse, DecisionEvidenceCatalogItem } from "@/domain/decision-assistant";
import type { DecisionProposal } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { isActiveCandidate } from "@/engines/candidate-layout-engine";
import { buildLocalAssistantExamples } from "@/engines/decision-engine/semantic-context";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { CandidateReview } from "./CandidateReview";
import { useDecisionAssistantStore } from "./decision-assistant-store";
import { useStudioStore } from "./studio-store";

function formatEvidence(item: DecisionEvidenceCatalogItem, chinese: boolean) {
  if (item.value === null || item.value === undefined || item.value === "") return item.status ?? (chinese ? "暂无数据" : "No data");
  const value = typeof item.value === "number" ? Number(item.value.toFixed(1)) : item.value;
  return `${value}${item.unit ? ` ${item.unit}` : ""}`;
}

function AssistantResponseCard({ response, evidence, onPlan, planning, chinese }: {
  response: AssistantDecisionResponse;
  evidence: DecisionEvidenceCatalogItem[];
  onPlan: () => void;
  planning: boolean;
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
  const canPlan = response.type === "intent" && !response.executableRequested && assumptions.every((assumption) => !assumption.requiresConfirmation);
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
    {canPlan ? <button type="button" data-testid="assistant-plan-intent" disabled={planning} onClick={onPlan} className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md bg-blue-600 px-2 py-1.5 font-bold text-white disabled:bg-slate-300"><Sparkles size={12} />{planning ? (chinese ? "正在计算…" : "Planning…") : (chinese ? "生成调整方案" : "Generate adjustment")}</button> : null}
  </article>;
}

export function DecisionAssistantPanel({ project }: { project: Project }) {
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
  const interpreterMode = useDecisionAssistantStore((state) => state.interpreterMode);
  const interactionStatus = useDecisionAssistantStore((state) => state.interactionStatus);
  const assistantResponse = useDecisionAssistantStore((state) => state.assistantResponse);
  const assistantEvidenceCatalog = useDecisionAssistantStore((state) => state.assistantEvidenceCatalog);
  const conversation = useDecisionAssistantStore((state) => state.conversation);
  const modelUnavailable = useDecisionAssistantStore((state) => state.modelUnavailable);
  const setProposalInput = useDecisionAssistantStore((state) => state.setProposalInput);
  const setInterpreterMode = useDecisionAssistantStore((state) => state.setInterpreterMode);
  const restoreProposal = useDecisionAssistantStore((state) => state.restoreProposal);
  const requestAssistant = useDecisionAssistantStore((state) => state.requestAssistant);
  const planRetainedIntent = useDecisionAssistantStore((state) => state.planRetainedIntent);
  const cancelProposal = useDecisionAssistantStore((state) => state.cancelProposal);
  const clearConversation = useDecisionAssistantStore((state) => state.clearConversation);
  const [showReplacementChoice, setShowReplacementChoice] = useState(false);
  const [showDataNotice, setShowDataNotice] = useState(false);
  const [candidateError, setCandidateError] = useState<string>();
  const [dismissedCompletionId, setDismissedCompletionId] = useState<string>();
  const candidateId = candidate?.id;
  const activeCandidate = isActiveCandidate(candidate);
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
    if (!proposal && activeCandidate && snapshot) restoreProposal({ ...snapshot, proposalId: `candidate-${candidate.id}`, projectId: project.id, designId: candidate.designId, baseRevisionId: candidate.baseRevisionId, baseLayoutFingerprint: candidate.baseLayoutFingerprint ?? snapshot.requestBaseline.layoutFingerprint, baseContextFingerprint: candidate.baseContextFingerprint ?? snapshot.requestBaseline.contextFingerprint });
  }, [activeCandidate, candidate, project.id, proposal, restoreProposal]);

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
      locale,
      isCurrent: () => {
        const state = useStudioStore.getState();
        return state.placedUnits === capturedPlacedUnits && state.workingRevisionId === capturedRevisionId && state.activeLayoutId === capturedDesignId;
      }
    };
  }

  function createCandidateFromProposal(nextProposal?: DecisionProposal) {
    if (!nextProposal || nextProposal.operations.length === 0) return;
    const status = createDecisionCandidate(project, nextProposal);
    if (status !== "valid") setCandidateError(chinese ? "未能形成可执行调整，当前方案没有改变。" : "No executable adjustment could be formed. The layout is unchanged.");
  }

  async function runGeneration() {
    setCandidateError(undefined);
    setDismissedCompletionId(candidate?.id);
    const input = requestInput();
    if (!input) {
      setCandidateError(chinese ? "当前方案未能保存，暂时无法使用助手。" : "The current layout could not be saved, so the assistant is unavailable.");
      return;
    }
    const result = await requestAssistant(input);
    createCandidateFromProposal(result?.proposal);
  }

  async function continuePlanning() {
    setCandidateError(undefined);
    const input = requestInput();
    if (!input) {
      setCandidateError(chinese ? "当前方案未能保存，暂时无法生成调整方案。" : "The current layout could not be saved, so an adjustment cannot be generated.");
      return;
    }
    const nextProposal = await planRetainedIntent(input);
    createCandidateFromProposal(nextProposal);
  }

  function generate() {
    if (activeCandidate) { setShowReplacementChoice(true); return; }
    void runGeneration();
  }

  function useBasicParser() {
    setInterpreterMode("basic");
    void runGeneration();
  }

  const busy = proposalStatus === "calculating" || interactionStatus === "interpreting" || interactionStatus === "planning";
  const assistantState = activeCandidate
    ? "candidate-review"
    : busy
      ? interactionStatus
      : proposalStatus === "error" || insightStatus === "error"
        ? "error"
        : assistantResponse?.type
          ?? (proposal?.operations.length === 0
            ? proposal.issues.length > 0 ? "clarification" : "analysis"
            : insights.length > 0 ? "insights" : insightStatus === "ready" ? "no-issues" : "idle");

  return <section className="flex h-full min-h-0 flex-col bg-white p-3" aria-label={chinese ? "智能建议" : "Decision assistant"} data-testid="decision-assistant-panel" data-assistant-state={assistantState}>
    <div className="flex shrink-0 items-center gap-1.5">
      <Sparkles size={14} className="text-blue-600" />
      <h2 className="text-sm font-extrabold text-slate-800">{chinese ? "智能建议" : "Decision assistant"}</h2>
      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">{interpreterMode === "natural" ? (chinese ? "自然语言" : "Natural language") : (chinese ? "基础解析" : "Basic parser")}</span>
      <button type="button" aria-label={chinese ? "查看AI数据说明" : "View AI data notice"} aria-expanded={showDataNotice} onClick={() => setShowDataNotice((value) => !value)} className="ml-auto rounded p-1 text-slate-500 hover:bg-slate-100"><Info size={13} /></button>
    </div>
    {showDataNotice ? <p className="mt-1.5 shrink-0 rounded-md bg-slate-50 p-2 text-[10px] leading-4 text-slate-600" data-testid="assistant-data-notice">{chinese ? "自然语言需求会发送至AI服务进行语义理解；空间计算和最终布局修改仍由CoSpace完成。仅发送理解需求所需的方案摘要。" : "Natural-language requests are sent to an AI service for semantic interpretation. Spatial computation and final layout changes remain in CoSpace, and only the summary needed for interpretation is sent."}</p> : null}

    {!activeCandidate ? <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
      {insightStatus === "calculating" ? <div role="status" className="mt-2 flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1.5 text-[10px] text-blue-700"><LoaderCircle size={12} className="animate-spin" />{chinese ? "正在分析布局" : "Analyzing layout"}</div> : null}
      {insightStatus === "ready" && insights.length === 0 ? <div role="status" data-testid="decision-no-insights" className="mt-2 rounded-md bg-emerald-50 px-2 py-1.5 text-[10px] text-emerald-700">{chinese ? "当前布局暂无优先问题" : "No priority issues found"}</div> : null}
      {insightError ? <div role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700">{insightError}</div> : null}
      {insights.length > 0 ? <div className="mt-2 space-y-1.5" data-testid="decision-insights">{insights.map((insight) => <article key={insight.insightId} className="rounded-md border border-blue-100 bg-blue-50 p-2" data-insight-severity={insight.severity}><div className="flex items-center gap-1 text-[11px] font-bold text-slate-800"><Lightbulb size={12} />{insight.title}</div><p className="mt-0.5 text-[10px] leading-4 text-slate-700">{insight.description}</p>{insight.suggestedIntent ? <button type="button" className="mt-1 text-[10px] font-bold text-blue-700 underline" onClick={() => { setProposalInput(insight.suggestedIntent ?? ""); document.getElementById("decision-requirement")?.focus(); }}>{insight.suggestedIntentMode === "analysis" ? (chinese ? "查看当前分析" : "View analysis") : (chinese ? "查看调整建议" : "View suggestion")}</button> : null}</article>)}</div> : null}

      {assistantResponse ? <AssistantResponseCard response={assistantResponse} evidence={assistantEvidenceCatalog} onPlan={() => void continuePlanning()} planning={interactionStatus === "planning"} chinese={chinese} /> : null}
      {!assistantResponse && proposal ? <CandidateReview project={project} proposal={proposal} onDismissCompletion={() => setDismissedCompletionId(candidateId)} /> : null}
      {proposalError || candidateError ? <div role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1.5 text-[10px] text-rose-700">{candidateError ?? proposalError}</div> : null}
      {modelUnavailable && interpreterMode === "natural" ? <button type="button" data-testid="assistant-use-basic" onClick={useBasicParser} className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700">{chinese ? "使用基础解析" : "Use basic parser"}</button> : null}

      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div className="flex items-center justify-between gap-2"><label className="block text-[11px] font-bold text-slate-700" htmlFor="decision-requirement">{chinese ? "描述你的问题或目标" : "Describe your question or goal"}</label>{conversation.length > 0 ? <button type="button" onClick={clearConversation} className="text-[9px] font-bold text-slate-500 underline">{chinese ? "清空对话" : "Clear"}</button> : null}</div>
        <textarea id="decision-requirement" data-testid="decision-requirement" maxLength={2000} value={proposalInput} onChange={(event) => setProposalInput(event.target.value)} placeholder={chinese ? "描述你的想法、问题或希望调整的空间，例如“中央区域有点拥挤，帮我优化一下”" : "Describe an idea, question, or desired spatial change, such as “The central area feels crowded—help me improve it.”"} className="mt-1 min-h-16 w-full resize-y select-text rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-400" />
        <div className="mt-1.5 flex flex-wrap gap-1" data-testid="assistant-local-examples">{examples.map((example) => <button key={example} type="button" onClick={() => { setProposalInput(example); document.getElementById("decision-requirement")?.focus(); }} className="rounded-full border border-slate-200 bg-white px-2 py-1 text-left text-[9px] text-slate-600 hover:border-blue-300 hover:text-blue-700">{example}</button>)}</div>
        <div className="mt-1.5 flex gap-1.5"><button type="button" data-testid="decision-generate" onClick={generate} disabled={busy} className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-blue-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300">{busy ? <LoaderCircle size={12} className="animate-spin" /> : <Send size={12} />}{busy ? (chinese ? interactionStatus === "planning" ? "正在计算…" : "正在理解…" : interactionStatus === "planning" ? "Planning…" : "Interpreting…") : (chinese ? "发送给助手" : "Send")}</button>{busy ? <button type="button" data-testid="decision-cancel" onClick={cancelProposal} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700"><XCircle size={12} />{chinese ? "取消" : "Cancel"}</button> : null}</div>
      </div>
    </div> : null}

    {showReplacementChoice && activeCandidate ? <div className="mt-2 shrink-0 rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900" data-testid="candidate-replacement-choice"><p className="font-bold">{chinese ? "当前仍有建议未处理" : "A suggestion is still active"}</p><div className="mt-2 flex gap-1.5"><button type="button" onClick={() => { resumeCandidateReview(); setShowReplacementChoice(false); }} className="flex-1 rounded bg-white px-2 py-1.5 font-bold ring-1 ring-amber-200">{chinese ? "继续处理" : "Continue"}</button><button type="button" onClick={() => { rejectCandidate(); setShowReplacementChoice(false); void runGeneration(); }} className="flex-1 rounded bg-amber-600 px-2 py-1.5 font-bold text-white">{chinese ? "放弃并重新生成" : "Abandon and regenerate"}</button></div></div> : null}
    {activeCandidate || (candidateId && !activeCandidate && candidateId !== dismissedCompletionId) ? <CandidateReview project={project} proposal={proposal} onDismissCompletion={() => setDismissedCompletionId(candidateId)} /> : null}
  </section>;
}
