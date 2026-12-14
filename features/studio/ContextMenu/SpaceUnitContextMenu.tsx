"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { SpaceUnitDetailDialog } from "@/features/space-units/SpaceUnitDetailDialog";
import type { LayoutOperationStatus } from "@/domain/layout";
import type { Project, SpaceUnit } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

export function SpaceUnitContextMenu({ project, reportEdit }: { project: Project; reportEdit: (status: LayoutOperationStatus) => void }) {
  const { locale } = useLocale();
  const contextMenu = useStudioStore((state) => state.contextMenu);
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const duplicate = useStudioStore((state) => state.duplicateSelectedSpaceUnit);
  const copySelectedSpaceUnit = useStudioStore((state) => state.copySelectedSpaceUnit);
  const pasteCopiedSpaceUnit = useStudioStore((state) => state.pasteCopiedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const toggleSelectedLock = useStudioStore((state) => state.toggleSelectedLock);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);

  const resetViewportScale = useStudioStore((state) => state.resetViewportScale);
  const reviewing = useStudioStore((state) => state.canvasInteractionMode === "candidate_review");
  const clipboard = useStudioStore((state) => state.clipboardPlacedUnit);
  const [detail, setDetail] = useState<SpaceUnit>();
  const dismiss = () => setContextMenu({ visible: false });
  function finish(status: LayoutOperationStatus) {
    dismiss();
    reportEdit(status);
  }

  if (detail) return createPortal(<SpaceUnitDetailDialog project={project} unit={detail} onClose={() => setDetail(undefined)} />, document.body);
  if (!contextMenu.visible || reviewing) {
    return null;
  }

  const selectedPlacement = placedUnits.find((placement) => placement.id === contextMenu.placedId);
  const selectedUnit = project.spaceUnits.find((item) => item.id === selectedPlacement?.spaceUnitId);
  const isLocked = Boolean(selectedPlacement?.locked);
  const isUnitMenu = Boolean(contextMenu.placedId);
  const text = {
    details: locale === "zh" ? "查看详情" : "View details",
    rotate: locale === "zh" ? "旋转 SpaceUnit" : "Rotate SpaceUnit",
    copy: locale === "zh" ? "复制" : "Copy",
    paste: locale === "zh" ? "粘贴" : "Paste",
    duplicate: locale === "zh" ? "复制并偏移" : "Duplicate with offset",
    delete: locale === "zh" ? "删除" : "Delete",
    lock: isLocked
      ? (locale === "zh" ? "解锁 SpaceUnit" : "Unlock SpaceUnit")
      : (locale === "zh" ? "锁定 SpaceUnit" : "Lock SpaceUnit"),
    clear: locale === "zh" ? "取消选择" : "Clear selection",
    reset: locale === "zh" ? "重置视图" : "Reset view",
    close: locale === "zh" ? "关闭" : "Close"
  };

  return createPortal(
    <div className="fixed inset-0 z-50" onMouseDown={(event) => { if (event.target === event.currentTarget) dismiss(); }} onContextMenu={(event) => { event.preventDefault(); dismiss(); }}>
    <div className="fixed max-h-[95dvh] w-48 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-panel" style={{ left: `clamp(4px, ${contextMenu.x}px, 100vw - 196px)`, top: `clamp(4px, ${contextMenu.y}px, 100dvh - ${isUnitMenu ? 270 : 166}px)` }}>
      {isUnitMenu ? (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" disabled={!selectedUnit} onClick={() => { setDetail(selectedUnit); dismiss(); }}>{text.details}</button>
          <button disabled={isLocked || !selectedUnit?.rotatable} className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300" onClick={() => finish(rotateSelectedSpaceUnit(project))}>{text.rotate}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={copySelectedSpaceUnit}>{text.copy}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => finish(duplicate(project))}>{text.duplicate}</button>
          <button disabled={isLocked} className="w-full rounded-md px-3 py-2 text-left text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300" onClick={() => finish(deleteSelectedSpaceUnit(project))}>{text.delete}</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-slate-600 hover:bg-slate-100" onClick={() => finish(toggleSelectedLock(project))}>{text.lock}</button>
        </>
      ) : (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => selectPlacedUnit(undefined)}>{text.clear}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => { resetViewportScale(); dismiss(); }}>{text.reset}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100 disabled:text-slate-400" disabled={!clipboard} onClick={() => finish(pasteCopiedSpaceUnit(project, contextMenu.cell))}>{text.paste}</button>
        </>
      )}
      <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100" onClick={dismiss}>{text.close}</button>
    </div>
    </div>, document.body
  );
}
