"use client";

import { useCallback, useEffect, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Design } from "@/domain/design";
import type { DesignLayout, Project } from "@/domain/types";
import { canDeleteDesign } from "@/domain/design-permissions";
import { DESIGN_STORAGE_KEY, LocalStorageDesignActorRepository, LocalStorageDesignRepository } from "@/repositories";

type GalleryDesign = { record: Design; layout: DesignLayout };
const defaultTitle = "\u672a\u547d\u540d\u65b9\u6848";
function displayTitle(design: Design) {
  const title = design.title.trim() || defaultTitle;
  return title === defaultTitle ? `${title} \u00b7 ${design.id.slice(-6)}` : title;
}

export function GalleryLifecyclePage({ project }: { project: Project }) {
  const { locale, ui } = useLocale();
  const [designs, setDesigns] = useState<GalleryDesign[]>([]);
  const [menuId, setMenuId] = useState<string>();
  const [deleting, setDeleting] = useState<GalleryDesign>();
  const [message, setMessage] = useState<string>();
  const actor = new LocalStorageDesignActorRepository().getCurrentActor();
  const reload = useCallback(() => {
    const repository = new LocalStorageDesignRepository();
    const layouts = new Map(repository.listDesigns(project.id).map((layout) => [layout.designId, layout]));
    setDesigns(repository.listDesignRecords(project.id).map((record) => ({ record, layout: layouts.get(record.id) })).filter((item): item is GalleryDesign => Boolean(item.layout)));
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
  return <>
    <ProjectNav project={project} />
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SectionTitle eyebrow={locale === "zh" ? "\u65b9\u6848\u5e93" : "Gallery"} title={ui("gallery")} description={locale === "zh" ? "\u67e5\u770b\u548c\u7ba1\u7406\u5f53\u524d\u9879\u76ee\u4e2d\u7684\u65b9\u6848\u3002" : "Review saved layouts and their scoring summary."} />
      {message ? <div role="status" className="mb-4 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white">{message}</div> : null}
      {designs.length === 0 ? <Card className="p-8 text-center"><h2 className="text-lg font-bold">{locale === "zh" ? "\u6682\u65e0\u65b9\u6848" : "No layouts yet"}</h2><p className="mt-2 text-sm text-slate-500">{locale === "zh" ? "\u4ece\u5de5\u4f5c\u53f0\u4fdd\u5b58\u65b9\u6848\u540e\uff0c\u4f1a\u663e\u793a\u5728\u8fd9\u91cc\u3002" : "Layouts saved from the workspace will appear here."}</p><Button href={`/projects/${project.id}/studio`} className="mt-4">{locale === "zh" ? "\u524d\u5f80\u5de5\u4f5c\u53f0" : "Open workspace"}</Button></Card> : <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {designs.map(({ record, layout }) => { const score = layout.evaluationResult?.overallScore; const deletable = canDeleteDesign(record, actor); return <Card key={record.id} className="relative p-5">
          {deletable ? <div className="absolute right-3 top-3"><button type="button" aria-label={locale === "zh" ? `\u65b9\u6848\u66f4\u591a\u64cd\u4f5c\uff1a${displayTitle(record)}` : `More actions: ${displayTitle(record)}`} aria-expanded={menuId === record.id} onClick={() => setMenuId(menuId === record.id ? undefined : record.id)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 focus:ring-2 focus:ring-blue-500"><MoreHorizontal size={18} /></button>{menuId === record.id ? <div role="menu" className="absolute right-0 z-20 mt-1 w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"><button role="menuitem" type="button" onClick={() => setDeleting({ record, layout })} className="w-full rounded-md px-3 py-2 text-left text-sm font-semibold text-rose-700 hover:bg-rose-50">{locale === "zh" ? "\u5220\u9664\u65b9\u6848" : "Delete layout"}</button></div> : null}</div> : null}
          <div className="pr-10 text-xs font-bold text-blue-600">{layout.nickname || (locale === "zh" ? "\u4e2a\u4eba\u65b9\u6848" : "Personal layout")}</div><h2 className="mt-2 text-lg font-bold">{displayTitle(record)}</h2><p className="mt-2 text-sm text-slate-500">{layout.placedUnits.length} {locale === "zh" ? "\u4e2a\u5df2\u653e\u7f6e\u5355\u5143" : "placed units"} / {locale === "zh" ? "\u8bc4\u5206" : "score"} {score == null ? "--" : Number(score.toFixed(1))}</p><div className="mt-4 flex flex-wrap gap-2"><Button href={`/design/${record.id}`} variant="secondary">{ui("viewDetails")}</Button><Button href={`/projects/${project.id}/studio?layoutId=${encodeURIComponent(record.id)}`}>{locale === "zh" ? "\u5728\u5de5\u4f5c\u53f0\u6253\u5f00" : "Open workspace"}</Button></div>
        </Card>; })}
      </div>}
    </div>
    {deleting ? <div role="dialog" aria-modal="true" aria-labelledby="delete-design-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"><h2 id="delete-design-title" className="text-lg font-bold">{locale === "zh" ? "\u5220\u9664\u65b9\u6848" : "Delete layout"}</h2><p className="mt-3 text-sm text-slate-700">{locale === "zh" ? `\u5373\u5c06\u5220\u9664\u300c${displayTitle(deleting.record)}\u300d\u53ca\u5176\u5168\u90e8\u5386\u53f2\u7248\u672c\u3002` : `Delete “${displayTitle(deleting.record)}” and all of its versions.`}</p><p className="mt-2 text-sm text-slate-500">{locale === "zh" ? "\u6b64\u64cd\u4f5c\u4e0d\u53ef\u901a\u8fc7 Undo/Redo \u6062\u590d\uff0c\u4e0d\u5f71\u54cd\u5176\u4ed6\u65b9\u6848\u3002" : "Undo/Redo cannot restore it. Other layouts are not affected."}</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setDeleting(undefined)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">{locale === "zh" ? "\u53d6\u6d88" : "Cancel"}</button><button type="button" onClick={confirmDelete} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700">{locale === "zh" ? "\u5220\u9664\u65b9\u6848" : "Delete layout"}</button></div></div></div> : null}
  </>;
}