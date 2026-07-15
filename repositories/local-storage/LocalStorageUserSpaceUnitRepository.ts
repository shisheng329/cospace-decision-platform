import type { SpaceUnit } from "@/domain/types";

export const USER_SPACE_UNITS_STORAGE_KEY = "cospace.user-space-units.v1";
export const USER_SPACE_UNITS_SCHEMA_VERSION = "1.0.0";

type UserSpaceUnitRecord = {
  schemaVersion: string;
  projectId: string;
  unit: SpaceUnit;
  createdAt: string;
  updatedAt: string;
};

type UserSpaceUnitStorage = {
  schemaVersion: string;
  records: UserSpaceUnitRecord[];
};

function isSpaceUnitLike(value: unknown): value is SpaceUnit {
  return Boolean(value && typeof value === "object" && "id" in value && "name" in value && "footprint" in value && "simulationGeometry" in value);
}

function readStorage(): UserSpaceUnitStorage {
  if (typeof window === "undefined") return { schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records: [] };
  const raw = window.localStorage.getItem(USER_SPACE_UNITS_STORAGE_KEY);
  if (!raw) return { schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records: [] };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !("records" in parsed) || !Array.isArray(parsed.records)) {
      return { schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records: [] };
    }
    const records = parsed.records.filter((record): record is UserSpaceUnitRecord => {
      return Boolean(
        record &&
        typeof record === "object" &&
        "projectId" in record &&
        typeof record.projectId === "string" &&
        "unit" in record &&
        isSpaceUnitLike(record.unit)
      );
    });
    return { schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records };
  } catch {
    window.localStorage.removeItem(USER_SPACE_UNITS_STORAGE_KEY);
    return { schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records: [] };
  }
}

function writeStorage(storage: UserSpaceUnitStorage) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(USER_SPACE_UNITS_STORAGE_KEY, JSON.stringify({ schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records: storage.records }));
}

export class LocalStorageUserSpaceUnitRepository {
  listUnits(projectId: string): SpaceUnit[] {
    return readStorage().records.filter((record) => record.projectId === projectId).map((record) => record.unit);
  }

  saveUnit(projectId: string, unit: SpaceUnit): SpaceUnit {
    const storage = readStorage();
    const now = new Date().toISOString();
    const index = storage.records.findIndex((record) => record.projectId === projectId && record.unit.id === unit.id);
    const record: UserSpaceUnitRecord = {
      schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION,
      projectId,
      unit,
      createdAt: index >= 0 ? storage.records[index].createdAt : now,
      updatedAt: now
    };
    if (index >= 0) storage.records[index] = record;
    else storage.records.unshift(record);
    writeStorage(storage);
    return unit;
  }

  deleteUnit(projectId: string, unitId: string): void {
    const storage = readStorage();
    writeStorage({ ...storage, records: storage.records.filter((record) => !(record.projectId === projectId && record.unit.id === unitId)) });
  }
}
