"use client";

import { CopyPlus, Lock, Minus, MoreHorizontal, Plus, RotateCw, Trash2, Unlock, X } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import type { LayoutOperationStatus } from "@/domain/layout";
import type { Project } from "@/domain/types";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";
import { getUnitByPlacement, useStudioStore } from "../studio-store";

const action = "inline-flex min-h-7 shrink-0 items-center justify-center gap-1 rounded px-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40";

export function CanvasActions({ project, reportEdit }: { project: Project; reportEdit: (status: LayoutOperationStatus) => void }) {
  const { locale, t } = useLocale();
  const zh = locale === "zh";
  const placed = useStudioStore((s) => s.placedUnits.find((item) => item.id === s.selectedPlacedId));
  const chosen = useStudioStore((s) => s.selectedSpaceUnitId);
  const count = useStudioStore((s) => s.placedUnits.length);
  const mode = useStudioStore((s) => s.canvasInteractionMode);
  const view = useStudioStore((s) => s.viewMode);
  const scale = useStudioStore((s) => s.viewportScale);
  const menuOpen = useStudioStore((s) => s.contextMenu.visible);
  const setMenu = useStudioStore((s) => s.setContextMenu);
  const changeScale = useStudioStore((s) => s.setViewportScale);
  const resetScale = useStudioStore((s) => s.resetViewportScale);
  const select = useStudioStore((s) => s.selectPlacedUnit);
  const setView = useStudioStore((s) => s.setViewMode);
  const rotate = useStudioStore((s) => s.rotateSelectedSpaceUnit);
  const duplicate = useStudioStore((s) => s.duplicateSelectedSpaceUnit);
  const lock = useStudioStore((s) => s.toggleSelectedLock);
  const remove = useStudioStore((s) => s.deleteSelectedSpaceUnit);
  const selected = placed && getUnitByPlacement(project, placed);
  const pending = project.spaceUnits.find((unit) => unit.id === chosen);
  const flat = view === "2d" || view === "split";
  const canEdit = mode === "select" && placed && selected && !menuOpen;
  const code = placed && getPlacementDisplayCode(project, placed);
  const lockLabel = placed?.locked ? (zh ? "解锁" : "Unlock") : (zh ? "锁定" : "Lock");

  return (
    <div className="flex min-h-9 shrink-0 items-center gap-2 overflow-x-auto border-b border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 [scrollbar-width:thin]">
      {mode === "candidate_review" ? (
        <strong className="text-blue-800">{zh ? "正在预览建议，采用后才会修改方案。" : "Preview only. Adopt the suggestion to change your layout."}</strong>
      ) : !flat ? (
        <>
          <span>{zh ? "当前为立体预览。布置空间请回到平面图。" : "Switch to the plan to edit the layout."}</span>
          <button type="button" onClick={() => setView("2d")} className="shrink-0 rounded bg-blue-50 px-2 py-1.5 font-medium text-blue-700">{zh ? "返回 2D 编辑" : "Edit in 2D"}</button>
        </>
      ) : canEdit && selected && placed ? (
        <div role="group" aria-label={zh ? "编辑选中单元" : "Edit selected unit"} className="flex min-w-max items-center gap-0.5">
          <strong className="mr-2 max-w-32 truncate pl-1 text-blue-800" title={t(selected.name)}>{code ?? t(selected.name)}</strong>
          <button type="button" disabled={placed.locked || !selected.rotatable} onClick={() => reportEdit(rotate(project))} className={action} title={zh ? "旋转选中的单元 (R)" : "Rotate selection (R)"}><RotateCw size={14} />{zh ? "旋转" : "Rotate"}</button>
          <button type="button" onClick={() => reportEdit(duplicate(project))} className={action}><CopyPlus size={14} />{zh ? "复制一份" : "Duplicate"}</button>
          <button type="button" onClick={() => reportEdit(lock(project))} className={action}>{placed.locked ? <Unlock size={14} /> : <Lock size={14} />}{lockLabel}</button>
          <button type="button" disabled={placed.locked} onClick={() => reportEdit(remove(project))} className={action}><Trash2 size={14} className="text-rose-600" />{zh ? "删除" : "Delete"}</button>
          <button type="button" aria-label={zh ? "更多单元操作" : "More unit actions"} className={action} onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ visible: true, placedId: placed.id, x: box.left, y: box.bottom });
          }}><MoreHorizontal size={16} /></button>
          <button type="button" aria-label={zh ? "取消选择" : "Clear selection"} className={action} onClick={() => select(undefined)}><X size={14} /></button>
        </div>
      ) : mode === "place_unit" && pending ? (
        <>
          <span className="min-w-0 truncate pl-1 font-medium text-blue-800" role="status">
            {placed ? (zh ? "已放好，可继续添加" : "Placed. Add another") : (zh ? "点击空地放置" : "Place on open ground")}<span className="hidden sm:inline"> · {t(pending.name)}</span>
          </span>
          <button type="button" onClick={() => select(placed?.id)} className="shrink-0 rounded bg-blue-50 px-2 py-1.5 font-medium text-blue-800 hover:bg-blue-100">
            {zh ? "结束放置" : "Finish placing"}
          </button>
        </>
      ) : (
        <span className="pl-1 font-medium text-slate-700">
          {mode.startsWith("visibility") ? (zh ? "按图层面板的提示设置视点" : "Set the viewpoint in Layers")
            : count ? (zh ? "选中单元可编辑，按住拖动可移动" : "Select a unit to edit, or drag to move")
              : (zh ? "先从单元库选一栋建筑或一处景观" : "Start by picking a unit from the library")}
        </span>
      )}
      {flat && !canEdit ? (
        <div className="ml-auto flex shrink-0 items-center">
          <button type="button" aria-label={zh ? "缩小地图" : "Zoom out"} className={action} onClick={() => changeScale(scale - 0.1)}><Minus size={14} /></button>
          <button type="button" title={zh ? "恢复 100%" : "Reset to 100%"} className={action} onClick={resetScale}>{Math.round(scale * 100)}%</button>
          <button type="button" aria-label={zh ? "放大地图" : "Zoom in"} className={action} onClick={() => changeScale(scale + 0.1)}><Plus size={14} /></button>
        </div>
      ) : null}
    </div>
  );
}
