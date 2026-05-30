"use client";

import type { Project } from "@/domain/types";
import { Viewport3D } from "./Viewport3D";

export function AxonometricView({ project }: { project: Project }) {
  return (
    <div className="h-full">
      <Viewport3D project={project} />
    </div>
  );
}
