"use client";

import { useEffect, useState } from "react";
import type { Project } from "@/domain/types";
import { LocalStorageDesignRepository } from "@/repositories";
import { useStudioStore } from "./studio-store";
import { StudioLayout } from "./StudioLayout";

export function StudioPage({ project }: { project: Project }) {
  const setInitialLayout = useStudioStore((state) => state.setInitialLayout);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const scoreResult = useStudioStore((state) => state.scoreResult);
  const simulationResult = useStudioStore((state) => state.simulationResult);
  const [saveOpen, setSaveOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const [role, setRole] = useState("");
  const [title, setTitle] = useState("Untitled CoSpace layout");
  const [saveMessage, setSaveMessage] = useState("");

  useEffect(() => {
    setInitialLayout(project);
  }, [project, setInitialLayout]);

  function saveDesign() {
    if (!nickname.trim()) {
      setSaveOpen(true);
      setSaveMessage("保存方案前必须填写昵称。");
      return;
    }

    const now = new Date().toISOString();
    new LocalStorageDesignRepository().saveDesign({
      designId: `design-${project.id}-${Date.now()}`,
      projectId: project.id,
      title: title.trim() || "Untitled CoSpace layout",
      nickname: nickname.trim(),
      role: role ? (role as never) : undefined,
      placedUnits,
      scoreResult,
      simulationResult,
      createdAt: now,
      updatedAt: now,
      schemaVersion: "0.1.0",
      projectVersion: project.projectVersion,
      ruleSetVersion: project.scoringRuleSet.version,
      simulationVersion: project.simulationRuleSet.version
    });
    setSaveMessage("方案已保存到 localStorage。");
    setSaveOpen(false);
  }

  return (
    <>
      <StudioLayout project={project} onSave={() => setSaveOpen(true)} />
      {saveOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-panel">
            <h2 className="text-lg font-bold">保存方案</h2>
            {saveMessage ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{saveMessage}</p> : null}
            <label className="mt-4 block text-sm font-semibold">方案标题<input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
            <label className="mt-4 block text-sm font-semibold">昵称（必填）<input value={nickname} onChange={(event) => setNickname(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder="请输入昵称" /></label>
            <label className="mt-4 block text-sm font-semibold">身份（推荐）<select value={role} onChange={(event) => setRole(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2"><option value="">暂不填写</option><option value="student">学生</option><option value="designer">设计师</option><option value="manager">管理者</option><option value="public">公众参与者</option><option value="other">其他</option></select></label>
            <div className="mt-5 flex justify-end gap-2">
              <button className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setSaveOpen(false)}>取消</button>
              <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" onClick={saveDesign}>保存</button>
            </div>
          </div>
        </div>
      ) : null}
      {saveMessage && !saveOpen ? <div className="fixed bottom-4 right-4 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-panel">{saveMessage}</div> : null}
    </>
  );
}
