"use client";

import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

export function SpaceUnitContextMenu({ project }: { project: Project }) {
  const { locale } = useLocale();
  const contextMenu = useStudioStore((state) => state.contextMenu);
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const duplicateSelectedSpaceUnit = useStudioStore((state) => state.duplicateSelectedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);

  if (!contextMenu.visible) {
    return null;
  }

  const text = {
    details: locale === "zh" ? "查看详情" : "View details",
    rotate: locale === "zh" ? "旋转 SpaceUnit" : "Rotate SpaceUnit",
    duplicate: locale === "zh" ? "复制" : "Duplicate",
    delete: locale === "zh" ? "删除" : "Delete",
    lock: locale === "zh" ? "锁定 / 解锁" : "Lock / unlock",
    clear: locale === "zh" ? "取消选择" : "Clear selection",
    reset: locale === "zh" ? "重置视图" : "Reset view",
    paste: locale === "zh" ? "粘贴（后续）" : "Paste (later)",
    close: locale === "zh" ? "关闭" : "Close"
  };

  const isUnitMenu = Boolean(contextMenu.placedId);
  return (
    <div className="fixed z-40 w-48 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-panel" style={{ left: contextMenu.x, top: contextMenu.y }}>
      {isUnitMenu ? (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100">{text.details}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => rotateSelectedSpaceUnit(project)}>{text.rotate}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => duplicateSelectedSpaceUnit(project)}>{text.duplicate}</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-rose-600 hover:bg-rose-50" onClick={() => deleteSelectedSpaceUnit(project)}>{text.delete}</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100">{text.lock}</button>
        </>
      ) : (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => selectPlacedUnit(undefined)}>{text.clear}</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100">{text.reset}</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100">{text.paste}</button>
        </>
      )}
      <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100" onClick={() => setContextMenu({ visible: false })}>{text.close}</button>
    </div>
  );
}
