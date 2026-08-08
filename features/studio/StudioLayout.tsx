"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripHorizontal, GripVertical, PanelLeftOpen, PanelRightClose } from "lucide-react";
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from "react";
import type { Project, ViewMode } from "@/domain/types";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { CandidateVersionPanel } from "./CandidateVersionPanel";
import { DecisionAssistantPanel } from "./DecisionAssistantPanel";
import { SpaceUnitContextMenu } from "./ContextMenu/SpaceUnitContextMenu";
import { LayerPanel } from "./Layers/LayerPanel";
import { ScoreDashboard } from "./ScoreDashboard/ScoreDashboard";
import { StudioToolbar } from "./Toolbar/StudioToolbar";
import { UnitLibrary } from "./UnitLibrary/UnitLibrary";
import { ViewportContainer } from "./Viewport/ViewportContainer";
import { useStudioStore } from "./studio-store";
import { useStudioShortcuts } from "./useStudioShortcuts";

type RightModuleId = "score" | "assistant" | "versions";
type RightModuleRatios = Record<RightModuleId, number>;

type WorkspaceLayoutState = {
  leftWidth: number;
  leftSplit: number;
  unitLibraryCollapsed: boolean;
  layersCollapsed: boolean;
  rightCollapsed: boolean;
  viewMode: ViewMode;
  rightOrder: RightModuleId[];
  rightRatios: RightModuleRatios;
  rightCollapsedModules: Record<RightModuleId, boolean>;
};

const rightModuleIds: RightModuleId[] = ["score", "assistant", "versions"];
const defaultWorkspaceLayout: WorkspaceLayoutState = {
  leftWidth: 320,
  leftSplit: 60,
  unitLibraryCollapsed: false,
  layersCollapsed: false,
  rightCollapsed: false,
  viewMode: "2d",
  rightOrder: [...rightModuleIds],
  rightRatios: { score: 42, assistant: 33, versions: 25 },
  rightCollapsedModules: { score: false, assistant: false, versions: false }
};

