"use client";

import type { Project } from "@/domain/types";
import { useStudioStore } from "../studio-store";
import { AxonometricView } from "./AxonometricView";
import { Viewport2D } from "./Viewport2D";
import { Viewport3D } from "./Viewport3D";

export function ViewportContainer({ project }: { project: Project }) {
  const viewMode = useStudioStore((state) => state.viewMode);
  if (viewMode === "3d") {
    return <Viewport3D project={project} />;
  }
  if (viewMode === "axonometric") {
    return <AxonometricView project={project} />;
  }
  if (viewMode === "split") {
    return (
      <div className="grid h-full grid-cols-2">
        <Viewport2D project={project} />
        <Viewport3D project={project} />
      </div>
    );
  }
  return <Viewport2D project={project} />;
}
