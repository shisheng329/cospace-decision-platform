"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { PlacementStatus, Project } from "@/domain/types";
import { Lock } from "lucide-react";
import { getPlacedCells, getRotatedFootprintCells, validatePlacement } from "@/engines/geometry-engine";
import { resolveGridSurface } from "@/engines/grid-surface-engine";
import { getCandidatePreview, isActiveCandidate } from "@/engines/candidate-layout-engine";
import { getPlacementDisplayCode, getPlacementLabelCell } from "@/engines/placement-code-engine";
import { headingToWorldVector } from "@/engines/visibility-analysis-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { formatUnitHeight, getUnitDisplayColor } from "../unit-presentation";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import { getAnalysisColorScale } from "../analysis-color-scale";

const dragThresholdPx = 4;
const statusText: Record<PlacementStatus | "idle", { zh: string; en: string }> = {
  idle: { zh: "白色为空地，灰色道路不可放置", en: "Use open ground, avoid roads" },
  valid: { zh: "可以放在这里，点击确认", en: "Placeable, click to place" },
  out_of_boundary: { zh: "超出边界，不能放置", en: "Out of boundary, cannot place" },
  blocked: { zh: "这里不能放置，试试旁边的空地", en: "Blocked cell, cannot place" },
  collision: { zh: "与已有单元重叠，换一处空地", en: "Conflict, cannot place" },
  invalid_by_rule: { zh: "不符合项目规则，不能放置", en: "Invalid by rule, cannot place" }
};
const statusClass = { idle: "bg-slate-100 text-slate-500", placing: "bg-blue-50 text-blue-700", valid: "bg-emerald-50 text-emerald-700", conflict: "bg-rose-50 text-rose-700 ring-1 ring-rose-100" };
type DragRef = { placedId: string; startX: number; startY: number; offsetRow: number; offsetCol: number; dragging: boolean };
type DragDraft = { placedId: string; row: number; col: number; status: PlacementStatus };

