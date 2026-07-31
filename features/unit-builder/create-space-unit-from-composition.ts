import type { BaseUnit, BaseUnitPlacement, GridCellRef, Project, SpaceUnit, UnitCategory } from "@/domain/types";
import { getPlacedGridCells, getRectFootprintCells } from "@/engines/grid-edit-engine";

function cellKey(cell: GridCellRef) {
  return `${cell.row}:${cell.col}`;
}

function placementCells(unit: BaseUnit, placement: Pick<BaseUnitPlacement, "row" | "col" | "rotationDeg">) {
  return getPlacedGridCells(getRectFootprintCells(unit.footprint), unit.footprint, placement);
}

function chooseCategory(units: BaseUnit[]): UnitCategory {
  const categories = new Set(units.map((unit) => unit.category));
  if (categories.size === 1) return units[0]?.category ?? "custom";
  return "custom";
}

function sumMetric(units: BaseUnit[], key: string) {
  const values = units.map((unit) => unit.metrics[key]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return values.length ? values.reduce((sum, value) => sum + value, 0) : undefined;
}

function averageMetric(units: BaseUnit[], key: string) {
  const values = units.map((unit) => unit.metrics[key]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}

function makeUnitId(projectId: string, existingIds: Set<string>, now: number) {
  let attempt = 0;
  while (attempt < 20) {
    const suffix = Math.round(Math.random() * 100000).toString(36);
    const id = `unit-builder-${projectId}-${now}-${suffix}`;
    if (!existingIds.has(id)) return id;
    attempt += 1;
  }
  return `unit-builder-${projectId}-${now}-fallback`;
}

export function createSpaceUnitFromComposition(options: {
  project: Project;
  placements: BaseUnitPlacement[];
  name: string;
  existingIds: Set<string>;
  now?: Date;
  previewImage?: string;
}): SpaceUnit {
  const trimmedName = options.name.trim();
  if (!trimmedName) throw new Error("name_required");
  if (options.placements.length === 0) throw new Error("empty_composition");

  const baseUnitsById = new Map(options.project.baseUnits.map((unit) => [unit.id, unit]));
  const resolved = options.placements.map((placement) => ({ placement, unit: baseUnitsById.get(placement.baseUnitId) }));
  if (resolved.some((item) => !item.unit)) throw new Error("invalid_base_unit_reference");

  const absoluteCells = new Map<string, GridCellRef>();
  resolved.forEach(({ placement, unit }) => {
    if (!unit) return;
    placementCells(unit, placement).forEach((cell) => absoluteCells.set(cellKey(cell), cell));
  });
  const allCells = Array.from(absoluteCells.values());
  const minRow = Math.min(...allCells.map((cell) => cell.row));
  const minCol = Math.min(...allCells.map((cell) => cell.col));
  const normalizedCells = allCells.map((cell) => ({ row: cell.row - minRow, col: cell.col - minCol })).sort((a, b) => a.row - b.row || a.col - b.col);
  const maxRow = Math.max(...normalizedCells.map((cell) => cell.row));
  const maxCol = Math.max(...normalizedCells.map((cell) => cell.col));
  const units = resolved.map((item) => item.unit).filter((unit): unit is BaseUnit => Boolean(unit));
  const firstUnit = units[0];
  const now = options.now ?? new Date();
  const siteAreaM2 = normalizedCells.length * options.project.grid.cellSizeM * options.project.grid.cellSizeM;
  const floorAreaM2 = sumMetric(units, "floorAreaM2");
  const metrics: Record<string, number> = { siteAreaM2 };
  if (floorAreaM2 !== undefined) metrics.floorAreaM2 = floorAreaM2;
  const activityCapacity = sumMetric(units, "activityCapacity");
  if (activityCapacity !== undefined) metrics.activityCapacity = activityCapacity;
  const greenRatio = averageMetric(units, "greenRatio");
  if (greenRatio !== undefined) metrics.greenRatio = greenRatio;
  const publicRatio = averageMetric(units, "publicRatio");
  if (publicRatio !== undefined) metrics.publicRatio = publicRatio;

  return {
    id: makeUnitId(options.project.id, options.existingIds, now.getTime()),
    mock: false,
    source: "custom",
    name: { zh: trimmedName, en: trimmedName },
    description: {
      zh: `由 Unit Builder 创建的自定义组合，包含 ${options.placements.length} 个 Base Unit。`,
      en: `Custom Unit Builder composition with ${options.placements.length} BaseUnits.`
    },
    category: chooseCategory(units),
    footprint: { w: maxCol + 1, h: maxRow + 1 },
    floors: Math.max(...units.map((unit) => unit.floors ?? 0)) || undefined,
    heightM: Math.max(...units.map((unit) => unit.heightM ?? 0)) || undefined,
    previewImage: options.previewImage ?? firstUnit.previewImage,
    visualModel: null,
    simulationGeometry: {
      footprintCells: normalizedCells,
      heightM: Math.max(...units.map((unit) => unit.heightM ?? 0)) || undefined
    },
    composition: resolved.map(({ placement }) => ({
      instanceId: placement.id,
      baseUnitId: placement.baseUnitId,
      quantity: 1,
      offset: { x: placement.col - minCol, y: placement.row - minRow },
      z: 0,
      rotationDeg: placement.rotationDeg,
      scale: 1,
      role: "unit_builder_component",
      required: true,
      replaceable: true
    })),
    rotatable: true,
    tags: [{ zh: "Unit Builder", en: "Unit Builder" }],
    metrics,
    supportedSimulationLayers: options.project.simulationRuleSet.layers.map((layer) => layer.id),
    fallbackColor: firstUnit.fallbackColor
  };
}
