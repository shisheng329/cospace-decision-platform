"use client";

import { useEffect, useState } from "react";
import type { ParticipantRole, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { LocalStorageDesignRepository } from "@/repositories";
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

export function StudioPage({ project }: { project: Project }) {
  const { locale, t, ui } = useLocale();
  const { project: activeProject } = useProjectWithUserSpaceUnits(project);
  const setInitialLayout = useStudioStore((state) => state.setInitialLayout);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const evaluationResult = useStudioStore((state) => state.evaluationResult);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const evaluationStatus = useStudioStore((state) => state.evaluationStatus);
  const [saveOpen, setSaveOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const [role, setRole] = useState<"" | ParticipantRole>("");
  const [title, setTitle] = useState("Untitled CoSpace layout");
  const [saveMessage, setSaveMessage] = useState("");

  useEffect(() => {
    const compatibleDesign = new LocalStorageDesignRepository()
      .listDesigns(activeProject.id)
      .find((design) => design.projectVersion === activeProject.projectVersion);
    setInitialLayout(activeProject, compatibleDesign?.placedUnits);
  }, [activeProject, setInitialLayout]);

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
    new LocalStorageDesignRepository().saveDesign({
      designId: `design-${activeProject.id}-${Date.now()}`,
      projectId: activeProject.id,
      title: title.trim() || "Untitled CoSpace layout",
      nickname: nickname.trim(),
      role: role || undefined,
      placedUnits,
      evaluationResult,
      environmentLayers,
      createdAt: now,
      updatedAt: now,
      schemaVersion: "0.2.0",
      projectVersion: activeProject.projectVersion,
      ruleSetVersion: activeProject.scoringRuleSet.version,
      simulationVersion: activeProject.simulationRuleSet.version
    });
    setSaveMessage(locale === "zh" ? "方案已保存到当前浏览器。" : "Layout saved in this browser.");
    setSaveOpen(false);
  }

  return (
    <>
      <StudioLayout project={activeProject} onSave={() => setSaveOpen(true)} />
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
      {saveMessage && !saveOpen ? <div className="fixed bottom-4 right-4 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-panel">{saveMessage}</div> : null}
    </>
  );
}