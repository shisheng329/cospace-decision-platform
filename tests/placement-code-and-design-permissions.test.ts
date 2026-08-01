import { describe, expect, it } from "vitest";
import type { ProjectSpaceUnitCodeRegistry } from "@/domain/types";
import {
  allocateProjectSpaceUnitCodes,
  alphabeticCode,
  hydratePlacementInstanceNumbers,
  mergePlacementCounters,
  reservePlacementInstanceNumber
} from "@/engines/placement-code-engine";
import { canDeleteDesign } from "@/domain/design-permissions";
import type { Design } from "@/domain/design";

const registry = (projectId: string): ProjectSpaceUnitCodeRegistry => ({
  projectId,
  codeBySpaceUnitId: { base: "A" },
  reservedCodes: ["A"]
});

describe("project placement codes", () => {
  it("uses project-local deterministic Excel-style type codes", () => {
    expect(alphabeticCode(27)).toBe("AA");
    expect(alphabeticCode(28)).toBe("AB");
    const units = [
      { id: "later", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "earlier-id", createdAt: "2026-01-01T00:00:00.000Z" }
    ];
    const firstProject = allocateProjectSpaceUnitCodes(registry("one"), units);
    const secondProject = allocateProjectSpaceUnitCodes({
      projectId: "two",
      codeBySpaceUnitId: { base: "Z" },
      reservedCodes: ["Z"]
    }, units);
    expect(firstProject.codeBySpaceUnitId["earlier-id"]).toBe("B");
    expect(firstProject.codeBySpaceUnitId.later).toBe("C");
    expect(secondProject.codeBySpaceUnitId["earlier-id"]).toBe("A");
  });

  it("keeps a Design counter monotonic after layout undo", () => {
    const reserved = reservePlacementInstanceNumber({}, "unit");
    const placement = { id: "one", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0, instanceNumber: reserved.instanceNumber };
    const committed = mergePlacementCounters(reserved.nextBySpaceUnitId, [placement]);
    const afterUndo = mergePlacementCounters(committed, []);
    expect(afterUndo.unit).toBe(2);
    expect(reservePlacementInstanceNumber(afterUndo, "unit").instanceNumber).toBe(2);
  });

  it("hydrates repeated placement IDs consistently", () => {
    const first = hydratePlacementInstanceNumbers([{ id: "same", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0 }]);
    const second = hydratePlacementInstanceNumbers([{ id: "same", spaceUnitId: "unit", row: 1, col: 1, rotationDeg: 90 }], first.state);
    expect(second.placedUnits[0].instanceNumber).toBe(first.placedUnits[0].instanceNumber);
  });
});

describe("design permissions", () => {
  const design: Design = {
    id: "design",
    projectId: "project",
    title: "??",
    nickname: "owner",
    currentVersionId: "v1",
    origin: "local",
    ownerActorId: "owner",
    nextInstanceNumberBySpaceUnitId: {},
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  };

  it("allows the owner and rejects another local actor", () => {
    expect(canDeleteDesign(design, { id: "owner", kind: "local-browser" })).toBe(true);
    expect(canDeleteDesign(design, { id: "other", kind: "local-browser" })).toBe(false);
    expect(canDeleteDesign({ ...design, origin: "system" }, { id: "owner", kind: "local-browser" })).toBe(false);
  });
});