export function Viewport2D({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const canvasInteractionMode = useStudioStore((state) => state.canvasInteractionMode);
  const hoveredCandidateOperationId = useStudioStore((state) => state.hoveredCandidateOperationId);
  const focusedCandidateOptionId = useStudioStore((state) => state.focusedCandidateOptionId);
  const viewportScale = useStudioStore((state) => state.viewportScale);
  const activeAnalysisLayer = useStudioStore((state) => state.activeAnalysisLayer);
  const analysisOpacity = useStudioStore((state) => state.analysisOpacity);
  const analysisAuxiliary = useStudioStore((state) => state.analysisAuxiliary);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const visibilityProbe = useStudioStore((state) => state.visibilityProbe);
  const visibilityProbeDraft = useStudioStore((state) => state.visibilityProbeDraft);
  const visibilityProbeMode = useStudioStore((state) => state.visibilityProbeMode);
  const visibilityPreviewResult = useStudioStore((state) => state.visibilityPreviewResult);
  const candidate = useStudioStore((state) => state.candidate);
  const candidatePreviewOpen = useStudioStore((state) => state.candidatePreviewOpen);
  const setViewportScale = useStudioStore((state) => state.setViewportScale);
  const toggleAnalysisAuxiliary = useStudioStore((state) => state.toggleAnalysisAuxiliary);
  const placeSpaceUnit = useStudioStore((state) => state.placeSpaceUnit);
  const movePlacedSpaceUnit = useStudioStore((state) => state.movePlacedSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);
  const selectProbeCell = useStudioStore((state) => state.selectVisibilityProbeCell);
  const updateProbeDraft = useStudioStore((state) => state.updateVisibilityProbeDraft);
  const moveProbeDraft = useStudioStore((state) => state.moveVisibilityProbeDraft);
  const editProbe = useStudioStore((state) => state.editVisibilityProbe);
  const setHoveredCandidateOperationId = useStudioStore((state) => state.setHoveredCandidateOperationId);
  const exitCandidatePreview = useStudioStore((state) => state.exitCandidatePreview);
  const resetToken = useStudioStore((state) => state.viewportResetToken);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [cellPx, setCellPx] = useState(34);
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // Fit the grid between its status line and the controls, without changing site coordinates.
      const fit = Math.min((width - 24) / project.grid.cols, (height - 126) / project.grid.rows);
      setCellPx(Math.max(17, Math.min(44, Math.floor(fit))));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [project.grid.cols, project.grid.rows]);
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined);
  const dragRef = useRef<DragRef | undefined>(undefined);
  const suppressClickRef = useRef(false);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number }>();
  const [dragDraft, setDragDraft] = useState<DragDraft>();
  const [panning, setPanning] = useState(false);
  const [headingDragging, setHeadingDragging] = useState(false);
  const [probePositionDragging, setProbePositionDragging] = useState(false);
  const probeDragRef = useRef<"position" | "heading">(undefined);
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0;
      scrollRef.current.scrollTop = 0;
    }
  }, [resetToken]);

  // Candidate review is read-only while an active preview exists. If either
  // side of that lifecycle disappears, leave through the centralized action
  // so the canvas cannot remain stuck in a stale review mode.
  useEffect(() => {
    if (canvasInteractionMode === "candidate_review" && (!candidatePreviewOpen || !isActiveCandidate(candidate))) {
      exitCandidatePreview();
    }
  }, [candidate, candidatePreviewOpen, canvasInteractionMode, exitCandidatePreview]);
  const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
  const previewPlacement = canvasInteractionMode === "place_unit" && selectedUnit && hoverCell && !dragDraft ? { id: "__preview", row: hoverCell.row, col: hoverCell.col, rotationDeg: 0 } : undefined;
  const previewStatus = selectedUnit && previewPlacement ? validatePlacement(project, placedUnits, selectedUnit, previewPlacement) : undefined;
  const previewCells = selectedUnit ? getRotatedFootprintCells(selectedUnit, 0) : [];

  const surfaceByCell = useMemo(() => new Map(resolveGridSurface(project).map((cell) => [`${cell.row}:${cell.col}`, cell])), [project]);

  const occupiedByCell = useMemo(() => {
    const map = new Map<string, string>();
    placedUnits.forEach((placed) => {
      const unit = getUnitByPlacement(project, placed);
      if (unit) getPlacedCells(unit, placed).forEach((cell) => map.set(`${cell.row}:${cell.col}`, placed.id));
    });
    return map;
  }, [placedUnits, project]);
  const activeResult = environmentLayers.find((layer) => layer.layerId === activeAnalysisLayer);
  const activeColorScale = activeAnalysisLayer ? getAnalysisColorScale(project, activeAnalysisLayer) : undefined;
  const scalarResult = activeResult?.kind === "scalar-grid" ? activeResult : undefined;
  const windResult = activeResult?.kind === "vector-grid" ? activeResult : undefined;
  const visibilityResult = activeResult?.kind === "visibility-analysis" ? activeResult : undefined;
  const visibilityPreview = visibilityPreviewResult?.kind === "visibility-analysis" ? visibilityPreviewResult : undefined;
  const renderedVisibilityResult = visibilityProbeDraft ? visibilityPreview : visibilityResult;
  const probeDisplay = visibilityProbeDraft ?? renderedVisibilityResult?.probe ?? visibilityProbe;
  const candidatePreview = useMemo(() => candidate && candidatePreviewOpen ? getCandidatePreview(candidate, focusedCandidateOptionId) : [], [candidate, candidatePreviewOpen, focusedCandidateOptionId]);
  const candidateLinks = useMemo(() => candidatePreview.flatMap((preview) => {
    if (preview.kind !== "move" || preview.phase !== "before") return [];
    const target = candidatePreview.find((item) => item.operationId === preview.operationId && item.phase === "after");
    return target ? [{ operationId: preview.operationId, from: preview.placement, to: target.placement }] : [];
  }), [candidatePreview]);
  const dragUnit = dragDraft ? getUnitByPlacement(project, placedUnits.find((placed) => placed.id === dragDraft.placedId) ?? { id: "", spaceUnitId: "", row: 0, col: 0, rotationDeg: 0 }) : undefined;
  const dragCells = dragUnit && dragDraft ? getRotatedFootprintCells(dragUnit, placedUnits.find((placed) => placed.id === dragDraft.placedId)?.rotationDeg ?? 0) : [];
  const analysisActive = Boolean(activeAnalysisLayer && activeResult);

  function getCellFromPointer(clientX: number, clientY: number) {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return undefined;
    const col = Math.floor((clientX - rect.left) / (rect.width / project.grid.cols));
    const row = Math.floor((clientY - rect.top) / (rect.height / project.grid.rows));
    return row >= 0 && row < project.grid.rows && col >= 0 && col < project.grid.cols ? { row, col } : undefined;
  }
  function updateHoverFromPointer(clientX: number, clientY: number) { setHoverCell(getCellFromPointer(clientX, clientY)); }
  function onCellClick(row: number, col: number) {
    if (canvasInteractionMode === "candidate_review") return;
    if (canvasInteractionMode === "visibility_probe_create" && visibilityProbeMode === "selecting") {
      selectProbeCell(project, row, col);
      return;
    }
    if (canvasInteractionMode === "place_unit" && selectedSpaceUnitId) { const status = placeSpaceUnit(project, row, col); setHoverCell(status === "valid" ? undefined : { row, col }); return; }
    if (activeAnalysisLayer) setHoverCell({ row, col });
    selectPlacedUnit(occupiedByCell.get(`${row}:${col}`));
  }
  function onMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.button !== 1 || !scrollRef.current) return;
    event.preventDefault();
    panRef.current = { x: event.clientX, y: event.clientY, left: scrollRef.current.scrollLeft, top: scrollRef.current.scrollTop };
    setPanning(true);
  }
  function onPlacedMouseDown(event: ReactMouseEvent<HTMLButtonElement>, placedId: string, cell: { row: number; col: number }) {
    if (event.button !== 0) return;
    if (canvasInteractionMode === "candidate_review") { event.stopPropagation(); return; }
    const placed = placedUnits.find((item) => item.id === placedId);
    if (!placed) return;
    event.stopPropagation();
    selectPlacedUnit(placedId);
    if (placed.locked || canvasInteractionMode !== "select") return;
    dragRef.current = { placedId, startX: event.clientX, startY: event.clientY, offsetRow: cell.row - placed.row, offsetCol: cell.col - placed.col, dragging: false };
  }
  function finishProbePointerDrag() {
    probeDragRef.current = undefined;
    setHeadingDragging(false);
    setProbePositionDragging(false);
  }

  function updateProbePointer(clientX: number, clientY: number) {
    const kind = probeDragRef.current;
    if (!kind || !visibilityProbeDraft) return;
    if (kind === "position") {
      const cell = getCellFromPointer(clientX, clientY);
      if (cell) moveProbeDraft(project, cell.row, cell.col);
      return;
    }
    updateHeading(clientX, clientY);
  }

  function onProbePointerDown(kind: "position" | "heading", event: ReactPointerEvent<HTMLButtonElement>) {
    if (visibilityProbeMode !== "editing" || !visibilityProbeDraft) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    probeDragRef.current = kind;
    setProbePositionDragging(kind === "position");
    setHeadingDragging(kind === "heading");
  }

  function onProbePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!probeDragRef.current) return;
    event.preventDefault();
    updateProbePointer(event.clientX, event.clientY);
  }

  function updateHeading(clientX: number, clientY: number) {
    if (!headingDragging || !visibilityProbeDraft || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const originX = rect.left + (visibilityProbeDraft.col + 0.5) * rect.width / project.grid.cols;
    const originY = rect.top + (visibilityProbeDraft.row + 0.5) * rect.height / project.grid.rows;
    const headingDeg = ((Math.atan2(clientX - originX, -(clientY - originY)) * 180 / Math.PI) % 360 + 360) % 360;
    updateProbeDraft(project, { headingDeg });
  }
  function onMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
    updateHoverFromPointer(event.clientX, event.clientY);
    if (headingDragging) { event.preventDefault(); updateHeading(event.clientX, event.clientY); return; }
    const drag = dragRef.current;
    if (drag) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      const cell = getCellFromPointer(event.clientX, event.clientY);
      if (cell && distance > dragThresholdPx) {
        event.preventDefault();
        drag.dragging = true;
        const current = placedUnits.find((placed) => placed.id === drag.placedId);
        const unit = getUnitByPlacement(project, current ?? { id: "", spaceUnitId: "", row: 0, col: 0, rotationDeg: 0 });
        if (current && unit) {
          const draft = { ...current, row: cell.row - drag.offsetRow, col: cell.col - drag.offsetCol };
          setDragDraft({ placedId: drag.placedId, row: draft.row, col: draft.col, status: validatePlacement(project, placedUnits, unit, draft) });
        }
      }
      return;
    }
    if (!panning || !panRef.current || !scrollRef.current) return;
    event.preventDefault();
    scrollRef.current.scrollLeft = panRef.current.left - (event.clientX - panRef.current.x);
    scrollRef.current.scrollTop = panRef.current.top - (event.clientY - panRef.current.y);
  }
  function stopDragOrPan() {
    const drag = dragRef.current;
    if (drag?.dragging && dragDraft) {
      suppressClickRef.current = true;
      if (dragDraft.status === "valid") movePlacedSpaceUnit(project, dragDraft.placedId, dragDraft.row, dragDraft.col);
    }
    dragRef.current = undefined;
    setDragDraft(undefined);
    panRef.current = undefined;
    setPanning(false);
    setHeadingDragging(false);
  }

  const layerHint = activeAnalysisLayer === "sunlight"
    ? (locale === "zh" ? "越红，日照时间越长（估算）" : "Redder areas get more sunlight (estimate)")
    : activeAnalysisLayer === "wind"
      ? (locale === "zh" ? "蓝色越深，风力越强（估算）" : "Deeper blue means stronger wind (estimate)")
      : activeAnalysisLayer === "green-ratio"
        ? (locale === "zh" ? "绿色越深，绿化占比越高" : "Darker green means more greenery")
        : activeAnalysisLayer === "visibility"
          ? (locale === "zh" ? "绿色可见，红色受遮挡" : "Green is visible, red is blocked")
          : undefined;
  const statusLabel = activeAnalysisLayer === "visibility" && visibilityProbeMode === "selecting"
    ? (locale === "zh" ? "视点选择：点击合法空白网格" : "Probe placement: click a legal empty cell")
    : activeAnalysisLayer === "visibility" && visibilityProbeMode === "editing"
      ? (locale === "zh" ? "视点编辑：拖动箭头并确认" : "Probe editing: drag the arrow and confirm")
      : dragDraft ? t(statusText[dragDraft.status]) : selectedUnit ? previewStatus ? t(statusText[previewStatus]) : locale === "zh" ? `占 ${previewCells.length} 格，点空地放置` : `Needs ${previewCells.length} open cells` : layerHint ?? t(statusText.idle);
  const statusPillClass = activeAnalysisLayer === "visibility" && visibilityProbeMode !== "idle" ? statusClass.placing : dragDraft ? dragDraft.status === "valid" ? statusClass.valid : statusClass.conflict : previewStatus === "valid" ? statusClass.valid : previewStatus ? statusClass.conflict : selectedUnit ? statusClass.placing : statusClass.idle;
  const probeOrigin = probeDisplay ? { x: (probeDisplay.col + 0.5) * cellPx, y: (probeDisplay.row + 0.5) * cellPx } : undefined;
  const probeDirection = probeDisplay ? headingToWorldVector(probeDisplay.headingDeg) : undefined;
  const handleLengthPx = probeDisplay ? Math.min(probeDisplay.maxDistanceM / project.grid.cellSizeM * cellPx, cellPx * 3) : 0;
  const probeHandle = probeOrigin && probeDirection ? { x: probeOrigin.x + probeDirection.x * handleLengthPx, y: probeOrigin.y + probeDirection.z * handleLengthPx } : undefined;

  useEffect(() => {
    const clearProbeDrag = () => { probeDragRef.current = undefined; setHeadingDragging(false); setProbePositionDragging(false); };
    window.addEventListener("blur", clearProbeDrag);
    return () => { window.removeEventListener("blur", clearProbeDrag); clearProbeDrag(); };
  }, []);

  const analysisLayerName = activeAnalysisLayer === "green-ratio" ? (locale === "zh" ? "绿化率" : "Green ratio") : activeAnalysisLayer === "sunlight" ? (locale === "zh" ? "日照" : "Sunlight") : activeAnalysisLayer === "wind" ? (locale === "zh" ? "相对风强" : "Normalized wind strength") : activeAnalysisLayer === "visibility" ? (locale === "zh" ? "可见性" : "Visibility") : "";
  const formatLegendValue = (value: number) => activeAnalysisLayer === "green-ratio" ? `${value}%` : activeAnalysisLayer === "sunlight" ? (locale === "zh" ? `${value} 小时` : `${value} hours`) : String(value);
  const visibilityLabel = (label: string) => locale === "zh" ? ({ blocked: "受遮挡", partial: "部分可见", visible: "可见" }[label] ?? label) : ({ blocked: "Obstructed", partial: "Partly visible", visible: "Visible" }[label] ?? label);

  const atCursor = (cell: { row: number; col: number }) => cell.row === hoverCell?.row && cell.col === hoverCell.col;
  const strength = hoverCell && (scalarResult?.cells.find(atCursor)?.value ?? windResult?.cells.find(atCursor)?.magnitude);
  const visibility = hoverCell && renderedVisibilityResult?.cells.find(atCursor)?.classification;
  const exceedsScale = strength != null && activeColorScale && strength > activeColorScale.domain[1];
  const reading = strength != null
    ? formatLegendValue(Number(strength.toFixed(2))) + (exceedsScale ? (locale === "zh" ? "（超出色标）" : " (above scale)") : "")
    : visibility ? visibilityLabel(visibility) : undefined;
  const noReading = hoverCell
    ? (locale === "zh" ? "此处暂无结果" : "No result here")
    : (locale === "zh" ? "指向网格查看结果" : "Point at a cell");

  return (
    <div ref={scrollRef} className={`studio-scroll relative h-full overflow-auto p-2 lg:overscroll-contain ${panning || dragDraft || headingDragging || probePositionDragging ? "cursor-grabbing" : "cursor-default"}`} onWheel={(event) => { event.preventDefault(); event.stopPropagation(); setViewportScale(viewportScale - event.deltaY * 0.001); }} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onPointerMove={onProbePointerMove} onPointerUp={finishProbePointerDrag} onPointerCancel={finishProbePointerDrag} onLostPointerCapture={finishProbePointerDrag} onMouseUp={stopDragOrPan} onMouseLeave={() => { setHoverCell(undefined); stopDragOrPan(); finishProbePointerDrag(); }} style={{ touchAction: visibilityProbeMode === "editing" ? "none" : "auto" }}>
      <div data-testid="canvas-overlay-stack" className="absolute bottom-1.5 left-2 z-40 flex w-20 flex-col gap-1.5">
        {activeColorScale ? <div data-testid="analysis-legend" className="studio-legend rounded-md border border-slate-200 bg-white/95 p-1.5 text-[10px] shadow-sm"><div className="mb-1.5 font-bold text-slate-700">{analysisLayerName}</div>{activeColorScale.discrete ? <div className="flex flex-col gap-1">{activeColorScale.stops.slice().reverse().map((stop) => <span key={stop.label} className="inline-flex items-center gap-1 text-[9px] text-slate-600"><i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: stop.color }} />{visibilityLabel(stop.label)}</span>)}</div> : <div className="flex h-24 gap-1.5"><div className="w-3 shrink-0 rounded-full" style={{ background: `linear-gradient(to top, ${activeColorScale.stops.map((stop) => stop.color).join(", ")})` }} /><div className="flex min-w-0 flex-col justify-between text-[9px] text-slate-500"><span>{scalarResult?.max != null && scalarResult.max > activeColorScale.domain[1] ? "≥" : ""}{formatLegendValue(activeColorScale.domain[1])}</span><span>{formatLegendValue(activeColorScale.domain[0])}</span></div></div>}</div> : null}
        <div data-testid="canvas-display-controls" className="flex flex-col rounded-md border border-slate-200 bg-white p-1 text-[11px] leading-[14px] shadow-sm">{(["grid", "unitOutlines", "unitNames"] as const).map((key) => <button key={key} type="button" aria-pressed={analysisAuxiliary[key]} onClick={() => toggleAnalysisAuxiliary(project, key)} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-left font-medium ${analysisAuxiliary[key] ? "bg-blue-50 text-blue-700" : "text-slate-500"}`}>{{ grid: locale === "zh" ? "网格" : "Grid", unitOutlines: locale === "zh" ? "单元轮廓" : "Outlines", unitNames: locale === "zh" ? "单元代号" : "Codes" }[key]}</button>)}</div>
      </div>
      <div className="studio-sheet mx-auto min-w-[min(100%,330px)] rounded-sm border border-slate-300 bg-white p-2 shadow-sm" style={{ width: project.grid.cols * cellPx * viewportScale + 22 }}>
        <div className="studio-status mb-2 flex min-h-6 items-center justify-between gap-1 text-xs text-slate-500">
          <span className="studio-size font-medium text-slate-700">{project.site.widthM} m × {project.site.heightM} m</span>
          {hoverCell ? <span className="studio-position">{locale === "zh" ? `第 ${hoverCell.row + 1} 行 · 第 ${hoverCell.col + 1} 列` : `Row ${hoverCell.row + 1} · Column ${hoverCell.col + 1}`}</span> : null}
          <span role="status" className={`rounded px-2 py-1 font-medium ${statusPillClass}`}>{statusLabel}</span>
        </div>
        <div ref={gridRef} data-testid="studio-2d-grid" className="relative grid overflow-hidden border border-slate-300 bg-slate-50" onMouseMove={(event) => updateHoverFromPointer(event.clientX, event.clientY)} style={{ zoom: viewportScale, width: "max-content", marginInline: "auto", gridTemplateColumns: `repeat(${project.grid.cols}, ${cellPx}px)`, gridTemplateRows: `repeat(${project.grid.rows}, ${cellPx}px)` }}>
          {Array.from({ length: project.grid.rows * project.grid.cols }).map((_, index) => {
            const row = Math.floor(index / project.grid.cols); const col = index % project.grid.cols;
            const blocked = project.grid.blockedCells.some((cell) => cell.row === row && cell.col === col);
            const isRoad = surfaceByCell.get(`${row}:${col}`)?.surface === "road";
            return <button key={`${row}-${col}`} type="button" onClick={() => onCellClick(row, col)} onContextMenu={(event) => { event.preventDefault(); if (canvasInteractionMode === "candidate_review") return; const placedId = occupiedByCell.get(`${row}:${col}`); if (placedId) selectPlacedUnit(placedId); setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId, cell: { row, col } }); }} className={`group relative z-0 text-[10px] focus-visible:z-[1] focus-visible:-outline-offset-2 ${analysisAuxiliary.grid ? "border-b border-r border-slate-200" : "border-b border-r border-transparent"} ${isRoad ? "bg-[#e7e7e2] text-slate-600" : blocked ? "studio-restricted text-slate-600" : activeAnalysisLayer === "visibility" && visibilityProbeMode === "selecting" ? "bg-white hover:bg-violet-100" : "bg-white hover:bg-blue-100"}`} style={{ width: cellPx, height: cellPx }}>{project.grid.showCellLabels && analysisAuxiliary.grid ? <span className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">{row + 1}-{col + 1}</span> : <span className="sr-only">{row + 1}-{col + 1}</span>}</button>;
          })}

          {placedUnits.flatMap((placed) => { const unit = getUnitByPlacement(project, placed); if (!unit) return []; const color = getUnitDisplayColor(unit); return getPlacedCells(unit, placed).map((cell) => <div key={`fill-${placed.id}-${cell.row}-${cell.col}`} data-testid="space-unit-fill" className="pointer-events-none absolute z-[4]" style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: color, opacity: analysisActive ? 0.12 : 1 }} />); })}

          {scalarResult?.cells.map((cell) => { const n = activeColorScale?.normalize(cell.value) ?? 0.5; return <div key={`scalar-${cell.row}-${cell.col}`} data-analysis-cell={scalarResult.layerId} data-analysis-value={String(cell.value)} data-analysis-has-value="true" className="pointer-events-none absolute z-[5]" style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: activeColorScale?.colorFor(cell.value) ?? "transparent", opacity: 0.18 + n * analysisOpacity * 0.82 }} title={`${scalarResult.layerId}: ${Number(cell.value.toFixed(2))} ${scalarResult.unit}`} />; })}
          {windResult?.cells.map((cell) => { const n = activeColorScale?.normalize(cell.magnitude) ?? 0; const showArrow = cell.row % 2 === 0 && cell.col % 2 === 0; return <div key={`wind-${cell.row}-${cell.col}`} data-analysis-cell="wind" data-analysis-value={String(cell.magnitude)} data-analysis-has-value="true" className="pointer-events-none absolute z-[6] flex items-center justify-center" style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: activeColorScale?.colorFor(cell.magnitude) ?? "transparent", opacity: 0.12 + n * analysisOpacity * 0.6 }} title={`relative wind ${Number(cell.magnitude.toFixed(2))} @ ${Number(cell.directionDeg.toFixed(0))}°`}>{showArrow ? <span data-testid="wind-vector-arrow" className="text-base font-black text-sky-950" style={{ transform: `rotate(${cell.directionDeg}deg) scale(${0.65 + n * 0.55})` }}>↑</span> : null}</div>; })}
          {renderedVisibilityResult?.cells.map((cell) => <div key={`visibility-cell-${cell.row}-${cell.col}`} data-visibility-class={cell.classification} className="pointer-events-none absolute z-[5]" style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: activeColorScale?.colorFor(cell.classification) ?? "transparent", opacity: analysisOpacity * 0.55 }} />)}
          {renderedVisibilityResult && probeOrigin ? <svg data-testid="visibility-fan" className="pointer-events-none absolute inset-0 z-[7]" width={project.grid.cols * cellPx} height={project.grid.rows * cellPx} viewBox={`0 0 ${project.grid.cols * cellPx} ${project.grid.rows * cellPx}`}>{renderedVisibilityResult.rays.slice(0, -1).map((ray, index) => { const next = renderedVisibilityResult.rays[index + 1]; const points = `${probeOrigin.x},${probeOrigin.y} ${ray.end.x / project.grid.cellSizeM * cellPx},${ray.end.z / project.grid.cellSizeM * cellPx} ${next.end.x / project.grid.cellSizeM * cellPx},${next.end.z / project.grid.cellSizeM * cellPx}`; const tone = ray.classification === "visible" ? "#10b981" : ray.classification === "partial" ? "#f59e0b" : "#f43f5e"; return <polygon key={`fan-${ray.headingDeg}-${index}`} points={points} fill={tone} fillOpacity={analysisOpacity * 0.45} stroke={tone} strokeOpacity="0.55" strokeWidth="0.5" />; })}</svg> : null}

          {placedUnits.flatMap((placed) => { const unit = getUnitByPlacement(project, placed); if (!unit) return []; const isDragging = dragDraft?.placedId === placed.id; const dominantBlocker = renderedVisibilityResult?.dominantBlockingPlacementId === placed.id; return getPlacedCells(unit, placed).map((cell, index) => <button key={`${placed.id}-${cell.row}-${cell.col}`} type="button" aria-label={`${t(unit.name)}${placed.locked ? (locale === "zh" ? "（已锁定）" : " (locked)") : ""}`} data-locked={placed.locked ? "true" : "false"} data-placement-root={index === 0 ? placed.id : undefined} onMouseDown={(event) => onPlacedMouseDown(event, placed.id, cell)} onClick={(event) => { event.stopPropagation(); if (canvasInteractionMode === "candidate_review") return; if (suppressClickRef.current) { suppressClickRef.current = false; return; } selectPlacedUnit(placed.id); }} onContextMenu={(event) => { event.preventDefault(); if (canvasInteractionMode === "candidate_review") return; selectPlacedUnit(placed.id); setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId: placed.id }); }} className={`absolute z-10 flex items-center justify-center text-center text-[8px] font-bold leading-3 shadow-sm ${analysisAuxiliary.unitOutlines ? "border-2" : "border border-transparent"} ${dominantBlocker ? "border-rose-600 ring-2 ring-rose-300" : selectedPlacedId === placed.id ? "border-blue-700 ring-1 ring-blue-600/30" : analysisActive ? "border-slate-700/80" : "border-white/70"} ${isDragging ? "opacity-35" : ""}`} style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: "transparent", color: analysisActive ? "#0f172a" : "white" }} title={`${t(unit.name)} / ${placed.rotationDeg}deg${placed.locked ? " / locked" : ""}`}></button>); })}

          {analysisAuxiliary.unitNames ? placedUnits.map((placed) => {
            const unit = getUnitByPlacement(project, placed);
            if (!unit) return null;
            const anchor = getPlacementLabelCell(unit, placed);
            const code = getPlacementDisplayCode(project, placed);
            const codeLabel = code ?? (locale === "zh" ? "代号待恢复" : "Code unavailable");
            const height = formatUnitHeight(unit.heightM ?? unit.simulationGeometry.heightM, locale);
            const details = `${t(unit.name)} · ${unit.category} · ${unit.footprint.w}×${unit.footprint.h} · ${height} · ${codeLabel}`;
            return <div key={`label-${placed.id}`} data-testid="space-unit-code" data-display-code={code} aria-label={details} className={`pointer-events-none absolute z-[11] flex items-center justify-center font-semibold ${cellPx < 24 ? "text-[8px]" : "text-[10px]"}`} style={{ left: anchor.col * cellPx, top: anchor.row * cellPx, width: cellPx, height: cellPx }}><span title={details} className={`whitespace-nowrap rounded py-0.5 ${cellPx < 24 ? "px-0.5" : "px-1"} ${analysisActive ? "bg-white/95 text-slate-950 shadow" : "bg-slate-900/70 text-white"}`}>{placed.locked ? <Lock className="mr-0.5 inline" size={9} aria-hidden="true" /> : null}{codeLabel}</span></div>;
          }) : null}
          {candidatePreview.flatMap((preview) => {
            const unit = getUnitByPlacement(project, preview.placement);
            if (!unit) return [];
            const tone = !preview.valid ? "border-amber-500 bg-amber-400/25 border-dashed" : preview.kind === "remove" ? "border-rose-600 bg-rose-400/20 border-dashed" : preview.phase === "before" ? "border-slate-500 bg-slate-400/10 border-dashed" : "border-cyan-600 bg-cyan-400/25 border-solid";
            const highlighted = hoveredCandidateOperationId === preview.operationId;
            return getPlacedCells(unit, preview.placement).map((cell, index) => <div key={`candidate-${preview.operationId}-${preview.phase}-${cell.row}-${cell.col}`} data-candidate-operation={preview.operationId} data-candidate-phase={preview.phase} data-candidate-kind={preview.kind} onMouseEnter={() => setHoveredCandidateOperationId(preview.operationId)} onMouseLeave={() => setHoveredCandidateOperationId(undefined)} className={`absolute z-20 flex items-center justify-center border-2 ${tone} ${highlighted ? "ring-2 ring-cyan-500 ring-offset-1" : ""}`} style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx }} title={locale === "zh" ? "候选调整" : "Candidate adjustment"}>{index === 0 ? <span className="rounded bg-white/90 px-1 text-[10px] font-black text-slate-800">{preview.kind === "add" ? "+" : preview.kind === "remove" ? "×" : preview.kind === "rotate" && preview.phase === "after" ? "↻" : preview.kind === "move" && preview.phase === "after" ? "→" : ""}</span> : null}</div>);
          })}
          {candidateLinks.length ? <svg data-testid="candidate-move-connectors" className="pointer-events-none absolute inset-0 z-[21]" width={project.grid.cols * cellPx} height={project.grid.rows * cellPx}>{candidateLinks.map((link) => <line key={link.operationId} data-candidate-connector={link.operationId} x1={(link.from.col + 0.5) * cellPx} y1={(link.from.row + 0.5) * cellPx} x2={(link.to.col + 0.5) * cellPx} y2={(link.to.row + 0.5) * cellPx} stroke="#0891b2" strokeWidth="2" strokeDasharray="4 3" markerEnd="url(#candidate-arrow)" />)}<defs><marker id="candidate-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#0891b2" /></marker></defs></svg> : null}
          {dragDraft && dragUnit ? dragCells.map((cell, index) => <div key={`drag-${cell.row}-${cell.col}`} className={`pointer-events-none absolute z-30 flex items-center justify-center border-2 text-center text-[8px] font-bold leading-3 ${dragDraft.status === "valid" ? "border-blue-500 bg-blue-500/70 text-white" : "border-rose-500 bg-rose-500/30 text-rose-800"}`} style={{ left: (dragDraft.col + cell.col) * cellPx, top: (dragDraft.row + cell.row) * cellPx, width: cellPx, height: cellPx }}>{index === 0 ? <span className="line-clamp-2 px-0.5">{t(dragUnit.name)}</span> : null}</div>) : null}
          {canvasInteractionMode === "place_unit" && selectedUnit && hoverCell && !dragDraft ? previewCells.map((cell) => <div key={`preview-${cell.row}-${cell.col}`} className={`pointer-events-none absolute z-20 border-2 ${previewStatus === "valid" ? "border-blue-500 bg-blue-500/20" : "border-rose-500 bg-rose-500/25"}`} style={{ left: (hoverCell.col + cell.col) * cellPx, top: (hoverCell.row + cell.row) * cellPx, width: cellPx, height: cellPx }} />) : null}

          {activeAnalysisLayer === "visibility" && probeOrigin && probeHandle ? <>
            <button type="button" aria-label={locale === "zh" ? "移动视点" : "Move viewpoint"} data-testid="visibility-probe-marker" className="pointer-events-auto absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-violet-700 shadow" style={{ left: probeOrigin.x, top: probeOrigin.y, width: 18, height: 18 }} onPointerDown={(event) => onProbePointerDown("position", event)} onPointerUp={finishProbePointerDrag} onClick={() => { if (visibilityProbeMode !== "editing") editProbe(); }} onPointerCancel={finishProbePointerDrag} onLostPointerCapture={finishProbePointerDrag} onKeyDown={(event) => { if (visibilityProbeMode !== "editing" || !visibilityProbeDraft) return; const deltas: Record<string, { row: number; col: number }> = { ArrowUp: { row: -1, col: 0 }, ArrowDown: { row: 1, col: 0 }, ArrowLeft: { row: 0, col: -1 }, ArrowRight: { row: 0, col: 1 } }; const delta = deltas[event.key]; if (!delta) return; event.preventDefault(); moveProbeDraft(project, visibilityProbeDraft.row + delta.row, visibilityProbeDraft.col + delta.col); }} />
            <svg className="pointer-events-none absolute inset-0 z-[29]" width={project.grid.cols * cellPx} height={project.grid.rows * cellPx}><line x1={probeOrigin.x} y1={probeOrigin.y} x2={probeHandle.x} y2={probeHandle.y} stroke="#6d28d9" strokeWidth="3" markerEnd="url(#probe-arrow)" /><defs><marker id="probe-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#6d28d9" /></marker></defs></svg>
            {visibilityProbeMode === "editing" ? <button type="button" aria-label={locale === "zh" ? "拖动设置视点朝向" : "Drag to set probe heading"} data-testid="probe-heading-handle" className="absolute z-40 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-violet-600 shadow-md" style={{ left: probeHandle.x, top: probeHandle.y, width: 18, height: 18 }} onPointerDown={(event) => onProbePointerDown("heading", event)} onPointerUp={finishProbePointerDrag} onPointerCancel={finishProbePointerDrag} onLostPointerCapture={finishProbePointerDrag} /> : null}
          </> : null}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
          {activeAnalysisLayer ? (
            <span className="font-medium text-slate-700">
              {analysisLayerName} · {reading ?? noReading}
            </span>
          ) : <>
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 border border-slate-300 bg-white" />{locale === "zh" ? "空地" : "Open"}</span>
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 bg-[#e7e7e2]" />{locale === "zh" ? "道路" : "Road"}</span>
            <span className="flex items-center gap-1.5"><span className="studio-restricted h-3 w-3" />{locale === "zh" ? "限制区" : "Restricted"}</span>
          </>}
          <span className="border-l border-slate-200 pl-2">{locale === "zh" ? `每格边长 ${project.grid.cellSizeM} 米` : `${project.grid.cellSizeM} m per side`}</span>
        </div>
      </div>
    </div>
  );
}
