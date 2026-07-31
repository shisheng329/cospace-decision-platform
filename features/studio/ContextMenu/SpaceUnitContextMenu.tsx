"use client";

import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

export function SpaceUnitContextMenu({ project }: { project: Project }) {
  const { locale } = useLocale();
  const contextMenu = useStudioStore((state) => state.contextMenu);
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const copySelectedSpaceUnit = useStudioStore((state) => state.copySelectedSpaceUnit);
  const pasteCopiedSpaceUnit = useStudioStore((state) => state.pasteCopiedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const toggleSelectedLock = useStudioStore((state) => state.toggleSelectedLock);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);

  if (!contextMenu.visible) {
    return null;
  }

  const selectedPlacement = placedUnits.find((placement) => placement.id === contextMenu.placedId);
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

  return (
    <div className="fixed z-40 w-48 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-panel" style={{ left: contextMenu.x, top: contextMenu.y }}>
      {isUnitMenu ? (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100">{text.details}</button>
          <button disabled={isLocked} className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300" onClick={() => rotateSelectedSpaceUnit(project)}>{text.rotate}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={copySelectedSpaceUnit}>{text.copy}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => { copySelectedSpaceUnit(); pasteCopiedSpaceUnit(project); }}>{text.duplicate}</button>
          <button disabled={isLocked} className="w-full rounded-md px-3 py-2 text-left text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300" onClick={() => deleteSelectedSpaceUnit(project)}>{text.delete}</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-slate-600 hover:bg-slate-100" onClick={() => toggleSelectedLock(project)}>{text.lock}</button>
        </>
      ) : (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => selectPlacedUnit(undefined)}>{text.clear}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100">{text.reset}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => pasteCopiedSpaceUnit(project, contextMenu.cell)}>{text.paste}</button>
        </>
      )}
      <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100" onClick={() => setContextMenu({ visible: false })}>{text.close}</button>
    </div>
  );
}
