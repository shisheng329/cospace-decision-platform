"use client";

import { useEffect, useState } from "react";
import type { ParticipantRole, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { DESIGN_STORAGE_KEY, LocalStorageAnalysisRepository, LocalStorageDesignRepository } from "@/repositories";
import { useProjectWithUserSpaceUnits } from "@/features/space-units/useProjectWithUserSpaceUnits";
import { useStudioStore } from "./studio-store";
import { StudioLayout } from "./StudioLayout";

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
  const [saveOpen, setSaveOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const [role, setRole] = useState<"" | ParticipantRole>("");
  const [title, setTitle] = useState("\u672a\u547d\u540d\u65b9\u6848");
  const [saveMessage, setSaveMessage] = useState("");
  const [designMissing, setDesignMissing] = useState(false);

  useEffect(() => {
    setDesignMissing(false);
    if (!initialLayoutId) {
      const repository = new LocalStorageDesignRepository();
      const revision = repository.getLatestWorkingRevision(activeProject.id);
      const activeDesignId = revision?.designId;
      const design = activeDesignId ? repository.getDesign(activeDesignId) : undefined;
      const candidate = repository.getActiveCandidate(activeProject.id, activeDesignId);
      setInitialLayout(activeProject, revision?.placedUnits ?? [], activeDesignId, revision?.id, candidate, design?.nextInstanceNumberBySpaceUnitId, revision?.analysisState ?? design?.analysisState);
      if (design) setTitle(design.title);
      else setTitle("\u672a\u547d\u540d\u65b9\u6848");
      setSaveMessage("");
      return;
    }

    const repository = new LocalStorageDesignRepository();
    const design = repository.getDesign(initialLayoutId);
    if (!design || design.projectId !== activeProject.id) {
      setInitialLayout(activeProject, []);
      setSaveMessage(locale === "zh" ? "\u672a\u627e\u5230\u6307\u5b9a\u65b9\u6848\uff0c\u5df2\u6253\u5f00\u7a7a\u767d Studio\u3002" : "The requested layout was not found. An empty Studio was opened.");
      return;
    }

    const validUnitIds = new Set(activeProject.spaceUnits.map((unit) => unit.id));
    const revision = repository.getLatestWorkingRevision(activeProject.id, design.designId);
    const sourceUnits = revision?.placedUnits ?? design.placedUnits;
    const compatibleUnits = sourceUnits.filter((placed) => validUnitIds.has(placed.spaceUnitId));
    const candidate = repository.getActiveCandidate(activeProject.id, design.designId);
    setInitialLayout(activeProject, compatibleUnits, design.designId, revision?.id, candidate, design.nextInstanceNumberBySpaceUnitId, revision?.analysisState ?? design.analysisState);
    setTitle(design.title);
    if (compatibleUnits.length !== design.placedUnits.length) {
      setSaveMessage(locale === "zh" ? "\u65b9\u6848\u4e2d\u90e8\u5206\u65e7\u5355\u5143\u5df2\u5931\u6548\uff0c\u4ec5\u52a0\u8f7d\u4e86\u517c\u5bb9\u5355\u5143\u3002" : "Some saved units are unavailable; compatible units were loaded.");
    } else {
      setSaveMessage("");
    }
  }, [activeProject, initialLayoutId, locale, setInitialLayout]);

  useEffect(() => {
    if (!initialLayoutId) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DESIGN_STORAGE_KEY) return;
      const design = new LocalStorageDesignRepository().getDesign(initialLayoutId);
      if (!design || design.projectId !== activeProject.id) setDesignMissing(true);
    };
    window.addEventListener("storage", onStorage);

  return () => window.removeEventListener("storage", onStorage);
  }, [activeProject.id, initialLayoutId]);

  function restoreDefaultLayout() {
    setSaveMessage(locale === "zh" ? "\u5de5\u4f5c\u533a\u5e03\u5c40\u5df2\u6062\u590d\u3002" : "Workspace layout restored.");
  }

  function saveDesign() {
    if (!nickname.trim()) {
      setSaveOpen(true);
      setSaveMessage(locale === "zh" ? "保存方案前必须填写昵称。" : "Enter a nickname before saving.");
      return;
    }
    if (evaluationStatus === "calculating") {
      setSaveMessage(locale === "zh" ? "方案正在评估，请稍候再保存。" : "The layout is being evaluated. Please wait before saving.");
      return;
    }

    const now = new Date().toISOString();
    const repository = new LocalStorageDesignRepository();
    const designId = activeLayoutId ?? `design-${activeProject.id}-${Date.now()}`;
    const version = repository.saveDesign({
      designId,
      projectId: activeProject.id,
      title: title.trim() || "\u672a\u547d\u540d\u65b9\u6848",
      nickname: nickname.trim(),
      role: role || undefined,
      nextInstanceNumberBySpaceUnitId,
      placedUnits,
      evaluationResult,
      environmentLayers,
      analysisState: { visibilityProbes, activeProbeId, spatialAnalysisParameters },
      createdAt: now,
      updatedAt: now,
      schemaVersion: "0.2.0",
      projectVersion: activeProject.projectVersion,
      ruleSetVersion: activeProject.scoringRuleSet.version,
      simulationVersion: activeProject.simulationRuleSet.version
    });
    const revision = repository.saveWorkingRevision({
      projectId: activeProject.id,
      designId,
      baseVersionId: version.id,
      placedUnits,
      analysisState: { visibilityProbes, activeProbeId, spatialAnalysisParameters }
    });
    setVersionContext(designId, revision.id);

    setSaveMessage(locale === "zh" ? "方案已保存到当前浏览器。" : "Layout saved in this browser.");
    setSaveOpen(false);
  }

  if (registryStatus === "loading") {
    return <div role="status" data-testid="project-registry-loading" className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-4"><div className="rounded-xl bg-white px-6 py-5 text-sm font-semibold text-slate-600 shadow-panel">正在加载项目数据?</div></div>;
  }

  if (registryStatus === "error") {
    return <div role="alert" data-testid="project-registry-error" className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-4"><div className="max-w-md rounded-xl bg-white p-6 text-center shadow-panel"><h1 className="text-xl font-bold text-slate-900">项目数据暂时无法加载</h1><p className="mt-2 text-sm text-slate-600">项目 {project.id} 的数据需要重新加载，请重试。</p><button type="button" className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white" onClick={reloadUserSpaceUnits}>重新加载</button>{registryError ? <span className="sr-only">{registryError.code}</span> : null}</div></div>;
  }

  if (designMissing) {
    return <><StudioLayout project={activeProject} onSave={() => undefined} onRestoreDefault={() => undefined} /><div role="alert" data-testid="studio-design-not-found" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-50/95 p-4"><div className="rounded-xl bg-white p-6 text-center shadow-panel"><h1 className="text-xl font-bold">{locale === "zh" ? "方案不存在" : "Layout not found"}</h1><p className="mt-2 text-sm text-slate-600">{locale === "zh" ? "该方案已被删除或无法访问。" : "This layout has been deleted or is unavailable."}</p></div></div></>;
  }

  if (designMissing) {
    return <div role="alert" data-testid="studio-design-not-found" className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-4"><div className="rounded-xl bg-white p-6 text-center shadow-panel"><h1 className="text-xl font-bold">{locale === "zh" ? "方案不存在" : "Layout not found"}</h1><p className="mt-2 text-sm text-slate-600">{locale === "zh" ? "该方案已被删除或无法访问。" : "This layout has been deleted or is unavailable."}</p></div></div>;
  }

  return (
    <>
      <StudioLayout project={activeProject} onSave={() => setSaveOpen(true)} onRestoreDefault={restoreDefaultLayout} />
      {saveOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-panel">
            <h2 className="text-lg font-bold">{ui("saveLayout")}</h2>
            {saveMessage ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{saveMessage}</p> : null}
            <label className="mt-4 block text-sm font-semibold">
              {locale === "zh" ? "方案标题" : "Layout title"}
              <input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              {locale === "zh" ? "昵称（必填）" : "Nickname (required)"}
              <input value={nickname} onChange={(event) => setNickname(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder={locale === "zh" ? "请输入昵称" : "Enter nickname"} />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              {locale === "zh" ? "身份（推荐填写）" : "Role (recommended)"}
              <select value={role} onChange={(event) => setRole(event.target.value as "" | ParticipantRole)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2">
                <option value="">{locale === "zh" ? "暂不填写" : "Skip for now"}</option>
                {roleOptions.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
              </select>
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setSaveOpen(false)}>{locale === "zh" ? "取消" : "Cancel"}</button>
              <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" onClick={saveDesign}>{ui("save")}</button>
            </div>
          </div>
        </div>
      ) : null}
      {saveMessage && !saveOpen ? <div className="pointer-events-none fixed bottom-4 right-4 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-panel">{saveMessage}</div> : null}
    </>
  );
}