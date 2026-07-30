"use client";

import dynamic from "next/dynamic";
import type { ThreeModelCanvasProps } from "./ThreeModelCanvas";

const DynamicThreeModelCanvas = dynamic(
  () => import("./ThreeModelCanvas").then((module) => module.ThreeModelCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="absolute inset-0 flex items-center justify-center bg-slate-50 text-xs font-semibold text-slate-500">
        Loading 3D preview...
      </div>
    )
  }
);

export function LazyThreeModelCanvas({ className = "", ...props }: ThreeModelCanvasProps) {
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <DynamicThreeModelCanvas {...props} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
