import type { LocalizedText, SpaceUnit } from "@/domain/types";

export const USER_SPACE_UNITS_STORAGE_KEY = "cospace.user-space-units.v1";
export const USER_SPACE_UNITS_SCHEMA_VERSION = "1.0.0";

export type UserSpaceUnitRecord = {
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

type SanitizedRecord = {
  record: UserSpaceUnitRecord;
  changed: boolean;
};

const corruptedTextPattern = /\?{3,}|\uFFFD|\u951b|\u9428|\u7ecc|\u59af|\u9422|\u9352|\u6d98|\u935a|\u6d93|\u9286|\u7039|\u7487|\u5bee/;

function isSpaceUnitLike(value: unknown): value is SpaceUnit {
  return Boolean(value && typeof value === "object" && "id" in value && "name" in value && "footprint" in value && "simulationGeometry" in value);
}

function hasCorruptedText(value: unknown): boolean {
  if (typeof value === "string") return corruptedTextPattern.test(value);
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some(hasCorruptedText);
}

function createUnitBuilderDescription(compositionCount: number): LocalizedText {
  return {
    zh: `\u7531 Unit Builder \u521b\u5efa\u7684\u81ea\u5b9a\u4e49\u7ec4\u5408\uff0c\u5305\u542b ${compositionCount} \u4e2a Base Unit\u3002`,
    en: `Custom Unit Builder composition with ${compositionCount} BaseUnits.`
  };
}

function sanitizeUserSpaceUnitRecord(record: UserSpaceUnitRecord): SanitizedRecord {
  const unit = record.unit;
  if (unit.source !== "custom" || unit.composition.length === 0) {
    return { record, changed: false };
  }

  const descriptionCorrupted = hasCorruptedText(unit.description);
  const tagsCorrupted = hasCorruptedText(unit.tags);
  if (!descriptionCorrupted && !tagsCorrupted) {
    return { record, changed: false };
  }

  return {
    record: {
      ...record,
      unit: {
        ...unit,
        description: descriptionCorrupted ? createUnitBuilderDescription(unit.composition.length) : unit.description,
        tags: tagsCorrupted ? [{ zh: "Unit Builder", en: "Unit Builder" }] : unit.tags
      }
    },
    changed: true
  };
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
    const validRecords = parsed.records.filter((record): record is UserSpaceUnitRecord => {
      return Boolean(
        record &&
        typeof record === "object" &&
        "projectId" in record &&
        typeof record.projectId === "string" &&
        "unit" in record &&
        isSpaceUnitLike(record.unit)
      );
    });
    const sanitized = validRecords.map(sanitizeUserSpaceUnitRecord);
    const storage = { schemaVersion: USER_SPACE_UNITS_SCHEMA_VERSION, records: sanitized.map((item) => item.record) };
    if (sanitized.some((item) => item.changed)) {
      writeStorage(storage);
    }
    return storage;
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
  listRecords(projectId: string): UserSpaceUnitRecord[] {
    return readStorage().records
      .filter((record) => record.projectId === projectId)
      .map((record) => ({ ...record, unit: { ...record.unit } }));
  }

  listUnits(projectId: string): SpaceUnit[] {
    return this.listRecords(projectId).map((record) => record.unit);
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
