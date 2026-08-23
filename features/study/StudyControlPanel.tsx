"use client";

import { useEffect, useMemo, useState } from "react";
import { BookMarked, ChevronDown, ChevronUp, Download, FlaskConical, Flag, Save, ShieldCheck } from "lucide-react";
import type { InterventionType, StageEndReason, StudyReproducibilityMetadata, StudyStage } from "@/domain/study";
import type { Project } from "@/domain/types";
import { LocalStorageDesignRepository } from "@/repositories";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { currentStudyElapsed, useStudyStore } from "./study-store";
import { performStudyCompletion, performStudyStageTransition } from "./study-transition";

const stageLabels: Record<StudyStage, string> = {
  introduction: "介绍", manual: "人工探索", assistant: "AI辅助", review: "审查与修正", completed: "已完成"
};

export function StudyControlPanel({ project }: { project: Project }) {
  const [expanded, setExpanded] = useState(true);
  const [participantCode, setParticipantCode] = useState("PILOT1");
  const [baselineId, setBaselineId] = useState("");
  const [consent, setConsent] = useState(false);
  const [endReason, setEndReason] = useState<StageEndReason>("participant_declared_done");
  const [note, setNote] = useState("");
  const [interventionType, setInterventionType] = useState<InterventionType>("procedural");
  const [message, setMessage] = useState("");
  const [preflight, setPreflight] = useState<{ ready: boolean; reproducibility: StudyReproducibilityMetadata }>();
  const [, setClockTick] = useState(0);
  const baselines = useStudyStore((state) => state.baselines);
  const active = useStudyStore((state) => state.active);
  const pendingCount = useStudyStore((state) => state.pendingCount);
  const error = useStudyStore((state) => state.error);
  const transitioning = useStudyStore((state) => state.transitioning);
  const transitionStatus = useStudyStore((state) => state.transitionStatus);
  const completionSummary = useStudyStore((state) => state.completionSummary);
  const refreshBaselines = useStudyStore((state) => state.refreshBaselines);
  const startSession = useStudyStore((state) => state.startSession);
  const clearCompletedSession = useStudyStore((state) => state.clearCompletedSession);
  const bookmark = useStudyStore((state) => state.bookmark);
  const intervention = useStudyStore((state) => state.intervention);
  const classify = useStudyStore((state) => state.classify);
  const evaluation = useStudioStore((state) => state.evaluationResult);
  const evaluationStatus = useStudioStore((state) => state.evaluationStatus);
  const candidate = useStudioStore((state) => state.candidate);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const nextNumbers = useStudioStore((state) => state.nextInstanceNumberBySpaceUnitId);
  const assistantStatus = useDecisionAssistantStore((state) => state.interactionStatus);
  const selectedBaseline = baselines.find((baseline) => baseline.baselineId === baselineId) ?? baselines[0];
  const placedCategories = new Set(placedUnits.map((placed) => project.spaceUnits.find((unit) => unit.id === placed.spaceUnitId)?.category));
  const baselineReady = evaluationStatus === "complete" && evaluation?.completion.completedIndicators === 12
    && evaluation.completion.totalIndicators === 12 && placedCategories.has("building") && placedCategories.has("landscape") && !candidate
    && assistantStatus !== "interpreting" && assistantStatus !== "planning";
  const nextStage = useMemo(() => active?.session.stage === "introduction" ? "manual"
    : active?.session.stage === "manual" ? "assistant"
      : active?.session.stage === "assistant" ? "review" : undefined, [active?.session.stage]);
  const stageLimitMs = active?.session.stage === "manual" ? 15 * 60_000 : active?.session.stage === "assistant" ? 20 * 60_000 : active?.session.stage === "review" ? 5 * 60_000 : undefined;
  const stageElapsedMs = currentStudyElapsed()?.stageElapsedMs ?? active?.stageElapsedMs ?? 0;

  useEffect(() => {
    if (!active || active.session.stage === "completed") return;
    const timer = window.setInterval(() => setClockTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (!selectedBaseline) { setPreflight(undefined); return; }
    let cancelled = false;
    void fetch(`/api/study/preflight?baselineId=${encodeURIComponent(selectedBaseline.baselineId)}`)
      .then(async (response) => {
        const body = await response.json() as { ready?: boolean; reproducibility?: StudyReproducibilityMetadata };
        if (!cancelled && response.ok && body.reproducibility) setPreflight({ ready: Boolean(body.ready), reproducibility: body.reproducibility });
      })
      .catch(() => { if (!cancelled) setPreflight(undefined); });
    return () => { cancelled = true; };
  }, [selectedBaseline]);

  function formatTime(value: number) {
    const seconds = Math.floor(value / 1000);
    return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
  }

  async function lockBaseline() {
    setMessage("");
    if (!baselineReady || !evaluation) { setMessage("基线未通过预检：需要12项指标完成、同时包含建筑与景观单元，且无活动建议或Agent请求。"); return; }
    const state = useStudioStore.getState();
    const response = await fetch("/api/study/baselines", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        kind: "baseline",
        capturedAt: new Date().toISOString(), projectId: project.id,
        designId: state.activeLayoutId ?? `baseline-draft-${project.id}`,
        workingRevisionId: state.workingRevisionId,
        placedUnits: state.placedUnits,
        evaluationResult: state.evaluationResult,
        environmentLayers: state.environmentLayers,
        analysisState: { visibilityProbes: state.visibilityProbes, activeProbeId: state.activeProbeId, spatialAnalysisParameters: state.spatialAnalysisParameters },
        title: `CoSpace study baseline ${new Date().toLocaleDateString("zh-CN")}`,
        nextInstanceNumberBySpaceUnitId: nextNumbers
      })
    });
    const body = await response.json() as { baseline?: { baselineId: string }; error?: string };
    if (!response.ok || !body.baseline) { setMessage(body.error ?? "基线保存失败。"); return; }
    await refreshBaselines(); setBaselineId(body.baseline.baselineId); setMessage("研究基线已锁定。");
  }

  async function prepareParticipant() {
    if (!selectedBaseline || !consent) { setMessage("请选择基线并确认已取得外部知情同意。"); return; }
    const code = participantCode.trim().toUpperCase();
    if (!/^(P\d{1,3}|PILOT\d{1,3})$/.test(code)) { setMessage("参与者编号应为P1或PILOT1等匿名格式。"); return; }
    if (!code.startsWith("PILOT") && !preflight?.ready) { setMessage("正式场次预检未通过：请先提交受跟踪修改并确认Release配置。"); return; }
    const now = new Date().toISOString();
    const designId = `study-design-${code.toLowerCase()}-${Date.now()}`;
    const repository = new LocalStorageDesignRepository();
    const committed = repository.saveDesignWithWorkingRevision({
      designId, projectId: project.id, title: `Study ${code}`, nickname: code,
      placedUnits: selectedBaseline.placedUnits,
      nextInstanceNumberBySpaceUnitId: selectedBaseline.nextInstanceNumberBySpaceUnitId,
      evaluationResult: selectedBaseline.evaluationResult,
      environmentLayers: selectedBaseline.environmentLayers,
      analysisState: selectedBaseline.analysisState,
      createdAt: now, updatedAt: now, schemaVersion: "1.2.0",
      projectVersion: project.projectVersion, ruleSetVersion: project.scoringRuleSet.version,
      simulationVersion: project.simulationRuleSet.version
    }, {
      projectId: project.id, designId, placedUnits: selectedBaseline.placedUnits,
      analysisState: selectedBaseline.analysisState, createdAt: now
    });
    useDecisionAssistantStore.getState().clearConversation();
    await startSession({ participantCode: code, projectId: project.id, designId, baseline: selectedBaseline });
    setMessage("会话已创建，正在打开参与者独立方案……");
    window.location.assign(`/projects/${encodeURIComponent(project.id)}/studio?layoutId=${encodeURIComponent(designId)}&study=1&revision=${encodeURIComponent(committed.revision.id)}`);
  }

  async function advanceStage() {
    if (!active || !nextStage) return;
    const kind = active.session.stage === "manual" ? "manual-end" : active.session.stage === "assistant" ? "assistant-end" : undefined;
    setMessage("");
    try {
      await performStudyStageTransition({ toStage: nextStage, endReason, snapshotKind: kind });
    } catch (transitionError) {
      setMessage(transitionError instanceof Error ? `阶段切换失败：${transitionError.message}` : "阶段切换失败，请重试。");
    }
  }

  async function finish() {
    setMessage("");
    try {
      await performStudyCompletion(endReason);
      setMessage("核心JSONL、快照和CSV已保存；正式场次当前标记为pending_review。");
    } catch (completionError) {
      setMessage(completionError instanceof Error ? `结束失败：${completionError.message}` : "结束失败，请重试。");
    }
  }

  if (!expanded) return <button type="button" onClick={() => setExpanded(true)} className="fixed bottom-4 left-4 z-[80] rounded-full bg-slate-950 px-4 py-2 text-xs font-bold text-white shadow-xl"><FlaskConical className="mr-1 inline" size={14} />研究控制</button>;

  return <>{transitioning ? <div className="fixed inset-0 z-[70] cursor-wait bg-slate-950/5" aria-label="研究阶段正在切换，布局操作已锁定" /> : null}<aside className="fixed bottom-4 left-4 z-[80] w-[360px] max-h-[82vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-950/95 p-3 text-xs text-white shadow-2xl" data-testid="study-control-panel">
    <div className="flex items-center gap-2"><FlaskConical size={16} className="text-teal-300" /><strong className="flex-1">CoSpace Study Mode</strong><button type="button" onClick={() => setExpanded(false)}><ChevronDown size={16} /></button></div>
    {active ? <div className="mt-3 space-y-2">
      <div className="rounded bg-slate-800 p-2"><p className="font-bold">{active.session.participantCode} · {stageLabels[active.session.stage]}</p><p className="mt-1 text-[10px] text-slate-300">{active.session.sessionId}</p><p className="text-[10px] text-slate-300">阶段时间：{formatTime(stageElapsedMs)}{stageLimitMs ? ` / ${formatTime(stageLimitMs)}` : ""} · 待发送：{pendingCount}</p><p className={`text-[10px] ${stageLimitMs && stageElapsedMs >= stageLimitMs ? "font-bold text-amber-300" : "text-slate-300"}`}>{stageLimitMs && stageElapsedMs >= stageLimitMs ? "已达到建议时间上限，请按协议结束或记录原因。" : `分类：${active.session.classification}`}</p></div>
      {active.session.stage !== "completed" ? <>
        <label className="block">阶段结束原因<select value={endReason} onChange={(event) => setEndReason(event.target.value as StageEndReason)} className="mt-1 w-full rounded bg-slate-800 p-2"><option value="participant_declared_done">参与者主动结束</option><option value="time_limit">达到时间上限</option><option value="researcher_terminated">研究者终止</option><option value="technical_failure">技术故障</option></select></label>
        {nextStage ? <button type="button" disabled={transitioning} onClick={() => void advanceStage()} className="w-full rounded bg-teal-600 p-2 font-bold disabled:bg-slate-700">{transitioning ? "正在切换阶段…" : `进入${stageLabels[nextStage]}`}</button> : <button type="button" disabled={transitioning} onClick={() => void finish()} className="w-full rounded bg-teal-600 p-2 font-bold disabled:bg-slate-700"><Flag className="mr-1 inline" size={13} />{transitioning ? "正在核对并保存…" : "结束并保存正式数据"}</button>}
        {transitionStatus ? <p className="rounded bg-slate-800 p-2 text-[10px] text-slate-200">{transitionStatus}</p> : null}
        <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="关键时刻或介入备注" className="h-16 w-full rounded bg-slate-800 p-2" />
        <div className="flex gap-2"><button type="button" disabled={!note.trim()} onClick={() => { void bookmark(note.trim()); setNote(""); }} className="flex-1 rounded bg-sky-700 p-2 disabled:opacity-40"><BookMarked className="mr-1 inline" size={13} />Bookmark</button><select aria-label="介入类型" value={interventionType} onChange={(event) => setInterventionType(event.target.value as InterventionType)} className="min-w-0 flex-1 rounded bg-slate-800 p-2"><option value="procedural">流程复述</option><option value="usability_help">界面帮助</option><option value="technical">技术处理</option><option value="accidental">意外中断</option><option value="participant_question">参与者提问</option></select></div>
        <button type="button" disabled={!note.trim()} onClick={() => { void intervention(interventionType, note.trim()); setNote(""); }} className="w-full rounded border border-amber-400 p-2 text-amber-200 disabled:opacity-40">记录研究者介入</button>
      </> : <div className="space-y-2"><p>{active.session.participantCode.startsWith("PILOT") ? "任务已结束。PILOT场次自动保持pilot分类，无需人工设置。" : "任务已结束。核对录屏和协议后设置分类："}</p>{completionSummary ? <div className="rounded bg-slate-800 p-2"><p>Quality：<strong>{completionSummary.quality?.status ?? "unknown"}</strong></p><p>Study Integrity：<strong>{completionSummary.studyIntegrity?.status ?? "unknown"}</strong></p><p className="mt-1 text-[10px] text-slate-300">服务器目录：{active.session.participantCode}_{active.session.startedAt.slice(0, 10)}_{active.session.sessionId}</p></div> : null}{active.session.participantCode.startsWith("PILOT") ? <p className="rounded bg-teal-950 p-2 text-teal-200">调试场次不会进入正式P1–P3汇总。</p> : <div className="grid grid-cols-2 gap-2">{(["valid", "protocol_deviation", "invalid", "withdrawn"] as const).map((value) => <button key={value} type="button" disabled={value === "valid" && (completionSummary?.quality?.status !== "pass" || completionSummary?.studyIntegrity?.status !== "pass")} onClick={() => void classify(value, note.trim() || undefined)} className="rounded bg-slate-800 p-2 disabled:opacity-40">{value}</button>)}</div>}<a href={`/api/study/sessions/${encodeURIComponent(active.session.sessionId)}/export`} className="block w-full rounded border border-sky-400 p-2 text-center font-bold text-sky-200"><Download className="mr-1 inline" size={13} />下载完整研究数据包（ZIP）</a><a href={`/api/study/sessions/${encodeURIComponent(active.session.sessionId)}/export?format=json`} className="block w-full rounded border border-slate-500 p-2 text-center font-bold text-slate-200">下载单JSON备份</a><button type="button" onClick={clearCompletedSession} className="w-full rounded bg-teal-700 p-2 font-bold">返回并准备下一位被试</button></div>}
    </div> : <div className="mt-3 space-y-2">
      <button type="button" disabled={!baselineReady} onClick={() => void lockBaseline()} className="w-full rounded bg-sky-700 p-2 font-bold disabled:bg-slate-700"><Save className="mr-1 inline" size={13} />锁定当前布局为基线</button>
      <p className={baselineReady ? "text-teal-300" : "text-amber-300"}>{baselineReady ? "基线预检通过：12/12指标完成。" : `基线预检未通过：${evaluation?.completion.completedIndicators ?? 0}/12指标。`}</p>
      <label className="block">研究基线<select value={selectedBaseline?.baselineId ?? ""} onChange={(event) => setBaselineId(event.target.value)} className="mt-1 w-full rounded bg-slate-800 p-2"><option value="">请选择</option>{baselines.map((item) => <option key={item.baselineId} value={item.baselineId}>{item.title} · {item.baselineHash.slice(0, 8)}</option>)}</select></label>
      {preflight ? <div className={`rounded p-2 text-[10px] ${preflight.ready ? "bg-emerald-950 text-emerald-200" : "bg-amber-950 text-amber-200"}`}><p className="font-bold">正式场次预检：{preflight.ready ? "PASS" : "BLOCKED"}</p><p>Commit {preflight.reproducibility.gitCommit.slice(0, 8) || "unavailable"} · dirty {String(preflight.reproducibility.trackedWorkingTreeDirty)}</p><p>Release {preflight.reproducibility.studyReleaseId}</p><p>Agent {preflight.reproducibility.configuredModelName} · Catalog {preflight.reproducibility.metricExplanationCatalogVersion} / {preflight.reproducibility.metricExplanationCatalogHash.slice(0, 8)}</p></div> : null}
      <label className="block">匿名编号<input value={participantCode} onChange={(event) => setParticipantCode(event.target.value)} className="mt-1 w-full rounded bg-slate-800 p-2" /></label>
      <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>已在系统外取得录屏、录音和日志知情同意</span></label>
      <button type="button" disabled={!selectedBaseline || !consent || (!participantCode.trim().toUpperCase().startsWith("PILOT") && !preflight?.ready)} onClick={() => void prepareParticipant()} className="w-full rounded bg-teal-600 p-2 font-bold disabled:bg-slate-700"><ShieldCheck className="mr-1 inline" size={13} />一键准备新被试</button>
    </div>}
    {message ? <p className="mt-2 rounded bg-slate-800 p-2 text-slate-200">{message}</p> : null}
    {error ? <p className="mt-2 rounded bg-rose-950 p-2 text-rose-200">日志状态：{error}</p> : null}
    <button type="button" onClick={() => setExpanded(false)} className="mt-2 flex w-full items-center justify-center text-slate-400"><ChevronUp size={14} /></button>
  </aside></>;
}
