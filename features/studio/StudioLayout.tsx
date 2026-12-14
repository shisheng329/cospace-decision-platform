"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripHorizontal, GripVertical, PanelLeftOpen, PanelRightClose } from "lucide-react";
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import type { LayoutOperationStatus } from "@/domain/layout";
import type { Project, ViewMode } from "@/domain/types";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { DecisionAssistantPanel } from "./DecisionAssistantPanel";
import { SpaceUnitContextMenu } from "./ContextMenu/SpaceUnitContextMenu";
import { LayerPanel } from "./Layers/LayerPanel";
import { ScoreDashboard } from "./ScoreDashboard/ScoreDashboard";
import { StudioToolbar } from "./Toolbar/StudioToolbar";
import { UnitLibrary } from "./UnitLibrary/UnitLibrary";
import { CanvasActions } from "./Viewport/CanvasActions";
import { ViewportContainer } from "./Viewport/ViewportContainer";
import { VersionHistoryPanel } from "./VersionHistoryPanel";
import { useStudioStore } from "./studio-store";
import { useStudioShortcuts } from "./useStudioShortcuts";
import { closeStudyEvidence, openStudyEvidence } from "@/features/study/study-view-lifecycle";

type RightModuleId = "score" | "assistant" | "versions";
type SplitSide = "left" | "right";

type WorkspaceLayoutState = {
  layoutVersion: 2;
  leftWidth: number;
  leftSplit: number;
  unitLibraryCollapsed: boolean;
  layersCollapsed: boolean;
  rightCollapsed: boolean;
  viewMode: ViewMode;
  rightOrder: RightModuleId[];
  scoreAssistantSplit?: number;
  rightCollapsedModules: Record<RightModuleId, boolean>;
};

const rightModuleIds: RightModuleId[] = ["score", "assistant", "versions"];
const defaultWorkspaceLayout: WorkspaceLayoutState = {
  layoutVersion: 2,
  leftWidth: 320,
  leftSplit: 60,
  unitLibraryCollapsed: false,
  layersCollapsed: false,
  rightCollapsed: false,
  viewMode: "2d",
  rightOrder: [...rightModuleIds],
  scoreAssistantSplit: undefined,
  rightCollapsedModules: { score: false, assistant: false, versions: true }
};

const MIN_EXPANDED_PANEL_HEIGHT = 160;

export function constrainStudioSplit(value: number, containerHeight: number, minimumPanelHeight = MIN_EXPANDED_PANEL_HEIGHT) {
  if (!Number.isFinite(value)) return 50;
  const availableHeight = Math.max(1, containerHeight - 12);
  const minimumShare = Math.min(50, (minimumPanelHeight / availableHeight) * 100);
  return Math.max(minimumShare, Math.min(100 - minimumShare, value));
}

function moveRightModule(order: RightModuleId[], moduleId: RightModuleId, direction: -1 | 1) {
  const index = order.indexOf(moduleId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= order.length) return order;
  const next = [...order];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function studioWorkspaceLayoutStorageKey(projectId: string) {
  return `cospace.studio.layout.${projectId}`;
}

export function readStoredWorkspaceLayout(projectId: string): WorkspaceLayoutState {
  if (typeof window === "undefined") return defaultWorkspaceLayout;
  try {
    const raw = window.localStorage.getItem(studioWorkspaceLayoutStorageKey(projectId));
    if (!raw) return defaultWorkspaceLayout;
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutState>;
    const storedOrder = Array.isArray(parsed.rightOrder) ? parsed.rightOrder.filter((id): id is RightModuleId => rightModuleIds.includes(id as RightModuleId)) : [];
    const rightOrder = [...storedOrder, ...rightModuleIds.filter((id) => !storedOrder.includes(id))];
    const legacy = parsed.layoutVersion !== 2;
    const collapsed = { score: Boolean(parsed.rightCollapsedModules?.score), assistant: Boolean(parsed.rightCollapsedModules?.assistant), versions: legacy ? true : Boolean(parsed.rightCollapsedModules?.versions) };
    return {
      layoutVersion: 2,
      leftWidth: typeof parsed.leftWidth === "number" ? Math.max(280, Math.min(380, parsed.leftWidth)) : defaultWorkspaceLayout.leftWidth,
      leftSplit: typeof parsed.leftSplit === "number" ? Math.max(15, Math.min(85, parsed.leftSplit)) : defaultWorkspaceLayout.leftSplit,
      unitLibraryCollapsed: Boolean(parsed.unitLibraryCollapsed),
      layersCollapsed: Boolean(parsed.layersCollapsed),
      rightCollapsed: Boolean(parsed.rightCollapsed),
      viewMode: parsed.viewMode === "2d" || parsed.viewMode === "3d" || parsed.viewMode === "axonometric" || parsed.viewMode === "split" ? parsed.viewMode : defaultWorkspaceLayout.viewMode,
      rightOrder,
      scoreAssistantSplit: !legacy && typeof parsed.scoreAssistantSplit === "number" ? Math.max(15, Math.min(85, parsed.scoreAssistantSplit)) : undefined,
      rightCollapsedModules: collapsed
    };
  } catch (error) {
    if (process.env.NODE_ENV !== "production") console.warn("[studio-layout] invalid workspace preference", error);
    return defaultWorkspaceLayout;
  }
}

function CollapsedPanelButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex w-full items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700"><span>{label}</span><ChevronRight size={14} /></button>;
}

