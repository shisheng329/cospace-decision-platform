import fs from "node:fs";
import path from "node:path";
import { notFound } from "next/navigation";
import { ModelAuditPage, type ModelAssetStats } from "@/features/model-audit/ModelAuditPage";
import { JsonProjectRepository } from "@/repositories";

export const dynamic = "force-dynamic";

type GlbJson = {
  accessors?: Array<{ count?: number; min?: number[]; max?: number[] }>;
  materials?: unknown[];
  meshes?: Array<{ primitives?: Array<{ attributes?: { POSITION?: number }; indices?: number; material?: number; mode?: number }> }>;
  nodes?: unknown[];
  textures?: unknown[];
};

function readGlbJson(filePath: string): GlbJson {
  const buffer = fs.readFileSync(filePath);
  if (buffer.subarray(0, 4).toString("ascii") !== "glTF") {
    throw new Error(`Not a GLB file: ${filePath}`);
  }
  const jsonLength = buffer.readUInt32LE(12);
  return JSON.parse(buffer.subarray(20, 20 + jsonLength).toString("utf8").trim()) as GlbJson;
}

function readStats(webPath: string): ModelAssetStats {
  const filePath = path.join(process.cwd(), "public", ...webPath.split("/").filter(Boolean));
  const glb = readGlbJson(filePath);
  const mins: number[][] = [];
  const maxes: number[][] = [];
  let triangles = 0;
  for (const mesh of glb.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const positionAccessorIndex = primitive.attributes?.POSITION;
      if (positionAccessorIndex !== undefined) {
        const accessor = glb.accessors?.[positionAccessorIndex];
        if (accessor?.min && accessor.max) {
          mins.push(accessor.min);
          maxes.push(accessor.max);
        }
      }
      if ((primitive.mode ?? 4) === 4) {
        const count = primitive.indices !== undefined
          ? glb.accessors?.[primitive.indices]?.count ?? 0
          : positionAccessorIndex !== undefined
            ? glb.accessors?.[positionAccessorIndex]?.count ?? 0
            : 0;
        triangles += Math.floor(count / 3);
      }
    }
  }
  const min = [0, 1, 2].map((index) => Math.min(...mins.map((item) => item[index])));
  const max = [0, 1, 2].map((index) => Math.max(...maxes.map((item) => item[index])));
  return {
    fileSize: fs.statSync(filePath).size,
    nodes: glb.nodes?.length ?? 0,
    meshes: glb.meshes?.length ?? 0,
    primitives: glb.meshes?.reduce((sum, mesh) => sum + (mesh.primitives?.length ?? 0), 0) ?? 0,
    triangles,
    materials: glb.materials?.length ?? 0,
    textures: glb.textures?.length ?? 0,
    min,
    max
  };
}

export default async function DevModelAuditRoute() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }
  const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
  const stats = Object.fromEntries(project.baseUnits.map((unit) => [unit.id, readStats(unit.visualModel)]));
  return <ModelAuditPage project={project} stats={stats} />;
}
