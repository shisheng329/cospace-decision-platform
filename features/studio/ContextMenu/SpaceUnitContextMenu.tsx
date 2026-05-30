"use client";

import type { Project } from "@/domain/types";
import { useStudioStore } from "../studio-store";

export function SpaceUnitContextMenu({ project }: { project: Project }) {
  const contextMenu = useStudioStore((state) => state.contextMenu);
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const duplicateSelectedSpaceUnit = useStudioStore((state) => state.duplicateSelectedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);

  if (!contextMenu.visible) {
    return null;
  }

  const isUnitMenu = Boolean(contextMenu.placedId);
  return (
    <div className="fixed z-40 w-48 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-panel" style={{ left: contextMenu.x, top: contextMenu.y }}>
      {isUnitMenu ? (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100">查看详情</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => rotateSelectedSpaceUnit(project)}>旋转 SpaceUnit</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => duplicateSelectedSpaceUnit(project)}>复制</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-rose-600 hover:bg-rose-50" onClick={() => deleteSelectedSpaceUnit(project)}>删除</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100">锁定 / 解锁</button>
        </>
      ) : (
        <>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100" onClick={() => selectPlacedUnit(undefined)}>取消选择</button>
          <button className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-100">重置视图</button>
          <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100">粘贴（后续）</button>
        </>
      )}
      <button className="w-full rounded-md px-3 py-2 text-left text-slate-400 hover:bg-slate-100" onClick={() => setContextMenu({ visible: false })}>关闭</button>
    </div>
  );
}
