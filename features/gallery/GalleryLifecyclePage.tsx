"use client";

import { useCallback, useEffect, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import { useProjectWithUserSpaceUnits } from "@/features/space-units/useProjectWithUserSpaceUnits";
import { LayoutPreview } from "./LayoutPreview";
import { DesignComparison } from "./DesignComparison";
import type { Design, DesignVersion } from "@/domain/design";
import type { DesignLayout, Project } from "@/domain/types";
import { canDeleteDesign } from "@/domain/design-permissions";
import { DESIGN_STORAGE_KEY, LocalStorageDesignActorRepository, LocalStorageDesignRepository } from "@/repositories";

type GalleryDesign = { record: Design; layout: DesignLayout; versions: DesignVersion[] };
const defaultTitle = "\u672a\u547d\u540d\u65b9\u6848";
function displayTitle(design: Design) {
  const title = design.title.trim() || defaultTitle;
  return title === defaultTitle ? `${title} \u00b7 ${design.id.slice(-6)}` : title;
}

export function GalleryLifecyclePage({ project }: { project: Project }) {
  const { locale, ui } = useLocale();
  const [designs, setDesigns] = useState<GalleryDesign[]>([]);
  const zh = locale === "zh";
  const { project: activeProject } = useProjectWithUserSpaceUnits(project);
  const [showComparison, setShowComparison] = useState(false);
  const [sort, setSort] = useState("recent");
  const [menuId, setMenuId] = useState<string>();
  const [deleting, setDeleting] = useState<GalleryDesign>();
  const [message, setMessage] = useState<string>();
  const actor = new LocalStorageDesignActorRepository().getCurrentActor();
  const reload = useCallback(() => {
    const repository = new LocalStorageDesignRepository();
    setDesigns(repository.listDesignSnapshots(project.id));
  }, [project.id]);
  useEffect(() => {
    reload();
    const onStorage = (event: StorageEvent) => { if (event.key === DESIGN_STORAGE_KEY) reload(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [reload]);
  function confirmDelete() {
    if (!deleting) return;
    try {
      const result = new LocalStorageDesignRepository().deleteDesign(deleting.record.id, actor);
      if (!result.ok) { setMessage(locale === "zh" ? "\u4f60\u6ca1\u6709\u5220\u9664\u8be5\u65b9\u6848\u7684\u6743\u9650\u3002" : "You cannot delete this layout."); return; }
      setDeleting(undefined); setMenuId(undefined); setMessage(locale === "zh" ? "\u65b9\u6848\u5df2\u5220\u9664\u3002" : "Layout deleted."); reload();
    } catch { setMessage(locale === "zh" ? "\u5220\u9664\u5931\u8d25\uff0c\u65b9\u6848\u672a\u53d8\u66f4\u3002" : "Delete failed. The layout was not changed."); }
  }
  const options = designs.flatMap(({ record, versions }) =>
    versions.map((version) => ({ title: displayTitle(record), version }))
  ).sort((a, b) => b.version.createdAt.localeCompare(a.version.createdAt));
  const sorted = [...designs].sort((a, b) => sort === "score"
    ? (b.layout.evaluationResult?.overallScore ?? -1) - (a.layout.evaluationResult?.overallScore ?? -1)
    : b.record.updatedAt.localeCompare(a.record.updatedAt));
  return <>
    <ProjectNav project={project} />
    <div className="page-wrap py-9">
      <SectionTitle eyebrow={zh ? "本地保存" : "Saved locally"} title={ui("gallery")} description={zh ? "这里展示已保存的版本。回到工作台后，可继续编辑最近的工作进度。" : "These are saved versions. The workspace opens your latest edits."} />
      {designs.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          {options.length > 1 ? (
            <button type="button" aria-expanded={showComparison} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" onClick={() => setShowComparison(!showComparison)}>
              {showComparison ? (zh ? "收起对比" : "Close comparison") : (zh ? "对比方案与版本" : "Compare designs and versions")}
            </button>
          ) : <p className="text-sm text-slate-600">{zh ? "再次保存后，就可以在这里对比两个版本。" : "Save another version to compare the two here."}</p>}
          <select aria-label={zh ? "方案排序" : "Sort designs"} value={sort} onChange={(event) => setSort(event.target.value)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="recent">{zh ? "最近更新" : "Recently updated"}</option>
            <option value="score">{zh ? "评分从高到低" : "Highest score"}</option>
          </select>
        </div>
      )}
      {showComparison && options.length > 1 && <DesignComparison project={activeProject} options={options} />}
      {message ? <div role="status" className="mb-4 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white">{message}</div> : null}
      {designs.length === 0 ? <Card className="px-6 py-16 text-center"><h2 className="text-lg font-semibold">{locale === "zh" ? "\u6682\u65e0\u65b9\u6848" : "No layouts yet"}</h2><p className="mt-2 text-sm text-slate-500">{locale === "zh" ? "\u4ece\u5de5\u4f5c\u53f0\u4fdd\u5b58\u65b9\u6848\u540e\uff0c\u4f1a\u663e\u793a\u5728\u8fd9\u91cc\u3002" : "Layouts saved from the workspace will appear here."}</p><Button href={`/projects/${project.id}/studio`} className="mt-4">{locale === "zh" ? "\u524d\u5f80\u5de5\u4f5c\u53f0" : "Open workspace"}</Button></Card> : <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {sorted.map(({ record, layout, versions }) => {
          const score = layout.evaluationResult?.overallScore;
          const current = versions.find((item) => item.id === record.currentVersionId);
          const deletable = canDeleteDesign(record, actor);
          return <Card key={record.id} className="relative flex flex-col p-4">
          {deletable ? <div className="absolute right-3 top-3"><button type="button" aria-label={locale === "zh" ? `\u65b9\u6848\u66f4\u591a\u64cd\u4f5c\uff1a${displayTitle(record)}` : `More actions: ${displayTitle(record)}`} aria-expanded={menuId === record.id} onClick={() => setMenuId(menuId === record.id ? undefined : record.id)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 focus:ring-2 focus:ring-blue-500"><MoreHorizontal size={18} /></button>{menuId === record.id ? <div role="menu" className="absolute right-0 z-20 mt-1 w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"><button role="menuitem" type="button" onClick={() => setDeleting({ record, layout, versions })} className="w-full rounded-md px-3 py-2 text-left text-sm font-semibold text-rose-700 hover:bg-rose-50">{locale === "zh" ? "\u5220\u9664\u65b9\u6848" : "Delete layout"}</button></div> : null}</div> : null}
          <h2 className="break-words pr-10 text-lg font-semibold">{displayTitle(record)}</h2>
          <p className="mb-4 mt-1 break-words text-xs text-slate-500">
            {layout.nickname} · {new Date(layout.updatedAt).toLocaleString()} {current && <span>· v{current.versionNumber}</span>}
          </p>
          <div className="mt-auto"><LayoutPreview layout={layout} project={activeProject} /></div>
          <div className="my-4 flex items-baseline justify-between text-sm text-slate-600">
            <span>{layout.placedUnits.length} {zh ? "个已放置单元" : "placed units"}</span>
            <span>{zh ? "综合评分" : "Score"} <strong className="ml-1 text-lg font-semibold text-blue-700">{score == null ? "—" : score.toFixed(1)}</strong></span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button href={`/design/${record.id}`} variant="secondary">{ui("viewDetails")}</Button>
            <Button href={`/projects/${project.id}/studio?layoutId=${encodeURIComponent(record.id)}`}>{zh ? "在工作台打开" : "Open workspace"}</Button>
          </div>
        </Card>; })}
      </div>}
    </div>
    {deleting ? <div role="dialog" aria-modal="true" aria-labelledby="delete-design-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"><h2 id="delete-design-title" className="text-lg font-bold">{locale === "zh" ? "\u5220\u9664\u65b9\u6848" : "Delete layout"}</h2><p className="mt-3 text-sm text-slate-700">{locale === "zh" ? `\u5373\u5c06\u5220\u9664\u300c${displayTitle(deleting.record)}\u300d\u53ca\u5176\u5168\u90e8\u5386\u53f2\u7248\u672c\u3002` : `Delete “${displayTitle(deleting.record)}” and all of its versions.`}</p><p className="mt-2 text-sm text-slate-500">{locale === "zh" ? "\u6b64\u64cd\u4f5c\u4e0d\u53ef\u901a\u8fc7 Undo/Redo \u6062\u590d\uff0c\u4e0d\u5f71\u54cd\u5176\u4ed6\u65b9\u6848\u3002" : "Undo/Redo cannot restore it. Other layouts are not affected."}</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setDeleting(undefined)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">{locale === "zh" ? "\u53d6\u6d88" : "Cancel"}</button><button type="button" onClick={confirmDelete} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700">{locale === "zh" ? "\u5220\u9664\u65b9\u6848" : "Delete layout"}</button></div></div></div> : null}
  </>;
}
