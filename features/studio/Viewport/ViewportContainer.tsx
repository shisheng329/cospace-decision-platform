"use client";

import type { Project } from "@/domain/types";
import { useStudioStore } from "../studio-store";
import { AxonometricView } from "./AxonometricView";
import { Viewport2D } from "./Viewport2D";
import { Viewport3D } from "./Viewport3D";

export function ViewportContainer({ project }: { project: Project }) {
  const viewMode = useStudioStore((state) => state.viewMode);

  let content;
  if (viewMode === "3d") {
    content = <Viewport3D project={project} />;
  } else if (viewMode === "axonometric") {
    content = <AxonometricView project={project} />;
  } else if (viewMode === "split") {
    content = (
      <div className="grid h-full grid-cols-2">
        <Viewport2D project={project} />
        <Viewport3D project={project} />
      </div>
    );
  } else {
    content = <Viewport2D project={project} />;
  }

  return (
    <div
      className="h-full overscroll-contain"
      onWheel={(event) => {
        if (viewMode !== "2d" && viewMode !== "split") {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {content}
    </div>
  );
}