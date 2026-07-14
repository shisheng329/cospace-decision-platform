import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import baseUnits from "../data/templates/dtwin-student-community/base-units.json";
import grid from "../data/templates/dtwin-student-community/grid.json";
import project from "../data/templates/dtwin-student-community/project.json";
import site from "../data/templates/dtwin-student-community/site.json";
import spaceUnits from "../data/templates/dtwin-student-community/space-units.json";

const publicPath = (webPath: string) => path.join(process.cwd(), "public", ...webPath.split("/").filter(Boolean));
const assetPaths = [...baseUnits, ...spaceUnits].flatMap((unit) => [unit.previewImage, unit.visualModel]);

type GlbJson = {
  materials?: unknown[];
  meshes?: Array<{ primitives?: Array<{ material?: number }> }>;
};

function readBytes(filePath: string, length: number, position = 0) {
  const buffer = Buffer.alloc(length);
  const descriptor = fs.openSync(filePath, "r");
  try {
    const bytesRead = fs.readSync(descriptor, buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(descriptor);
  }
}

function readGlbJson(filePath: string): GlbJson {
  const header = readBytes(filePath, 20);
  expect(header.subarray(0, 4).toString("ascii"), filePath).toBe("glTF");
  expect(header.readUInt32LE(4), filePath).toBe(2);
  const jsonChunkLength = header.readUInt32LE(12);
  expect(header.subarray(16, 20).toString("ascii"), filePath).toBe("JSON");
  return JSON.parse(readBytes(filePath, jsonChunkLength, 20).toString("utf8").trim()) as GlbJson;
}

describe("DTwin phase-one real data", () => {
  it("keeps the audited record counts and project status", () => {
    expect(baseUnits).toHaveLength(11);
    expect(spaceUnits).toHaveLength(11);
    expect(grid.rows).toBe(13);
    expect(grid.cols).toBe(18);
    expect(grid.blockedCells).toHaveLength(66);
    expect(spaceUnits.flatMap((unit) => unit.simulationGeometry.footprintCells)).toHaveLength(23);
    expect(spaceUnits.flatMap((unit) => unit.composition)).toHaveLength(23);
    expect(project.dataStatus).toBe("mixed");
    expect(project.source).toBe("research-data");
    expect(project.simulationStatus).toBe("mock");
    expect(site.areaM2).toBe(33696);
  });

  it("has consistent unit and composition references", () => {
    const baseUnitIds = new Set(baseUnits.map((unit) => unit.id));
    const spaceUnitIds = new Set(spaceUnits.map((unit) => unit.id));
    const compositionInstanceIds = spaceUnits.flatMap((unit) => unit.composition.map((item) => item.instanceId));

    expect(baseUnitIds.size).toBe(baseUnits.length);
    expect(spaceUnitIds.size).toBe(spaceUnits.length);
    expect(new Set(compositionInstanceIds).size).toBe(compositionInstanceIds.length);

    for (const unit of spaceUnits) {
      expect(unit.simulationGeometry.footprintCells.length).toBeGreaterThan(0);
      for (const item of unit.composition) {
        expect(baseUnitIds.has(item.baseUnitId)).toBe(true);
        expect([0, 90, 180, 270]).toContain(item.rotationDeg);
      }
    }
  });

  it("does not invent building-only values for landscape units", () => {
    for (const unit of [...baseUnits, ...spaceUnits].filter((item) => item.category === "landscape")) {
      expect("floors" in unit).toBe(false);
      expect("heightM" in unit).toBe(false);
      expect("floorAreaM2" in unit.metrics).toBe(false);
    }

    for (const unit of [...baseUnits, ...spaceUnits].filter((item) => item.category === "building")) {
      expect(unit.metrics.functionShareTotal).toBeCloseTo(1, 8);
    }
  });

  it("uses only repository web paths and non-empty valid assets", () => {
    expect(assetPaths).toHaveLength(44);
    expect(new Set(assetPaths).size).toBe(44);
    expect(JSON.stringify({ project, site, grid, baseUnits, spaceUnits })).not.toMatch(/[A-Z]:\\/i);

    for (const assetPath of assetPaths) {
      expect(assetPath.startsWith("/assets/dtwin/")).toBe(true);
      const filePath = publicPath(assetPath);
      expect(fs.existsSync(filePath), filePath).toBe(true);
      expect(fs.statSync(filePath).size, filePath).toBeGreaterThan(0);
      const signature = readBytes(filePath, 4);
      if (assetPath.endsWith(".glb")) {
        expect(signature.toString("ascii"), assetPath).toBe("glTF");
      } else {
        expect(Array.from(signature), assetPath).toEqual([137, 80, 78, 71]);
      }
    }
  });

  it("keeps embedded material references on every GLB mesh primitive", () => {
    for (const assetPath of assetPaths.filter((item) => item.endsWith(".glb"))) {
      const glb = readGlbJson(publicPath(assetPath));
      expect(glb.materials?.length ?? 0, assetPath).toBeGreaterThan(0);
      const primitives = glb.meshes?.flatMap((mesh) => mesh.primitives ?? []) ?? [];
      expect(primitives.length, assetPath).toBeGreaterThan(0);
      expect(primitives.every((primitive) => typeof primitive.material === "number"), assetPath).toBe(true);
    }
  });
});