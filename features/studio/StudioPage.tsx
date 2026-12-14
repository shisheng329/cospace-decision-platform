"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ParticipantRole, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { DESIGN_ACTOR_STORAGE_KEY, DESIGN_STORAGE_KEY, LocalStorageAnalysisRepository, LocalStorageDesignRepository } from "@/repositories";
import { useProjectWithUserSpaceUnits } from "@/features/space-units/useProjectWithUserSpaceUnits";
import { isActiveCandidate } from "@/engines/candidate-layout-engine";
import { prepareCandidateSave } from "@/engines/decision-engine/candidate-validation";
import { useStudioStore } from "./studio-store";
import { StudioLayout } from "./StudioLayout";
import { claimCandidatePlanningStudioSession, releaseCandidatePlanningStudioSession } from "./candidate-planning-gate";
import { StudyRuntime } from "@/features/study/StudyRuntime";

const saveMessages = {
  changed: { zh: "布局或建议已变化。请核对当前内容后重新保存。", en: "The layout or recommendation changed. Check it before saving again." },
  reviewing: { zh: "请先完成当前建议的处理或等待计算结束，再保存。", en: "Finish the pending review or wait for analysis to complete before saving." },
  missing: { zh: "\u672a\u627e\u5230\u6307\u5b9a\u65b9\u6848\uff0c\u5df2\u6253\u5f00\u7a7a\u767d Studio\u3002", en: "The requested layout was not found. An empty Studio was opened." },
  incompatible: { zh: "\u65b9\u6848\u4e2d\u90e8\u5206\u65e7\u5355\u5143\u5df2\u5931\u6548\uff0c\u4ec5\u52a0\u8f7d\u4e86\u517c\u5bb9\u5355\u5143\u3002", en: "Some saved units are unavailable; compatible units were loaded." },
  nickname: { zh: "\u4fdd\u5b58\u65b9\u6848\u524d\u5fc5\u987b\u586b\u5199\u6635\u79f0\u3002", en: "Enter a nickname before saving." },
  evaluating: { zh: "\u65b9\u6848\u6b63\u5728\u8bc4\u4f30\uff0c\u8bf7\u7a0d\u540e\u518d\u4fdd\u5b58\u3002", en: "The layout is being evaluated. Please wait before saving." },
  failed: { zh: "\u65b9\u6848\u4fdd\u5b58\u5931\u8d25\uff0c\u5f53\u524d\u5e03\u5c40\u672a\u6539\u53d8\u3002", en: "The layout could not be saved; the current layout was not changed." }
};

const roleOptions: Array<{ value: ParticipantRole; label: { zh: string; en: string } }> = [
  { value: "student", label: { zh: "学生", en: "Student" } },
  { value: "designer", label: { zh: "设计师", en: "Designer" } },
  { value: "manager", label: { zh: "管理者", en: "Manager" } },
  { value: "public", label: { zh: "公众参与者", en: "Public participant" } },
  { value: "other", label: { zh: "其他", en: "Other" } }
];

