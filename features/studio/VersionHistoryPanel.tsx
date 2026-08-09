"use client";

import { History } from "lucide-react";
import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { LocalStorageDesignRepository } from "@/repositories";
import { useStudioStore } from "./studio-store";

export function VersionHistoryPanel({ project }: { project: Project }) {
  const { locale } = useLocale();
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const restoreDesignVersion = useStudioStore((state) => state.restoreDesignVersion);
  const repository = new LocalStorageDesignRepository();
  const versions = activeLayoutId ? repository.listVersions(activeLayoutId) : [];
  const design = activeLayoutId ? repository.getDesignRecord(activeLayoutId) : undefined;
  return <section className="bg-slate-50/70 p-3" aria-label={locale === "zh" ? "版本记录" : "Version history"} data-testid="version-history-panel">
    <div className="flex items-center gap-1 text-xs font-extrabold text-slate-700"><History size={13} />{locale === "zh" ? "版本记录" : "Version history"}</div>
    {workingRevisionId ? <p className="mt-1 text-[10px] text-slate-500">{locale === "zh" ? "当前工作版本已保存" : "Current working revision is saved"}</p> : null}
    {versions.length === 0 ? <p className="mt-2 text-[11px] text-slate-400">{locale === "zh" ? "保存方案后会显示正式版本。" : "Save the design to create formal versions."}</p> : <div className="mt-2 space-y-1.5">
      {versions.map((version) => <div key={version.id} className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5 text-[11px] ring-1 ring-slate-200">
        <span>v{version.versionNumber}{version.restoredFromVersionId ? (locale === "zh" ? " · 恢复版本" : " · restored") : ""}</span>
        <button type="button" disabled={design?.currentVersionId === version.id} onClick={() => { if (window.confirm(locale === "zh" ? "恢复后将创建新的正式版本，是否继续？" : "Restoring creates a new formal version. Continue?")) restoreDesignVersion(project, version); }} className="font-bold text-blue-600 disabled:text-slate-300">{design?.currentVersionId === version.id ? (locale === "zh" ? "当前" : "Current") : (locale === "zh" ? "恢复" : "Restore")}</button>
      </div>)}
    </div>}
  </section>;
}
