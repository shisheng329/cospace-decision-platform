"use client";

import { useEffect, useState } from "react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { DesignLayout, Project } from "@/domain/types";
import { LocalStorageDesignRepository } from "@/repositories";

export function GalleryPage({ project }: { project: Project }) {
  const [designs, setDesigns] = useState<DesignLayout[]>([]);
  useEffect(() => {
    setDesigns(new LocalStorageDesignRepository().listDesigns(project.id));
  }, [project.id]);

  return (
    <>
      <ProjectNav projectId={project.id} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle eyebrow="Gallery" title="方案库" description="读取 localStorage 中保存的 DesignLayout；mock demo 方案不假装为真实提交。" />
        {designs.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-sm text-slate-500">暂无本地保存方案。请进入 Studio，填写昵称并保存。</p>
            <Button href={`/projects/${project.id}/studio`} className="mt-4">进入 Studio</Button>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {designs.map((design) => (
              <Card key={design.designId} className="p-4">
                <div className="text-xs font-bold text-blue-600">{design.nickname} / {design.role ?? "role not set"}</div>
                <h2 className="mt-2 text-lg font-bold">{design.title}</h2>
                <p className="mt-2 text-sm text-slate-500">{design.placedUnits.length} placed units / score {design.scoreResult?.overallScore ?? 0}</p>
                <Button href={`/design/${design.designId}`} variant="secondary" className="mt-4">查看详情</Button>
              </Card>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
