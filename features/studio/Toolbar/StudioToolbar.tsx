"use client";

import type { LucideIcon } from "lucide-react";
import { Box, CheckCircle2, Copy, MousePointer2, Move3d, RotateCcw, RotateCw, Share2, Square, SplitSquareHorizontal } from "lucide-react";
import { useState } from "react";
import type { ViewMode } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

const modes: Array<{ id: ViewMode; label: { zh: string; en: string }; icon: LucideIcon }> = [
  { id: "2d", label: { zh: "2D", en: "2D" }, icon: Square },
  { id: "3d", label: { zh: "3D", en: "3D" }, icon: Box },
  { id: "axonometric", label: { zh: "轴测", en: "Axon" }, icon: Move3d },
  { id: "split", label: { zh: "分屏", en: "Split" }, icon: SplitSquareHorizontal }
];

function toolButtonClass(active = false) {
  return `inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition ${active ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-950"}`;
}

export function StudioToolbar({ onSave, onResetLayout }: { onSave: () => void; onResetLayout: () => void }) {
  const { locale, t } = useLocale();
  const [shareCopied, setShareCopied] = useState(false);
  const viewMode = useStudioStore((state) => state.viewMode);
  const rotationMode = useStudioStore((state) => state.rotationMode);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const toggleRotationMode = useStudioStore((state) => state.toggleRotationMode);
  const resetViewportScale = useStudioStore((state) => state.resetViewportScale);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);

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
    <div className="pointer-events-none absolute inset-x-4 top-3 z-20 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3">
      <div className="pointer-events-auto flex min-w-0 flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/95 p-1 shadow-sm backdrop-blur">
        <button type="button" onClick={activateSelectTool} className={toolButtonClass(!selectedSpaceUnitId)} title={locale === "zh" ? "选择工具，退出连续放置" : "Select tool, exit placement"}>
          <MousePointer2 size={14} /> {locale === "zh" ? "选择" : "Select"}
        </button>
        {modes.map((mode) => {
          const Icon = mode.icon;
          return (
            <button key={mode.id} type="button" onClick={() => setViewMode(mode.id)} className={toolButtonClass(viewMode === mode.id)}>
              <Icon size={14} /> {t(mode.label)}
            </button>
          );
        })}
        <button type="button" disabled={viewMode === "2d"} onClick={toggleRotationMode} className={`${toolButtonClass(rotationMode)} disabled:cursor-not-allowed disabled:opacity-40`}>
          <RotateCw size={14} /> {locale === "zh" ? "旋转视图" : "Rotate"}
        </button>
        <button type="button" onClick={resetViewportScale} className={toolButtonClass(false)}>
          <RotateCcw size={14} /> {locale === "zh" ? "重置缩放" : "Reset"}
        </button>
      </div>

      <button type="button" onClick={onSave} className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700">
        <CheckCircle2 size={15} /> {locale === "zh" ? "保存方案" : "Save"}
      </button>

      <div className="pointer-events-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        <button type="button" onClick={shareCurrentView} className={toolButtonClass(false)}>
          {shareCopied ? <Copy size={14} /> : <Share2 size={14} />}
          {shareCopied ? (locale === "zh" ? "已复制" : "Copied") : (locale === "zh" ? "分享" : "Share")}
        </button>
        <button type="button" onClick={onResetLayout} className={toolButtonClass(false)}>
          {locale === "zh" ? "恢复默认布局" : "Reset layout"}
        </button>
      </div>
    </div>
  );
}