function normalizeRightRatios(
  ratios: RightModuleRatios,
  collapsed: Record<RightModuleId, boolean> = { score: false, assistant: false, versions: false }
): RightModuleRatios {
  const expanded = rightModuleIds.filter((id) => !collapsed[id]);
  if (expanded.length === 0) return { ...ratios };
  const total = expanded.reduce((sum, id) => sum + Math.max(1, ratios[id] || 0), 0);
  return rightModuleIds.reduce<RightModuleRatios>((next, id) => {
    next[id] = expanded.includes(id) ? (Math.max(1, ratios[id] || 0) / total) * 100 : Math.max(1, ratios[id] || 0);
    return next;
  }, { ...ratios });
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
    const collapsed = { score: Boolean(parsed.rightCollapsedModules?.score), assistant: Boolean(parsed.rightCollapsedModules?.assistant), versions: Boolean(parsed.rightCollapsedModules?.versions) };
    const storedRatios = (parsed.rightRatios && typeof parsed.rightRatios === "object" ? parsed.rightRatios : {}) as Partial<RightModuleRatios>;
    const rightRatios = normalizeRightRatios({
      score: typeof storedRatios.score === "number" ? storedRatios.score : defaultWorkspaceLayout.rightRatios.score,
      assistant: typeof storedRatios.assistant === "number" ? storedRatios.assistant : defaultWorkspaceLayout.rightRatios.assistant,
      versions: typeof storedRatios.versions === "number" ? storedRatios.versions : defaultWorkspaceLayout.rightRatios.versions
    }, collapsed);
    return {
      leftWidth: typeof parsed.leftWidth === "number" ? Math.max(280, Math.min(380, parsed.leftWidth)) : defaultWorkspaceLayout.leftWidth,
      leftSplit: typeof parsed.leftSplit === "number" ? Math.max(35, Math.min(75, parsed.leftSplit)) : defaultWorkspaceLayout.leftSplit,
      unitLibraryCollapsed: Boolean(parsed.unitLibraryCollapsed),
      layersCollapsed: Boolean(parsed.layersCollapsed),
      rightCollapsed: Boolean(parsed.rightCollapsed),
      viewMode: parsed.viewMode === "2d" || parsed.viewMode === "3d" || parsed.viewMode === "axonometric" || parsed.viewMode === "split" ? parsed.viewMode : defaultWorkspaceLayout.viewMode,
      rightOrder,
      rightRatios,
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

type RightSplitDrag = { before: RightModuleId; after: RightModuleId; startY: number; startBefore: number; startAfter: number };

export function StudioLayout({ project, onSave, onRestoreDefault }: { project: Project; onSave: () => void; onRestoreDefault: () => void }) {
  const { locale } = useLocale();
  const viewMode = useStudioStore((state) => state.viewMode);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const resetViewportScale = useStudioStore((state) => state.resetViewportScale);
  const [layout, setLayout] = useState<WorkspaceLayoutState>(defaultWorkspaceLayout);
  const [hydrated, setHydrated] = useState(false);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [draggingRightSplit, setDraggingRightSplit] = useState<RightSplitDrag>();
  const [draggingRightModule, setDraggingRightModule] = useState<RightModuleId>();
  useStudioShortcuts(project);
  const leftSidebarRef = useRef<HTMLElement>(null);
  const rightRailRef = useRef<HTMLElement>(null);

  const labels = {
    expandUnits: locale === "zh" ? "展开空间单元库" : "Expand units",
    unitLibrary: locale === "zh" ? "空间单元库" : "Space units",
    collapse: locale === "zh" ? "收起" : "Collapse",
    splitHandle: locale === "zh" ? "调整空间单元库和图层控制高度" : "Resize unit library and layer control",
    expandLayers: locale === "zh" ? "展开图层控制" : "Expand layers",
    layerControl: locale === "zh" ? "图层控制" : "Layers",
    expandScore: locale === "zh" ? "展开评分与分析" : "Expand workspace",
    scorePanel: locale === "zh" ? "评分与分析" : "Score & analysis",
    assistant: locale === "zh" ? "智能建议" : "Suggestions",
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
    if (!draggingSplit) return;
    function onPointerMove(event: PointerEvent) {
      const rect = leftSidebarRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const nextSplit = ((event.clientY - rect.top) / rect.height) * 100;
      setLayout((current) => ({ ...current, leftSplit: Math.max(35, Math.min(75, nextSplit)) }));
    }
    function onPointerUp() { setDraggingSplit(false); }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => { window.removeEventListener("pointermove", onPointerMove); window.removeEventListener("pointerup", onPointerUp); };
  }, [draggingSplit]);

  useEffect(() => {
    function constrainRightRailRatios() {
      setLayout((current) => ({ ...current, rightRatios: normalizeRightRatios(current.rightRatios, current.rightCollapsedModules) }));
    }
    window.addEventListener("resize", constrainRightRailRatios);
    return () => window.removeEventListener("resize", constrainRightRailRatios);
  }, []);

  useEffect(() => {
    if (!draggingRightSplit) return;
    function onPointerMove(event: PointerEvent) {
      const drag = draggingRightSplit;
      if (!drag) return;
      const rect = rightRailRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const delta = ((event.clientY - drag.startY) / rect.height) * 100;
      const expandedCount = layout.rightOrder.filter((id) => !layout.rightCollapsedModules[id]).length;
      const minRatio = expandedCount > 0 ? Math.min(40, (96 / Math.max(96, rect.height - expandedCount * 34)) * 100) : 0;
      const pairTotal = drag.startBefore + drag.startAfter;
      const nextBefore = Math.max(minRatio, Math.min(pairTotal - minRatio, drag.startBefore + delta));
      const nextAfter = Math.max(minRatio, pairTotal - nextBefore);
      setLayout((current) => ({ ...current, rightRatios: normalizeRightRatios({ ...current.rightRatios, [drag.before]: nextBefore, [drag.after]: nextAfter }, current.rightCollapsedModules) }));
    }
    function onPointerUp() { setDraggingRightSplit(undefined); }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => { window.removeEventListener("pointermove", onPointerMove); window.removeEventListener("pointerup", onPointerUp); };
  }, [draggingRightSplit, layout.rightCollapsedModules, layout.rightOrder]);

  const updateLayout = useCallback((patch: Partial<WorkspaceLayoutState>) => { setLayout((current) => ({ ...current, ...patch })); }, []);
  const toggleRightModule = useCallback((moduleId: RightModuleId) => {
    setLayout((current) => {
      const rightCollapsedModules = { ...current.rightCollapsedModules, [moduleId]: !current.rightCollapsedModules[moduleId] };
      return { ...current, rightCollapsedModules, rightRatios: normalizeRightRatios(current.rightRatios, rightCollapsedModules) };
    });
  }, []);
  const beginRightResize = useCallback((before: RightModuleId, after: RightModuleId, event: ReactPointerEvent) => {
    event.preventDefault();
    setDraggingRightSplit({ before, after, startY: event.clientY, startBefore: layout.rightRatios[before], startAfter: layout.rightRatios[after] });
  }, [layout.rightRatios]);
  const resizeRightByKeyboard = useCallback((before: RightModuleId, after: RightModuleId, delta: number) => {
    setLayout((current) => {
      const pairTotal = current.rightRatios[before] + current.rightRatios[after];
      const nextBefore = Math.max(5, Math.min(pairTotal - 5, current.rightRatios[before] + delta));
      return { ...current, rightRatios: normalizeRightRatios({ ...current.rightRatios, [before]: nextBefore, [after]: pairTotal - nextBefore }, current.rightCollapsedModules) };
    });
  }, []);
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

  return <>
    <ProjectNav project={project} />
    <div className="flex h-[calc(100vh-132px)] min-h-[360px] flex-col overflow-hidden bg-slate-50">
      <div className="grid min-h-0 flex-1 overflow-hidden" style={{ gridTemplateColumns: `${layout.leftWidth}px minmax(420px,1fr) ${rightColumn}` }}>
        <aside ref={leftSidebarRef} className="flex min-h-0 flex-col border-r border-slate-200 bg-white">
          {layout.unitLibraryCollapsed ? <CollapsedPanelButton label={labels.expandUnits} onClick={() => updateLayout({ unitLibraryCollapsed: false })} /> : <section className="flex min-h-[180px] flex-col overflow-hidden" style={layout.layersCollapsed ? { flex: 1 } : { flexBasis: `${layout.leftSplit}%` }}><div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5"><span className="text-xs font-bold text-slate-500">{labels.unitLibrary}</span><button type="button" onClick={() => updateLayout({ unitLibraryCollapsed: true })} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-100"><ChevronDown size={13} /> {labels.collapse}</button></div><div className="min-h-0 flex-1"><UnitLibrary project={project} /></div></section>}
          {!layout.unitLibraryCollapsed && !layout.layersCollapsed ? <button type="button" aria-label={labels.splitHandle} onPointerDown={(event) => { event.preventDefault(); setDraggingSplit(true); }} className={`flex h-3 shrink-0 cursor-row-resize items-center justify-center border-y border-slate-200 ${draggingSplit ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-400 hover:bg-blue-50 hover:text-blue-600"}`}><GripHorizontal size={14} /></button> : null}
          {layout.layersCollapsed ? <CollapsedPanelButton label={labels.expandLayers} onClick={() => updateLayout({ layersCollapsed: false })} /> : <section className="flex min-h-[160px] flex-1 flex-col overflow-hidden"><div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5"><span className="text-xs font-bold text-slate-500">{labels.layerControl}</span><button type="button" onClick={() => updateLayout({ layersCollapsed: true })} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-100"><ChevronDown size={13} /> {labels.collapse}</button></div><div className="min-h-0 flex-1 overflow-hidden"><LayerPanel project={project} /></div></section>}
        </aside>
        <section className="relative min-h-0 overflow-hidden bg-slate-100"><StudioToolbar project={project} onSave={onSave} onResetLayout={resetLayout} /><ViewportContainer project={project} /><SpaceUnitContextMenu project={project} /></section>
        <aside ref={rightRailRef} className="min-h-0 border-l border-slate-200 bg-white" data-testid="right-rail-container">
          {layout.rightCollapsed ? <button type="button" onClick={() => updateLayout({ rightCollapsed: false })} className="flex h-full w-full flex-col items-center justify-start gap-2 bg-slate-50 px-2 py-4 text-xs font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700"><PanelLeftOpen size={18} /><span className="[writing-mode:vertical-rl]">{labels.expandScore}</span></button> : <div className="flex h-full min-h-0 flex-col" data-testid="right-rail">
            {layout.rightOrder.map((moduleId, index) => {
              const collapsed = layout.rightCollapsedModules[moduleId];
              const nextId = layout.rightOrder[index + 1];
              const nextExpanded = nextId ? !layout.rightCollapsedModules[nextId] : false;
              const content = moduleId === "score" ? <ScoreDashboard project={project} /> : moduleId === "assistant" ? <DecisionAssistantPanel project={project} /> : <CandidateVersionPanel project={project} />;
              return <div key={moduleId} draggable onDragStart={() => setDraggingRightModule(moduleId)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropRightModule(moduleId, event)} data-testid={`right-rail-module-${moduleId}`} className="relative flex min-h-0 flex-col border-b border-slate-200" style={collapsed ? { flex: "0 0 auto" } : { flexGrow: layout.rightRatios[moduleId], flexBasis: 0 }}>
                <div className="flex shrink-0 items-center gap-1 border-b border-slate-100 bg-white px-2 py-1.5"><GripVertical size={13} className="cursor-grab text-slate-400" /><span data-testid={moduleId === "versions" ? "workspace-versions-tab" : undefined} className="min-w-0 flex-1 truncate text-xs font-bold text-slate-600">{rightModuleTitle(moduleId)}</span><button type="button" data-testid={"right-rail-move-up-" + moduleId} aria-label={labels.moveUp} disabled={index === 0} onClick={() => reorderRightModule(moduleId, -1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={12} /></button><button type="button" data-testid={"right-rail-move-down-" + moduleId} aria-label={labels.moveDown} disabled={index === layout.rightOrder.length - 1} onClick={() => reorderRightModule(moduleId, 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={12} /></button><button type="button" data-testid={"right-rail-toggle-" + moduleId} aria-label={collapsed ? labels.expandModule : labels.collapseModule} onClick={() => toggleRightModule(moduleId)} className="rounded p-1 text-slate-400 hover:bg-slate-100">{collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button></div>
                {!collapsed ? <div className="min-h-0 flex-1 overflow-y-auto" style={{ minHeight: 96 }}>{content}</div> : null}
                {nextId && nextExpanded && !collapsed ? <button type="button" tabIndex={0} aria-label={labels.resize} data-testid={`right-rail-resize-${moduleId}-${nextId}`} onPointerDown={(event) => beginRightResize(moduleId, nextId, event)} onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); resizeRightByKeyboard(moduleId, nextId, event.key === "ArrowUp" ? 2 : -2); } }} className="absolute -bottom-1.5 left-0 z-20 flex h-3 w-full cursor-row-resize items-center justify-center text-slate-300 focus:bg-blue-50 focus:text-blue-600 hover:bg-blue-50 hover:text-blue-600"><GripHorizontal size={14} /></button> : null}
              </div>;
            })}
          </div>}
        </aside>
      </div>
    </div>
  </>;
}
