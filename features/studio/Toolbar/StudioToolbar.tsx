"use client";

import type { LucideIcon } from "lucide-react";
import { Box, Check, MousePointer2, Move3d, PanelsTopLeft, Redo2, RotateCcw, RotateCw, Save, Share2, Square, SplitSquareHorizontal, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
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
  return `inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${active ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"}`;
}

export function StudioToolbar({ project, onSave, onResetLayout }: { project: Project; onSave: () => void; onResetLayout: () => void }) {
  const { locale, t, ui } = useLocale();
  const [linkMessage, setLinkMessage] = useState<"copied" | "error">();
  const shareCopied = linkMessage === "copied";
  const copyLabel = locale === "zh" ? "复制页面链接（不含本地方案）" : "Copy page link (local design not included)";
  useEffect(() => {
    if (!linkMessage) return;
    const timer = window.setTimeout(() => setLinkMessage(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [linkMessage]);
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
      setLinkMessage("copied");
    } catch {
      setLinkMessage("error");
    }
  }

  function activateSelectTool() {
    selectSpaceUnit(undefined);
    selectPlacedUnit(undefined);
  }

  return (
    <div className="studio-toolbar z-20 flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white p-2">
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={activateSelectTool}
          aria-label={ui("select")}
          aria-pressed={!selectedSpaceUnitId}
          className={`${toolButtonClass()} aria-pressed:bg-blue-50 aria-pressed:text-blue-700`}
          title={locale === "zh" ? "选择工具，退出连续放置" : "Select tool, exit placement"}
        >
          <MousePointer2 size={16} /> <span className="tool-label">{ui("select")}</span>
        </button>
        <span className="mx-1 h-5 border-l border-slate-200" />
        {modes.map((mode) => (
          <button
            key={mode.id}
            type="button"
            aria-pressed={viewMode === mode.id}
            onClick={() => setViewMode(mode.id)}
            className={toolButtonClass(viewMode === mode.id)}
          >
            <mode.icon size={15} className="mode-icon" />
            {t(mode.label)}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-0.5">
        <button type="button" title={ui("rotateView")} aria-label={ui("rotateView")} aria-pressed={rotationMode} disabled={viewMode === "2d"} onClick={toggleRotationMode} className={toolButtonClass(rotationMode)}>
          <RotateCw size={16} /> <span className="tool-label">{ui("rotateView")}</span>
        </button>
        <button type="button" title={ui("resetZoom")} aria-label={ui("resetZoom")} onClick={resetViewportScale} className={toolButtonClass()}>
          <RotateCcw size={16} /> <span className="tool-label">{ui("resetZoom")}</span>
        </button>
        <span className="mx-1 h-5 border-l border-slate-200" />
        <button type="button" aria-label={locale === "zh" ? "撤销布局操作" : "Undo layout operation"} title={locale === "zh" ? "撤销 (Ctrl+Z)" : "Undo (Ctrl+Z)"} disabled={!canUndo} onClick={() => undo(project)} className={toolButtonClass()}>
          <Undo2 size={16} /> <span className="tool-label">{locale === "zh" ? "撤销" : "Undo"}</span>
        </button>
        <button type="button" aria-label={locale === "zh" ? "重做布局操作" : "Redo layout operation"} title={locale === "zh" ? "重做 (Ctrl+Shift+Z)" : "Redo (Ctrl+Shift+Z)"} disabled={!canRedo} onClick={() => redo(project)} className={toolButtonClass()}>
          <Redo2 size={16} /> <span className="tool-label">{locale === "zh" ? "重做" : "Redo"}</span>
        </button>
      </div>
      {linkMessage ? (
        <p role="status" className="pointer-events-none absolute right-2 top-12 z-40 max-w-[90%] rounded bg-slate-900 px-3 py-2 text-xs leading-5 text-white shadow">
          {shareCopied
            ? (locale === "zh" ? "已复制页面链接。方案保存在此浏览器中，链接不包含方案数据。" : "Link copied. The design stays in this browser and is not included in the link.")
            : (locale === "zh" ? "无法复制，请从地址栏复制网址。" : "Copy the URL from the address bar instead.")}
        </p>
      ) : null}
      <div className="ml-auto flex items-center gap-0.5">
        <button type="button" onClick={onSave} className={`${toolButtonClass(true)} mr-1 whitespace-nowrap hover:bg-blue-700`}>
          <Save size={15} /> {ui("saveLayout")}
        </button>
        <button type="button" title={copyLabel} aria-label={copyLabel} onClick={shareCurrentView} className={toolButtonClass()}>
          {shareCopied ? <Check size={16} className="text-emerald-700" /> : <Share2 size={15} />}
          <span className="tool-label">{shareCopied ? ui("copied") : locale === "zh" ? "复制链接" : "Copy link"}</span>
        </button>
        <button type="button" title={ui("resetLayout")} aria-label={ui("resetLayout")} onClick={onResetLayout} className={toolButtonClass()}>
          <PanelsTopLeft size={16} /> <span className="tool-label">{ui("resetLayout")}</span>
        </button>
      </div>
    </div>
  );
}
