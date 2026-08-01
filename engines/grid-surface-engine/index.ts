import type { GridCellRef, GridSurface, GridSurfaceCell, Project } from "@/domain/types";

const key = (cell: GridCellRef) => `${cell.row}:${cell.col}`;
const inBounds = (project: Project, cell: GridCellRef) => cell.row >= 0 && cell.col >= 0 && cell.row < project.grid.rows && cell.col < project.grid.cols;

export type ResolvedGridSurfaceCell = GridSurfaceCell & {
  analysisEnabled: boolean;
  probeAllowed: boolean;
  visibilityTraversable: boolean;
};

function defaults(surface: GridSurface): Pick<ResolvedGridSurfaceCell, "analysisEnabled" | "probeAllowed" | "visibilityTraversable"> {
  if (surface === "road" || surface === "ground") return { analysisEnabled: true, probeAllowed: true, visibilityTraversable: true };
  return { analysisEnabled: false, probeAllowed: false, visibilityTraversable: false };
}

export function resolveGridSurface(project: Project): ResolvedGridSurfaceCell[] {
  const explicit = new Map((project.grid.surfaceCells ?? []).filter((cell) => inBounds(project, cell)).map((cell) => [key(cell), cell]));
  const blocked = new Set(project.grid.blockedCells.map(key));
  const allowed = project.grid.allowedCells.length > 0 ? new Set(project.grid.allowedCells.map(key)) : undefined;
  const result: ResolvedGridSurfaceCell[] = [];
  for (let row = 0; row < project.grid.rows; row += 1) {
    for (let col = 0; col < project.grid.cols; col += 1) {
      const cell = { row, col };
      const configured = explicit.get(key(cell));
      const surface: GridSurface = configured?.surface ?? (allowed && !allowed.has(key(cell)) ? "outside" : blocked.has(key(cell)) ? "restricted" : "ground");
      const fallback = defaults(surface);
      result.push({ ...cell, surface, analysisEnabled: configured?.analysisEnabled ?? fallback.analysisEnabled, probeAllowed: configured?.probeAllowed ?? fallback.probeAllowed, visibilityTraversable: configured?.visibilityTraversable ?? fallback.visibilityTraversable });
    }
  }
  return result;
}

export function resolveAnalysisSurfaceCells(project: Project): GridCellRef[] {
  return resolveGridSurface(project).filter((cell) => cell.surface !== "outside" && cell.analysisEnabled).map(({ row, col }) => ({ row, col }));
}

export function resolveProbeSurfaceCells(project: Project): GridCellRef[] {
  return resolveGridSurface(project).filter((cell) => cell.surface !== "outside" && cell.probeAllowed).map(({ row, col }) => ({ row, col }));
}

export function resolveVisibilityTraversalCells(project: Project): GridCellRef[] {
  return resolveGridSurface(project).filter((cell) => cell.surface !== "outside" && cell.visibilityTraversable).map(({ row, col }) => ({ row, col }));
}

export function gridSurfaceAt(project: Project, cell: GridCellRef): ResolvedGridSurfaceCell | undefined {
  return resolveGridSurface(project).find((candidate) => candidate.row === cell.row && candidate.col === cell.col);
}