type SplitDrag = {
  side: SplitSide;
  pointerId: number;
  startY: number;
  startShare: number;
  direction: 1 | -1;
  handle: HTMLElement;
};

function HorizontalSplitter({ label, testId, active, onPointerDown, onKeyDown }: {
  label: string;
  testId: string;
  active: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}) {
  return <button type="button" aria-label={label} data-testid={testId} onPointerDown={onPointerDown} onKeyDown={onKeyDown} className={`flex h-3 w-full shrink-0 touch-none cursor-row-resize items-center justify-center border-y border-slate-200 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500 ${active ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-400 hover:bg-blue-50 hover:text-blue-600"}`}><GripHorizontal size={14} /></button>;
}

export function StudioLayout({ project, onSave, onRestoreDefault }: { project: Project; onSave: () => void; onRestoreDefault: () => void }) {
  const { locale } = useLocale();
  const viewMode = useStudioStore((state) => state.viewMode);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const resetViewportScale = useStudioStore((state) => state.resetViewportScale);
  const [layout, setLayout] = useState<WorkspaceLayoutState>(defaultWorkspaceLayout);
  const [editNotice, setEditNotice] = useState<{ message: string }>();
  useEffect(() => {
    if (!editNotice) return;
    const timer = window.setTimeout(() => setEditNotice(undefined), 3500);
    return () => window.clearTimeout(timer);
  }, [editNotice]);

  function reportEdit(status: LayoutOperationStatus) {
    if (status === "valid") {
      setEditNotice(undefined);
      return;
    }
    const zh = locale === "zh";
    const message = status === "locked"
      ? (zh ? "单元已锁定，解锁后再编辑。" : "Unlock the unit to edit it.")
      : status === "blocked" || status === "collision" || status === "out_of_boundary" || status === "invalid_by_rule"
        ? (zh ? "这里放不下，请换一处更宽敞的空地。" : "Not enough room here. Try an open area.")
        : (zh ? "未能完成操作，请重新选择单元再试。" : "Action failed. Select the unit and try again.");
    setEditNotice({ message });
  }
  const [favorites, setFavorites] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [draggingSide, setDraggingSide] = useState<SplitSide>();
  const [draggingRightModule, setDraggingRightModule] = useState<RightModuleId>();
  useStudioShortcuts(project);
  const leftSidebarRef = useRef<HTMLElement>(null);
  const deskRef = useRef<HTMLElement>(null);
  const rightRailRef = useRef<HTMLElement>(null);
  const rightModuleRefs = useRef<Partial<Record<RightModuleId, HTMLDivElement | null>>>({});
  const splitDragRef = useRef<SplitDrag | undefined>(undefined);

  const labels = {
    expandUnits: locale === "zh" ? "展开空间单元库" : "Expand units",
    unitLibrary: locale === "zh" ? "空间单元库" : "Space units",
    collapse: locale === "zh" ? "收起" : "Collapse",
    splitHandle: locale === "zh" ? "调整空间单元库和图层控制高度" : "Resize unit library and layer control",
    expandLayers: locale === "zh" ? "展开图层控制" : "Expand layers",
    layerControl: locale === "zh" ? "图层控制" : "Layers",
    expandScore: locale === "zh" ? "展开评分与分析" : "Expand workspace",
    scorePanel: locale === "zh" ? "评分与分析" : "Score & analysis",
    assistant: locale === "zh" ? "智能助手" : "Decision assistant",
    versions: locale === "zh" ? "版本记录" : "Versions",
    moveUp: locale === "zh" ? "上移模块" : "Move module up",
    moveDown: locale === "zh" ? "下移模块" : "Move module down",
    resize: locale === "zh" ? "调整模块高度" : "Resize modules",
    expandModule: locale === "zh" ? "展开模块" : "Expand module",
    collapseModule: locale === "zh" ? "收起模块" : "Collapse module"
  };

  useEffect(() => {
    const stored = readStoredWorkspaceLayout(project.id);
    setLayout(stored);
    setViewMode(stored.viewMode);
    setHydrated(true);
  }, [project.id, setViewMode]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    window.localStorage.setItem(studioWorkspaceLayoutStorageKey(project.id), JSON.stringify({ ...layout, viewMode }));
  }, [hydrated, layout, project.id, viewMode]);

  useEffect(() => {
    if (!draggingSide) return;
    function finishDrag() {
      const drag = splitDragRef.current;
      if (drag?.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
      splitDragRef.current = undefined;
      setDraggingSide(undefined);
    }
    function onPointerMove(event: PointerEvent) {
      const drag = splitDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const container = drag.side === "left" ? leftSidebarRef.current : rightRailRef.current;
      const height = container?.getBoundingClientRect().height ?? 0;
      if (height <= 0) return;
      const next = constrainStudioSplit(drag.startShare + ((event.clientY - drag.startY) / height) * 100 * drag.direction, height);
      setLayout((current) => drag.side === "left" ? { ...current, leftSplit: next } : { ...current, scoreAssistantSplit: next });
    }
    function onPointerEnd(event: PointerEvent) {
      if (splitDragRef.current?.pointerId === event.pointerId) finishDrag();
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    window.addEventListener("blur", finishDrag);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      window.removeEventListener("blur", finishDrag);
      finishDrag();
    };
  }, [draggingSide]);

  useEffect(() => {
    if (!hydrated || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const leftHeight = leftSidebarRef.current?.getBoundingClientRect().height ?? 0;
      const rightHeight = rightRailRef.current?.getBoundingClientRect().height ?? 0;
      setLayout((current) => {
        const leftSplit = leftHeight > 0 ? constrainStudioSplit(current.leftSplit, leftHeight) : current.leftSplit;
        const currentRight = current.scoreAssistantSplit;
        const scoreAssistantSplit = currentRight !== undefined && rightHeight > 0 ? constrainStudioSplit(currentRight, rightHeight) : currentRight;
        return leftSplit === current.leftSplit && scoreAssistantSplit === currentRight ? current : { ...current, leftSplit, scoreAssistantSplit };
      });
    });
    if (leftSidebarRef.current) observer.observe(leftSidebarRef.current);
    if (rightRailRef.current) observer.observe(rightRailRef.current);
    return () => observer.disconnect();
  }, [hydrated]);

  const updateLayout = useCallback((patch: Partial<WorkspaceLayoutState>) => { setLayout((current) => ({ ...current, ...patch })); }, []);
  const measuredScoreShare = useCallback(() => {
    const containerHeight = rightRailRef.current?.getBoundingClientRect().height ?? 0;
    const scoreHeight = rightModuleRefs.current.score?.getBoundingClientRect().height ?? 0;
    if (containerHeight <= 0 || scoreHeight <= 0) return 50;
    return constrainStudioSplit((scoreHeight / containerHeight) * 100, containerHeight);
  }, []);
  const toggleRightModule = useCallback((moduleId: RightModuleId) => {
    const opening = layout.rightCollapsedModules[moduleId];
    if (moduleId === "score") {
      if (opening) {
        openStudyEvidence("score-dashboard", { evidenceKind: "evaluation_panel", evidenceId: "score-dashboard" });
      } else {
        void closeStudyEvidence("score-dashboard");
      }
    }
    setLayout((current) => {
      const rightCollapsedModules = { ...current.rightCollapsedModules, [moduleId]: !current.rightCollapsedModules[moduleId] };
      return { ...current, rightCollapsedModules };
    });
  }, [layout.rightCollapsedModules]);
  const setLayersCollapsed = useCallback((collapsed: boolean) => {
    if (!collapsed) {
      openStudyEvidence("layer-panel", { evidenceKind: "analysis_panel", evidenceId: "layer-panel" });
    } else {
      void closeStudyEvidence("layer-panel");
    }
    updateLayout({ layersCollapsed: collapsed });
  }, [updateLayout]);
  const beginResize = useCallback((side: SplitSide, event: ReactPointerEvent<HTMLButtonElement>, startShare: number, direction: 1 | -1 = 1) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    splitDragRef.current = { side, pointerId: event.pointerId, startY: event.clientY, startShare, direction, handle: event.currentTarget };
    setDraggingSide(side);
  }, []);
  const resizeByKeyboard = useCallback((side: SplitSide, delta: number, direction: 1 | -1 = 1) => {
    const container = side === "left" ? leftSidebarRef.current : rightRailRef.current;
    const height = container?.getBoundingClientRect().height ?? 0;
    const automaticRightShare = side === "right" ? measuredScoreShare() : undefined;
    setLayout((current) => {
      const currentValue = side === "left" ? current.leftSplit : current.scoreAssistantSplit ?? automaticRightShare ?? 50;
      const next = constrainStudioSplit(currentValue + delta * direction, height || 800);
      return side === "left" ? { ...current, leftSplit: next } : { ...current, scoreAssistantSplit: next };
    });
  }, [measuredScoreShare]);
  const reorderRightModule = useCallback((moduleId: RightModuleId, direction: -1 | 1) => { setLayout((current) => ({ ...current, rightOrder: moveRightModule(current.rightOrder, moduleId, direction) })); }, []);
  const dropRightModule = useCallback((target: RightModuleId, event: ReactDragEvent) => {
    event.preventDefault();
    const source = draggingRightModule;
    if (!source || source === target) return;
    setLayout((current) => {
      const without = current.rightOrder.filter((id) => id !== source);
      const index = without.indexOf(target);
      without.splice(index < 0 ? without.length : index, 0, source);
      return { ...current, rightOrder: without };
    });
    setDraggingRightModule(undefined);
  }, [draggingRightModule]);
  const resetLayout = useCallback(() => {
    setLayout(defaultWorkspaceLayout);
    setViewMode(defaultWorkspaceLayout.viewMode);
    resetViewportScale();
    if (typeof window !== "undefined") window.localStorage.setItem(studioWorkspaceLayoutStorageKey(project.id), JSON.stringify(defaultWorkspaceLayout));
    onRestoreDefault();
  }, [onRestoreDefault, project.id, resetViewportScale, setViewMode]);

  const rightColumn = layout.rightCollapsed ? "44px" : "340px";
  const rightModuleTitle = (id: RightModuleId) => id === "score" ? labels.scorePanel : id === "assistant" ? labels.assistant : labels.versions;
  const scoreAssistantExpanded = !layout.rightCollapsedModules.score && !layout.rightCollapsedModules.assistant;
  const scoreAssistantSplit = layout.scoreAssistantSplit;

  return <div className="flex flex-col lg:h-[calc(100dvh-var(--app-header-height))] lg:min-h-[530px]">
    <ProjectNav project={project} />
    <div className="flex min-h-0 flex-1 flex-col bg-slate-50">
      <nav aria-label={locale === "zh" ? "工作台快捷导航" : "Workspace shortcuts"} className="sticky top-0 z-40 grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-white text-xs font-medium text-blue-800 lg:hidden">
        <button type="button" className="py-3" onClick={() => leftSidebarRef.current?.scrollIntoView()}>{locale === "zh" ? "单元与图层" : "Units & layers"}</button>
        <button type="button" className="py-3" onClick={() => deskRef.current?.scrollIntoView()}>{locale === "zh" ? "布置场地" : "Edit plan"}</button>
        <button type="button" className="py-3" onClick={() => rightRailRef.current?.scrollIntoView()}>{locale === "zh" ? "评分与建议" : "Results"}</button>
      </nav>
      <div className="studio-workspace flex min-h-0 flex-1 flex-col lg:grid" style={{ gridTemplateColumns: `min(${layout.leftWidth}px, max(280px, 23vw)) minmax(0, 1fr) min(${rightColumn}, max(288px, 24vw))` }}>
        <aside ref={leftSidebarRef} className="flex h-[540px] scroll-mt-11 min-h-0 flex-col border-r border-slate-200 bg-white lg:h-auto">
          {layout.unitLibraryCollapsed ? <CollapsedPanelButton label={labels.expandUnits} onClick={() => updateLayout({ unitLibraryCollapsed: false })} /> : <section className="flex min-h-[160px] flex-col overflow-hidden" style={layout.layersCollapsed ? { flex: 1 } : { flex: `0 0 ${layout.leftSplit}%` }}><div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2"><span className="text-[13px] font-semibold text-slate-900">{labels.unitLibrary}</span><button type="button" onClick={() => updateLayout({ unitLibraryCollapsed: true })} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-200"><ChevronDown size={13} /> {labels.collapse}</button></div><div className="min-h-0 flex-1"><UnitLibrary project={project} onPick={() => {
            if (window.matchMedia("(max-width: 1023px)").matches) deskRef.current?.scrollIntoView();
          }} favorites={favorites} onFavorite={(id) => setFavorites((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])} /></div></section>}
          {!layout.unitLibraryCollapsed && !layout.layersCollapsed ? <HorizontalSplitter label={labels.splitHandle} testId="left-sidebar-resize-units-layers" active={draggingSide === "left"} onPointerDown={(event) => beginResize("left", event, layout.leftSplit)} onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); resizeByKeyboard("left", event.key === "ArrowUp" ? -2 : 2); } }} /> : null}
          {layout.layersCollapsed ? <CollapsedPanelButton label={labels.expandLayers} onClick={() => setLayersCollapsed(false)} /> : <section className="flex min-h-[160px] flex-1 flex-col overflow-hidden"><div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2"><span className="text-[13px] font-semibold text-slate-900">{labels.layerControl}</span><button type="button" onClick={() => setLayersCollapsed(true)} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-200"><ChevronDown size={13} /> {labels.collapse}</button></div><div className="min-h-0 flex-1 overflow-hidden"><LayerPanel project={project} /></div></section>}
        </aside>
        <section ref={deskRef} className="studio-desk relative flex h-[clamp(540px,calc(72vw+285px),78dvh)] min-h-[540px] scroll-mt-11 flex-col overflow-hidden bg-slate-100 lg:h-auto lg:min-h-0">
          <StudioToolbar project={project} onSave={onSave} onResetLayout={resetLayout} />
          <CanvasActions project={project} reportEdit={reportEdit} />
          {editNotice && <p role="alert" className="pointer-events-none absolute left-1/2 top-32 z-40 w-max max-w-[90%] -translate-x-1/2 rounded bg-slate-900 px-3 py-2 text-sm text-white shadow">{editNotice.message}</p>}
          <div className="min-h-0 flex-1">
            <ViewportContainer project={project} />
          </div>
          <SpaceUnitContextMenu project={project} reportEdit={reportEdit} />
        </section>
        <aside ref={rightRailRef} className="studio-results h-[clamp(630px,calc(100dvh-44px),830px)] min-h-0 scroll-mt-11 border-l border-slate-200 bg-white lg:h-auto" data-testid="right-rail-container">
          {layout.rightCollapsed ? <button type="button" onClick={() => updateLayout({ rightCollapsed: false })} className="flex h-full w-full flex-col items-center justify-start gap-2 bg-slate-50 px-2 py-4 text-xs font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700"><PanelLeftOpen size={18} /><span className="[writing-mode:vertical-rl]">{labels.expandScore}</span></button> : <div className="flex h-full min-h-0 flex-col" data-testid="right-rail">
            {layout.rightOrder.map((moduleId, index) => {
              const collapsed = layout.rightCollapsedModules[moduleId];
              const nextId = layout.rightOrder[index + 1];
              const scoreAssistantPair = Boolean(scoreAssistantExpanded && ((moduleId === "score" && nextId === "assistant") || (moduleId === "assistant" && nextId === "score")));
              const splitDirection: 1 | -1 = moduleId === "score" ? 1 : -1;
              const content = moduleId === "score" ? <ScoreDashboard project={project} /> : moduleId === "assistant" ? <DecisionAssistantPanel project={project} showHeader={false} /> : <VersionHistoryPanel project={project} />;
              const expandedStyle = moduleId === "assistant"
                ? { flex: "1 1 0", minHeight: MIN_EXPANDED_PANEL_HEIGHT }
                : moduleId === "score"
                  ? scoreAssistantExpanded
                    ? scoreAssistantSplit === undefined
                      ? { flex: "0 1 auto", minHeight: MIN_EXPANDED_PANEL_HEIGHT, maxHeight: "var(--score-auto-height, min(55%, 420px))" }
                      : { flex: `0 0 ${scoreAssistantSplit}%`, minHeight: MIN_EXPANDED_PANEL_HEIGHT }
                    : { flex: "1 1 0", minHeight: MIN_EXPANDED_PANEL_HEIGHT }
                  : { flex: "0 1 auto", maxHeight: "220px" };
              return <Fragment key={moduleId}>
                <div ref={(element) => { rightModuleRefs.current[moduleId] = element; }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropRightModule(moduleId, event)} data-testid={`right-rail-module-${moduleId}`} data-layout-mode={moduleId === "score" && scoreAssistantExpanded ? scoreAssistantSplit === undefined ? "auto" : "explicit" : undefined} className="relative flex min-h-0 flex-col border-b border-slate-200" style={collapsed ? { flex: "0 0 auto" } : expandedStyle}>
                  <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-2"><button type="button" draggable aria-label={`${rightModuleTitle(moduleId)} ${locale === "zh" ? "拖动排序" : "drag to reorder"}`} onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; setDraggingRightModule(moduleId); }} onDragEnd={() => setDraggingRightModule(undefined)} className="select-none rounded p-0.5 text-slate-400 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"><GripVertical size={13} className="cursor-grab" /></button><span data-testid={moduleId === "versions" ? "workspace-versions-tab" : undefined} className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">{rightModuleTitle(moduleId)}</span><button type="button" data-testid={"right-rail-move-up-" + moduleId} aria-label={labels.moveUp} disabled={index === 0} onClick={() => reorderRightModule(moduleId, -1)} className="rounded p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30"><ArrowUp size={12} /></button><button type="button" data-testid={"right-rail-move-down-" + moduleId} aria-label={labels.moveDown} disabled={index === layout.rightOrder.length - 1} onClick={() => reorderRightModule(moduleId, 1)} className="rounded p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30"><ArrowDown size={12} /></button><button type="button" data-testid={"right-rail-toggle-" + moduleId} aria-label={collapsed ? labels.expandModule : labels.collapseModule} onClick={() => toggleRightModule(moduleId)} className="rounded p-1.5 text-slate-500 hover:bg-slate-200">{collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button></div>
                  {!collapsed ? <div className={`min-h-0 flex-1 ${moduleId === "assistant" ? "overflow-hidden" : "overflow-y-auto"}`}>{content}</div> : null}
                </div>
                {scoreAssistantPair ? <HorizontalSplitter label={labels.resize} testId={`right-rail-resize-${moduleId}-${nextId}`} active={draggingSide === "right"} onPointerDown={(event) => beginResize("right", event, scoreAssistantSplit ?? measuredScoreShare(), splitDirection)} onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); resizeByKeyboard("right", event.key === "ArrowUp" ? -2 : 2, splitDirection); } }} /> : null}
              </Fragment>;
            })}
          </div>}
        </aside>
      </div>
    </div>
  </div>;
}
