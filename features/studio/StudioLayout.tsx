"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, GripHorizontal, PanelLeftOpen, PanelRightClose } from "lucide-react";
import type { Project, ViewMode } from "@/domain/types";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { SpaceUnitContextMenu } from "./ContextMenu/SpaceUnitContextMenu";
import { LayerPanel } from "./Layers/LayerPanel";
import { ScoreDashboard } from "./ScoreDashboard/ScoreDashboard";
import { StudioToolbar } from "./Toolbar/StudioToolbar";
import { UnitLibrary } from "./UnitLibrary/UnitLibrary";
import { ViewportContainer } from "./Viewport/ViewportContainer";
import { useStudioStore } from "./studio-store";

type WorkspaceLayoutState = {
  leftWidth: number;
  leftSplit: number;
  unitLibraryCollapsed: boolean;
  layersCollapsed: boolean;
  rightCollapsed: boolean;
  viewMode: ViewMode;
};

const defaultWorkspaceLayout: WorkspaceLayoutState = {
  leftWidth: 320,
  leftSplit: 60,
  unitLibraryCollapsed: false,
  layersCollapsed: false,
  rightCollapsed: false,
  viewMode: "2d"
};

function layoutStorageKey(projectId: string) {
  return `cospace.studio.layout.${projectId}`;
}

function readStoredLayout(projectId: string): WorkspaceLayoutState {
  if (typeof window === "undefined") return defaultWorkspaceLayout;
  try {
    const raw = window.localStorage.getItem(layoutStorageKey(projectId));
    if (!raw) return defaultWorkspaceLayout;
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutState>;
    return {
      leftWidth: typeof parsed.leftWidth === "number" ? Math.max(280, Math.min(380, parsed.leftWidth)) : defaultWorkspaceLayout.leftWidth,
      leftSplit: typeof parsed.leftSplit === "number" ? Math.max(35, Math.min(75, parsed.leftSplit)) : defaultWorkspaceLayout.leftSplit,
      unitLibraryCollapsed: Boolean(parsed.unitLibraryCollapsed),
      layersCollapsed: Boolean(parsed.layersCollapsed),
      rightCollapsed: Boolean(parsed.rightCollapsed),
      viewMode: parsed.viewMode === "2d" || parsed.viewMode === "3d" || parsed.viewMode === "axonometric" || parsed.viewMode === "split" ? parsed.viewMode : defaultWorkspaceLayout.viewMode
    };
  } catch {
    return defaultWorkspaceLayout;
  }
}

function CollapsedPanelButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700">
      <span>{label}</span>
      <ChevronRight size={14} />
    </button>
  );
}

