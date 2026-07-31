"use client";

import type { LucideIcon } from "lucide-react";
import { Box, CheckCircle2, Copy, MousePointer2, Move3d, Redo2, RotateCcw, RotateCw, Share2, Square, SplitSquareHorizontal, Undo2 } from "lucide-react";
import { useState } from "react";
import type { Project, ViewMode } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

const modes: Array<{ id: ViewMode; label: { zh: string; en: string }; icon: LucideIcon }> = [
  { id: "2d", label: { zh: "2D", en: "2D" }, icon: Square },
  { id: "3d", label: { zh: "3D", en: "3D" }, icon: Box },
  { id: "axonometric", label: { zh: "轴测", en: "Axon" }, icon: Move3d },
  { id: "split", label: { zh: "分屏", en: "Split" }, icon: SplitSquareHorizontal }
];

function toolButtonClass(active = false) {
  return `inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-bold transition ${active ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-950"}`;
}

export function StudioToolbar({ project, onSave, onResetLayout }: { project: Project; onSave: () => void; onResetLayout: () => void }) {
  const { locale, t, ui } = useLocale();
  const [shareCopied, setShareCopied] = useState(false);
  const viewMode = useStudioStore((state) => state.viewMode);
  const rotationMode = useStudioStore((state) => state.rotationMode);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const toggleRotationMode = useStudioStore((state) => state.toggleRotationMode);
  const resetViewportScale = useStudioStore((state) => state.resetViewportScale);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const canUndo = useStudioStore((state) => state.canUndo);
  const canRedo = useStudioStore((state) => state.canRedo);
  const undo = useStudioStore((state) => state.undo);
  const redo = useStudioStore((state) => state.redo);

  async function shareCurrentView() {
    const url = typeof window === "undefined" ? "" : window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
    } catch {
      setShareCopied(false);
    }
  }

  function activateSelectTool() {
    selectSpaceUnit(undefined);
    selectPlacedUnit(undefined);
  }

  return (
    <div className="pointer-events-none absolute left-4 right-4 top-3 z-20 flex items-start justify-between gap-3">
      <div className="pointer-events-auto flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto rounded-lg border border-slate-200/80 bg-white/95 p-1 shadow-sm backdrop-blur [scrollbar-width:none]">
        <button type="button" onClick={activateSelectTool} className={toolButtonClass(!selectedSpaceUnitId)} title={locale === "zh" ? "选择工具，退出连续放置" : "Select tool, exit placement"}>
          <MousePointer2 size={14} /> <span>{ui("select")}</span>
        </button>
        {modes.map((mode) => {
          const Icon = mode.icon;
          return (
            <button key={mode.id} type="button" onClick={() => setViewMode(mode.id)} className={toolButtonClass(viewMode === mode.id)}>
              <Icon size={14} /> <span>{t(mode.label)}</span>
            </button>
          );
        })}
        <button type="button" disabled={viewMode === "2d"} onClick={toggleRotationMode} className={`${toolButtonClass(rotationMode)} disabled:cursor-not-allowed disabled:opacity-40`}>
          <RotateCw size={14} /> <span className="hidden xl:inline">{ui("rotateView")}</span><span className="xl:hidden">{locale === "zh" ? "旋转" : "Rotate"}</span>
        </button>
        <button type="button" onClick={resetViewportScale} className={toolButtonClass(false)}>
          <RotateCcw size={14} /> <span className="hidden xl:inline">{ui("resetZoom")}</span><span className="xl:hidden">{locale === "zh" ? "缩放" : "Reset"}</span>
        </button>
        <button type="button" aria-label={locale === "zh" ? "\u64A4\u9500\u5E03\u5C40\u64CD\u4F5C" : "Undo layout operation"} title={locale === "zh" ? "\u64A4\u9500 (Ctrl+Z)" : "Undo (Ctrl+Z)"} disabled={!canUndo} onClick={() => undo(project)} className={`${toolButtonClass(false)} disabled:cursor-not-allowed disabled:opacity-40`}>
          <Undo2 size={14} /> <span className="hidden xl:inline">{locale === "zh" ? "\u64A4\u9500" : "Undo"}</span>
        </button>
        <button type="button" aria-label={locale === "zh" ? "\u91CD\u505A\u5E03\u5C40\u64CD\u4F5C" : "Redo layout operation"} title={locale === "zh" ? "\u91CD\u505A (Ctrl+Shift+Z)" : "Redo (Ctrl+Shift+Z)"} disabled={!canRedo} onClick={() => redo(project)} className={`${toolButtonClass(false)} disabled:cursor-not-allowed disabled:opacity-40`}>
          <Redo2 size={14} /> <span className="hidden xl:inline">{locale === "zh" ? "\u91CD\u505A" : "Redo"}</span>
        </button>
      </div>

      <div className="pointer-events-auto flex shrink-0 flex-nowrap items-center justify-end gap-1.5 rounded-lg border border-slate-200/80 bg-white/95 p-1 shadow-sm backdrop-blur">
        <button type="button" onClick={onSave} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700">
          <CheckCircle2 size={15} /> {ui("saveLayout")}
        </button>
        <button type="button" onClick={shareCurrentView} className={toolButtonClass(false)}>
          {shareCopied ? <Copy size={14} /> : <Share2 size={14} />}
          <span>{shareCopied ? ui("copied") : ui("share")}</span>
        </button>
        <button type="button" onClick={onResetLayout} className={toolButtonClass(false)}>
          <span className="hidden xl:inline">{ui("resetLayout")}</span><span className="xl:hidden">{locale === "zh" ? "布局" : "Layout"}</span>
        </button>
      </div>
    </div>
  );
}
