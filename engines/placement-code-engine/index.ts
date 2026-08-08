import type { PlacedSpaceUnit, Project, ProjectSpaceUnitCodeRegistry, SpaceUnit } from "@/domain/types";
import { getRotatedLocalCells } from "@/engines/grid-edit-engine";

export type PlacementNumberHydrationState = {
  nextBySpaceUnitId: Record<string, number>;
  numberByPlacementId: Record<string, number>;
};

function validInstanceNumber(value: number | undefined): value is number {
  return Number.isInteger(value) && Number(value) > 0;
}

export function alphabeticCode(ordinal: number): string {
  if (!Number.isInteger(ordinal) || ordinal < 1) throw new Error("Code ordinal must be a positive integer.");
  let remaining = ordinal;
  let code = "";
  while (remaining > 0) {
    remaining -= 1;
    code = String.fromCharCode(65 + (remaining % 26)) + code;
    remaining = Math.floor(remaining / 26);
  }
  return code;
}

export function allocateProjectSpaceUnitCodes(
  registry: ProjectSpaceUnitCodeRegistry,
  units: Array<{ id: string; createdAt?: string }>
): ProjectSpaceUnitCodeRegistry {
  const codeBySpaceUnitId = { ...registry.codeBySpaceUnitId };
  const reserved = new Set(registry.reservedCodes);
  Object.values(codeBySpaceUnitId).forEach((code) => reserved.add(code));
  const missing = units
    .filter((unit) => !codeBySpaceUnitId[unit.id])
    .sort((left, right) => (left.createdAt ?? "").localeCompare(right.createdAt ?? "") || left.id.localeCompare(right.id));
  let ordinal = 1;
  for (const unit of missing) {
    let code = alphabeticCode(ordinal);
    while (reserved.has(code)) {
      ordinal += 1;
      code = alphabeticCode(ordinal);
    }
    codeBySpaceUnitId[unit.id] = code;
    reserved.add(code);
    ordinal += 1;
  }
  return {
    projectId: registry.projectId,
    codeBySpaceUnitId,
    reservedCodes: [...reserved].sort((left, right) => {
      if (left.length !== right.length) return left.length - right.length;
      return left.localeCompare(right);
    })
  };
}
const DTWIN_TEMPLATE_MIGRATION: Record<string, string> = {
  "arch-health-sport": "P",
  "arch-business-catering": "Q",
  "arch-innovation-entrepreneurship": "R",
  "land-health-sport": "S",
  "land-business-catering": "T"
};

export function resolveProjectSpaceUnitCodes(
  registry: ProjectSpaceUnitCodeRegistry,
  units: Array<{ id: string; createdAt?: string }>
): ProjectSpaceUnitCodeRegistry {
  if (registry.projectId !== "dtwin-student-community") return allocateProjectSpaceUnitCodes(registry, units);
  const codeBySpaceUnitId = { ...registry.codeBySpaceUnitId };
  const reserved = new Set([...registry.reservedCodes, ...Object.values(codeBySpaceUnitId)]);
  for (const unit of units) {
    const migratedCode = DTWIN_TEMPLATE_MIGRATION[unit.id];
    if (!migratedCode || codeBySpaceUnitId[unit.id] || reserved.has(migratedCode)) continue;
    codeBySpaceUnitId[unit.id] = migratedCode;
    reserved.add(migratedCode);
  }
  return allocateProjectSpaceUnitCodes({
    projectId: registry.projectId,
    codeBySpaceUnitId,
    reservedCodes: [...reserved]
  }, units);
}

export function hydratePlacementInstanceNumbers(
  placements: PlacedSpaceUnit[],
  initial?: Partial<PlacementNumberHydrationState>
): { placedUnits: PlacedSpaceUnit[]; state: PlacementNumberHydrationState } {
  const nextBySpaceUnitId = { ...(initial?.nextBySpaceUnitId ?? {}) };
  const numberByPlacementId = { ...(initial?.numberByPlacementId ?? {}) };
  const placedUnits = placements.map((placement) => {
    const known = numberByPlacementId[placement.id];
    const instanceNumber = validInstanceNumber(placement.instanceNumber)
      ? placement.instanceNumber
      : validInstanceNumber(known)
        ? known
        : Math.max(1, nextBySpaceUnitId[placement.spaceUnitId] ?? 1);
    numberByPlacementId[placement.id] = instanceNumber;
    nextBySpaceUnitId[placement.spaceUnitId] = Math.max(
      nextBySpaceUnitId[placement.spaceUnitId] ?? 1,
      instanceNumber + 1
    );
    return placement.instanceNumber === instanceNumber ? { ...placement } : { ...placement, instanceNumber };
  });
  return { placedUnits, state: { nextBySpaceUnitId, numberByPlacementId } };
}

export function reservePlacementInstanceNumber(
  nextBySpaceUnitId: Record<string, number>,
  spaceUnitId: string
): { instanceNumber: number; nextBySpaceUnitId: Record<string, number> } {
  const instanceNumber = Math.max(1, nextBySpaceUnitId[spaceUnitId] ?? 1);
  return {
    instanceNumber,
    nextBySpaceUnitId: { ...nextBySpaceUnitId, [spaceUnitId]: instanceNumber + 1 }
  };
}

export function mergePlacementCounters(
  current: Record<string, number>,
  placements: PlacedSpaceUnit[]
): Record<string, number> {
  const merged = { ...current };
  placements.forEach((placement) => {
    if (!validInstanceNumber(placement.instanceNumber)) return;
    merged[placement.spaceUnitId] = Math.max(
      merged[placement.spaceUnitId] ?? 1,
      placement.instanceNumber + 1
    );
  });
  return merged;
}

export function getPlacementDisplayCode(project: Project, placement: PlacedSpaceUnit): string | undefined {
  const typeCode = project.spaceUnitCodeRegistry.codeBySpaceUnitId[placement.spaceUnitId];
  if (!typeCode || !/^[A-Z]+$/.test(typeCode)) return undefined;
  return validInstanceNumber(placement.instanceNumber) ? `${typeCode}${placement.instanceNumber}` : typeCode;
}

export function getPlacementLabelCell(
  unit: SpaceUnit,
  placement: Pick<PlacedSpaceUnit, "row" | "col" | "rotationDeg">
) {
  const firstComponent = unit.composition[0];
  const fallback = unit.simulationGeometry.footprintCells[0] ?? { row: 0, col: 0 };
  const localCell = firstComponent
    ? { row: firstComponent.offset.y, col: firstComponent.offset.x }
    : { row: fallback.row, col: fallback.col };
  const rotated = getRotatedLocalCells([localCell], unit.footprint, placement.rotationDeg)[0] ?? localCell;
  return { row: placement.row + rotated.row, col: placement.col + rotated.col };
}