export function StudioPage({ project, initialLayoutId }: { project: Project; initialLayoutId?: string }) {
  const { locale, t, ui } = useLocale();
  const { project: activeProject, registryStatus, registryError, reloadUserSpaceUnits } = useProjectWithUserSpaceUnits(project);
  const setInitialLayout = useStudioStore((state) => state.setInitialLayout);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const nextInstanceNumberBySpaceUnitId = useStudioStore((state) => state.nextInstanceNumberBySpaceUnitId);
  const setVersionContext = useStudioStore((state) => state.setVersionContext);
  const evaluationResult = useStudioStore((state) => state.evaluationResult);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const evaluationStatus = useStudioStore((state) => state.evaluationStatus);
  const visibilityProbes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const spatialAnalysisParameters = useStudioStore((state) => state.spatialAnalysisParameters);
  const saveDialog = useRef<HTMLDialogElement>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nickname, setNickname] = useState("");
  const [role, setRole] = useState<"" | ParticipantRole>("");
  const [title, setTitle] = useState("\u672a\u547d\u540d\u65b9\u6848");
  const [saveMessage, setSaveMessage] = useState<keyof typeof saveMessages | "">("");
  const [toast, setToast] = useState<{ kind: "success" | "info" | "warning" | "error"; message: string }>();
  const [designMissing, setDesignMissing] = useState(false);
  useEffect(() => {
    if (!saveOpen || !saveDialog.current) return;
    const dialog = saveDialog.current;
    dialog.showModal();
    return () => dialog.close();
  }, [saveOpen]);
  const studioSessionScopeKey = `${activeProject.id}:${activeLayoutId ?? initialLayoutId ?? "draft"}`;

  useEffect(() => {
    const ownerToken = claimCandidatePlanningStudioSession(studioSessionScopeKey);
    return () => releaseCandidatePlanningStudioSession(ownerToken);
  }, [studioSessionScopeKey]);

  useEffect(() => {
    if (!toast || toast.kind === "error") return;
    const timer = window.setTimeout(() => setToast(undefined), toast.kind === "warning" ? 6000 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    setDesignMissing(false);
    if (!initialLayoutId) {
      const repository = new LocalStorageDesignRepository();
      const revision = repository.getLatestWorkingRevision(activeProject.id);
      const activeDesignId = revision?.designId;
      const design = activeDesignId ? repository.getDesign(activeDesignId) : undefined;
      const candidate = repository.getActiveCandidate(activeProject.id, activeDesignId);
      const draftAllocator = activeDesignId ? undefined : repository.getDraftInstanceAllocator(activeProject.id, activeProject.id)?.nextInstanceNumberBySpaceUnitId;
      const initialCounter = design?.nextInstanceNumberBySpaceUnitId ?? revision?.instanceNumberSnapshot ?? draftAllocator;
      setInitialLayout(activeProject, revision?.placedUnits ?? [], activeDesignId, revision?.id, candidate, initialCounter, revision?.analysisState ?? design?.analysisState);
      setNickname(design?.nickname ?? "");
      setRole(design?.role ?? "");
      if (design) setTitle(design.title);
      else setTitle("\u672a\u547d\u540d\u65b9\u6848");
      setSaveMessage("");
      return;
    }

    const repository = new LocalStorageDesignRepository();
    const design = repository.getDesign(initialLayoutId);
    if (!design || design.projectId !== activeProject.id) {
      setInitialLayout(activeProject, []);
      setSaveMessage("missing");
      return;
    }

    const validUnitIds = new Set(activeProject.spaceUnits.map((unit) => unit.id));
    const revision = repository.getLatestWorkingRevision(activeProject.id, design.designId);
    const sourceUnits = revision?.placedUnits ?? design.placedUnits;
    const compatibleUnits = sourceUnits.filter((placed) => validUnitIds.has(placed.spaceUnitId));
    const candidate = repository.getActiveCandidate(activeProject.id, design.designId);
    setInitialLayout(activeProject, compatibleUnits, design.designId, revision?.id, candidate, design.nextInstanceNumberBySpaceUnitId, revision?.analysisState ?? design.analysisState);
    setTitle(design.title);
    setNickname(design.nickname);
    setRole(design.role ?? "");
    if (compatibleUnits.length !== sourceUnits.length) {
      setSaveMessage("incompatible");
    } else {
      setSaveMessage("");
    }
  }, [activeProject, initialLayoutId, setInitialLayout]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DESIGN_STORAGE_KEY && event.key !== DESIGN_ACTOR_STORAGE_KEY && event.key !== null) return;
      const repository = new LocalStorageDesignRepository();
      repository.invalidateCache();
      const designId = initialLayoutId ?? activeLayoutId;
      const design = designId ? repository.getDesign(designId) : undefined;
      if (initialLayoutId && (!design || design.projectId !== activeProject.id)) {
        setDesignMissing(true);
        return;
      }
      setDesignMissing(false);
      const revision = repository.getLatestWorkingRevision(activeProject.id, designId);
      const candidate = repository.getActiveCandidate(activeProject.id, designId);
      const draftAllocator = designId ? undefined : repository.getDraftInstanceAllocator(activeProject.id, activeProject.id)?.nextInstanceNumberBySpaceUnitId;
      const initialCounter = design?.nextInstanceNumberBySpaceUnitId ?? revision?.instanceNumberSnapshot ?? draftAllocator;
      setInitialLayout(
        activeProject,
        revision?.placedUnits ?? design?.placedUnits ?? [],
        designId,
        revision?.id,
        candidate,
        initialCounter,
        revision?.analysisState ?? design?.analysisState
      );
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [activeLayoutId, activeProject, initialLayoutId, setInitialLayout]);

  function restoreDefaultLayout() {
    setSaveMessage("");
    setToast({ kind: "info", message: locale === "zh" ? "\u5de5\u4f5c\u533a\u5e03\u5c40\u5df2\u6062\u590d\u3002" : "Workspace layout restored." });
  }

  async function saveDesign() {
    if (saving) return;
    if (!nickname.trim()) {
      setSaveOpen(true);
      setSaveMessage("nickname");
      return;
    }
    if (evaluationStatus === "calculating") {
      setSaveMessage("evaluating");
      setToast({ kind: "warning", message: locale === "zh" ? "\u65b9\u6848\u6b63\u5728\u8bc4\u4f30\uff0c\u8bf7\u7a0d\u540e\u518d\u4fdd\u5b58\u3002" : "The layout is still being evaluated." });
      return;
    }

    const now = new Date().toISOString();
    const repository = new LocalStorageDesignRepository();
    const designId = activeLayoutId ?? `design-${activeProject.id}-${Date.now()}`;
    const studio = useStudioStore.getState();
    const { candidate, workingRevisionId } = studio;
    if (studio.candidatePlanningGate || studio.candidateRefreshStatus === "refreshing") {
      setSaveMessage("reviewing");
      return;
    }
    const analysisState = { visibilityProbes, activeProbeId, spatialAnalysisParameters };
    setSaving(true);
    try {
      const review = isActiveCandidate(candidate) && workingRevisionId
        ? await prepareCandidateSave({
          project: activeProject, candidate, placedUnits, workingRevisionId, designId: activeLayoutId, analysisState
        }, designId, `revision-${designId}-${crypto.randomUUID()}`)
        : undefined;
      const current = useStudioStore.getState();
      if (!saveDialog.current?.open || current.activeLayoutId !== activeLayoutId
        || current.workingRevisionId !== workingRevisionId || current.candidate !== candidate
        || current.placedUnits !== placedUnits || current.candidatePlanningGate) {
        setSaveMessage("changed");
        return;
      }
      const committed = repository.saveDesignWithWorkingRevision({
        designId,
        projectId: activeProject.id,
        title: title.trim() || "\u672a\u547d\u540d\u65b9\u6848",
        nickname: nickname.trim(),
        role: role || undefined,
        nextInstanceNumberBySpaceUnitId,
        placedUnits,
        evaluationResult,
        environmentLayers,
        analysisState,
        createdAt: now,
        updatedAt: now,
        schemaVersion: "0.2.0",
        projectVersion: activeProject.projectVersion,
        ruleSetVersion: activeProject.scoringRuleSet.version,
        simulationVersion: activeProject.simulationRuleSet.version
      }, {
        projectId: activeProject.id,
        designId,
        id: review?.revisionId,
        placedUnits,
        analysisState,
        createdAt: now
      }, "save", review);
      setVersionContext(designId, committed.revision.id, committed.revision.placedUnits, committed.revision.instanceNumberSnapshot, committed.candidate);
      setSaveMessage("");
      setToast({ kind: "success", message: locale === "zh" ? "\u65b9\u6848\u5df2\u4fdd\u5b58\u5230\u5f53\u524d\u6d4f\u89c8\u5668\u3002" : "Layout saved in this browser." });
      setSaveOpen(false);
    } catch (error) {
      if (process.env.NODE_ENV !== "production") console.error("[studio-save] failed", error);
      setSaveMessage("failed");
      setToast({ kind: "error", message: locale === "zh" ? "\u65b9\u6848\u4fdd\u5b58\u5931\u8d25\uff0c\u8bf7\u5173\u95ed\u63d0\u793a\u540e\u91cd\u8bd5\u3002" : "Save failed. Close this message and try again." });
    } finally {
      setSaving(false);
    }
  }
  if (registryStatus === "loading") {
    return <div role="status" data-testid="project-registry-loading" className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-4"><div className="rounded-xl bg-white px-6 py-5 text-sm font-semibold text-slate-600 shadow-panel">{locale === "zh" ? "正在加载项目数据…" : "Loading the site…"}</div></div>;
  }

  if (registryStatus === "error") {
    return <div role="alert" data-testid="project-registry-error" className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-4"><div className="max-w-md rounded-xl bg-white p-6 text-center shadow-panel"><h1 className="text-xl font-bold text-slate-900">项目数据暂时无法加载</h1><p className="mt-2 text-sm text-slate-600">项目 {project.id} 的数据需要重新加载，请重试。</p><button type="button" className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white" onClick={reloadUserSpaceUnits}>重新加载</button>{registryError ? <span className="sr-only">{registryError.code}</span> : null}</div></div>;
  }

  if (designMissing) {
    return <div role="alert" data-testid="studio-design-not-found" className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-4"><div className="rounded-xl bg-white p-6 text-center shadow-panel"><h1 className="text-xl font-bold">{locale === "zh" ? "方案不存在" : "Layout not found"}</h1><p className="mt-2 text-sm text-slate-600">{locale === "zh" ? "该方案已被删除或无法访问。" : "This layout has been deleted or is unavailable."}</p></div></div>;
  }

  return (
    <>
      <StudioLayout project={activeProject} onSave={() => setSaveOpen(true)} onRestoreDefault={restoreDefaultLayout} />
      <StudyRuntime project={activeProject} />
      {saveOpen ? (
        <dialog ref={saveDialog} aria-labelledby="save-title" onCancel={() => setSaveOpen(false)}
          onKeyDown={(event) => event.stopPropagation()}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg bg-white p-5 text-slate-900 shadow-panel backdrop:bg-slate-950/30">
          <form onSubmit={(event) => { event.preventDefault(); void saveDesign(); }}>
            <h2 id="save-title" className="text-lg font-semibold">{ui("saveLayout")}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {activeLayoutId ? (locale === "zh" ? "这次保存会新增一个版本，旧版本仍可恢复。" : "This creates a new version. Earlier versions can be restored.") : null}
              {locale === "zh" ? "方案保存在此浏览器的方案库中。复制页面链接不会带上方案数据。" : " The gallery is local to this browser. Page links do not include your design data."}
            </p>
            {saveMessage ? <p role="alert" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{saveMessages[saveMessage][locale]}</p> : null}
            <label className="mt-4 block text-sm font-semibold">
              {locale === "zh" ? "方案标题" : "Layout title"}
              <input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              {locale === "zh" ? "昵称（必填）" : "Nickname (required)"}
              <input value={nickname} aria-required="true" onChange={(event) => { setNickname(event.target.value); setSaveMessage(""); }} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder={locale === "zh" ? "请输入昵称" : "Enter nickname"} />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              {locale === "zh" ? "身份（推荐填写）" : "Role (recommended)"}
              <select value={role} onChange={(event) => setRole(event.target.value as "" | ParticipantRole)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2">
                <option value="">{locale === "zh" ? "暂不填写" : "Skip for now"}</option>
                {roleOptions.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
              </select>
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setSaveOpen(false)}>{locale === "zh" ? "取消" : "Cancel"}</button>
              <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" type="submit" disabled={saving}>{saving ? (locale === "zh" ? "保存中…" : "Saving…") : ui("save")}</button>
            </div>
          </form>
        </dialog>
      ) : null}
      {toast ? <div role={toast.kind === "error" ? "alert" : "status"} aria-live={toast.kind === "error" ? "assertive" : "polite"} className={`fixed bottom-4 right-4 z-[60] flex max-w-sm items-start gap-3 rounded-lg px-4 py-3 text-sm font-semibold text-white shadow-panel ${toast.kind === "error" ? "bg-rose-700" : toast.kind === "warning" ? "bg-amber-700" : toast.kind === "success" ? "bg-emerald-700" : "bg-slate-800"}`}><span className="flex-1">{toast.message}</span>{toast.kind === "success" && <Link className="shrink-0 underline underline-offset-4" href={`/projects/${activeProject.id}/gallery`}>{locale === "zh" ? "查看方案库" : "See gallery"}</Link>}<button type="button" aria-label={locale === "zh" ? "关闭提示" : "Close notification"} onClick={() => setToast(undefined)} className="rounded px-1 text-white/80 hover:bg-white/20">×</button></div> : null}
    </>
  );
}
