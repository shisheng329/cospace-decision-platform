"use client";

import { Box, CheckCircle2, Move3d, PanelTop, RotateCw, Square, SplitSquareHorizontal } from "lucide-react";
import type { Project, ViewMode } from "@/domain/types";
import { useStudioStore } from "../studio-store";

const modes: Array<{ id: ViewMode; label: string; icon: typeof Square }> = [
  { id: "2d", label: "2D", icon: Square },
  { id: "3d", label: "3D", icon: Box },
  { id: "axonometric", label: "轴测", icon: Move3d },
  { id: "split", label: "分屏", icon: SplitSquareHorizontal }
];

export function StudioToolbar({ project, onSave }: { project: Project; onSave: () => void }) {
  const viewMode = useStudioStore((state) => state.viewMode);
  const rotationMode = useStudioStore((state) => state.rotationMode);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const toggleRotationMode = useStudioStore((state) => state.toggleRotationMode);

  return (
    <div className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4">
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-bold"><PanelTop size={17} /> Studio 共创工作台</span>
        <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">mock</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          {modes.map((mode) => (
            <button key={mode.id} onClick={() => setViewMode(mode.id)} className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-bold ${viewMode === mode.id ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-900"}`}>
              <mode.icon size={14} /> {mode.label}
            </button>
          ))}
        </div>
        <button disabled={viewMode === "2d"} onClick={toggleRotationMode} className={`flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-bold ${rotationMode ? "bg-blue-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"} disabled:cursor-not-allowed disabled:opacity-40`}>
          <RotateCw size={14} /> 旋转视图
        </button>
        <button onClick={onSave} className="flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700">
          <CheckCircle2 size={14} /> Save & Submit
        </button>
      </div>
    </div>
  );
}