export function StudioLayout({
  project,
  onSave,
  onRestoreDefault
}: {
  project: Project;
  onSave: () => void;
  onRestoreDefault: () => void;
}) {
  const { locale } = useLocale();
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);
  const viewMode = useStudioStore((state) => state.viewMode);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const resetViewportScale = useStudioStore((state) => state.resetViewportScale);
  const [layout, setLayout] = useState<WorkspaceLayoutState>(defaultWorkspaceLayout);
  const [hydrated, setHydrated] = useState(false);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const leftSidebarRef = useRef<HTMLElement>(null);

  const labels = {
    expandUnits: locale === "zh" ? "展开空间单元库" : "Expand units",
    unitLibrary: locale === "zh" ? "空间单元库" : "Space units",
    collapse: locale === "zh" ? "收起" : "Collapse",
    splitHandle: locale === "zh" ? "调整空间单元库和图层控制高度" : "Resize unit library and layer control",
    expandLayers: locale === "zh" ? "展开图层控制" : "Expand layers",
    layerControl: locale === "zh" ? "图层控制" : "Layers",
    expandScore: locale === "zh" ? "展开评分" : "Expand score",
    scorePanel: locale === "zh" ? "评分与分析" : "Score"
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        selectPlacedUnit(undefined);
        selectSpaceUnit(undefined);
        setContextMenu({ visible: false });
      }
      if (event.key === "Delete") {
        deleteSelectedSpaceUnit(project);
      }
      if (event.key.toLowerCase() === "r") {
        rotateSelectedSpaceUnit(project);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteSelectedSpaceUnit, project, rotateSelectedSpaceUnit, selectPlacedUnit, selectSpaceUnit, setContextMenu]);

  useEffect(() => {
    const stored = readStoredLayout(project.id);
    setLayout(stored);
    setViewMode(stored.viewMode);
    setHydrated(true);
  }, [project.id, setViewMode]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const nextLayout = { ...layout, viewMode };
    window.localStorage.setItem(layoutStorageKey(project.id), JSON.stringify(nextLayout));
  }, [hydrated, layout, project.id, viewMode]);

  useEffect(() => {
    if (!draggingSplit) return;
    function onPointerMove(event: PointerEvent) {
      const rect = leftSidebarRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const nextSplit = ((event.clientY - rect.top) / rect.height) * 100;
      setLayout((current) => ({ ...current, leftSplit: Math.max(35, Math.min(75, nextSplit)) }));
    }
    function onPointerUp() {
      setDraggingSplit(false);
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [draggingSplit]);

  const updateLayout = useCallback((patch: Partial<WorkspaceLayoutState>) => {
    setLayout((current) => ({ ...current, ...patch }));
  }, []);

  const resetLayout = useCallback(() => {
    setLayout(defaultWorkspaceLayout);
    setViewMode(defaultWorkspaceLayout.viewMode);
    resetViewportScale();
    if (typeof window !== "undefined") {
      window.localStorage.setItem(layoutStorageKey(project.id), JSON.stringify(defaultWorkspaceLayout));
    }
    onRestoreDefault();
  }, [onRestoreDefault, project.id, resetViewportScale, setViewMode]);

  const leftColumn = `${layout.leftWidth}px`;
  const rightColumn = layout.rightCollapsed ? "44px" : "340px";

  return (
    <>
      <ProjectNav project={project} />
      <div className="flex h-[calc(100vh-132px)] min-h-[540px] flex-col overflow-hidden bg-slate-50">
        <div className="grid min-h-0 flex-1 overflow-hidden" style={{ gridTemplateColumns: `${leftColumn} minmax(420px,1fr) ${rightColumn}` }}>
          <aside ref={leftSidebarRef} className="flex min-h-0 flex-col border-r border-slate-200 bg-white">
            {layout.unitLibraryCollapsed ? (
              <CollapsedPanelButton label={labels.expandUnits} onClick={() => updateLayout({ unitLibraryCollapsed: false })} />
            ) : (
              <section className="flex min-h-[180px] flex-col overflow-hidden" style={layout.layersCollapsed ? { flex: 1 } : { flexBasis: `${layout.leftSplit}%` }}>
                <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5">
                  <span className="text-xs font-bold text-slate-500">{labels.unitLibrary}</span>
                  <button type="button" onClick={() => updateLayout({ unitLibraryCollapsed: true })} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-100">
                    <ChevronDown size={13} /> {labels.collapse}
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <UnitLibrary project={project} />
                </div>
              </section>
            )}

            {!layout.unitLibraryCollapsed && !layout.layersCollapsed ? (
              <button
                type="button"
                aria-label={labels.splitHandle}
                onPointerDown={(event) => {
                  event.preventDefault();
                  setDraggingSplit(true);
                }}
                className={`flex h-3 shrink-0 cursor-row-resize items-center justify-center border-y border-slate-200 ${draggingSplit ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-400 hover:bg-blue-50 hover:text-blue-600"}`}
              >
                <GripHorizontal size={14} />
              </button>
            ) : null}

            {layout.layersCollapsed ? (
              <CollapsedPanelButton label={labels.expandLayers} onClick={() => updateLayout({ layersCollapsed: false })} />
            ) : (
              <section className="flex min-h-[160px] flex-1 flex-col overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5">
                  <span className="text-xs font-bold text-slate-500">{labels.layerControl}</span>
                  <button type="button" onClick={() => updateLayout({ layersCollapsed: true })} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-100">
                    <ChevronDown size={13} /> {labels.collapse}
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">
                  <LayerPanel project={project} />
                </div>
              </section>
            )}
          </aside>

          <section className="relative min-h-0 overflow-hidden bg-slate-100">
            <StudioToolbar onSave={onSave} onResetLayout={resetLayout} />
            <ViewportContainer project={project} />
            <SpaceUnitContextMenu project={project} />
          </section>

          <aside className="min-h-0 border-l border-slate-200 bg-white">
            {layout.rightCollapsed ? (
              <button type="button" onClick={() => updateLayout({ rightCollapsed: false })} className="flex h-full w-full flex-col items-center justify-start gap-2 bg-slate-50 px-2 py-4 text-xs font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700">
                <PanelLeftOpen size={18} />
                <span className="[writing-mode:vertical-rl]">{labels.expandScore}</span>
              </button>
            ) : (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex items-center justify-between border-b border-slate-200 px-3 py-1.5">
                  <span className="text-xs font-bold text-slate-500">{labels.scorePanel}</span>
                  <button type="button" onClick={() => updateLayout({ rightCollapsed: true })} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-100">
                    <PanelRightClose size={13} /> {labels.collapse}
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <ScoreDashboard project={project} />
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </>
  );
}
