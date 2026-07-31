"use client";

import { useEffect, useState } from "react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { DesignLayout, Project } from "@/domain/types";
import { LocalStorageDesignRepository } from "@/repositories";

export function GalleryPage({ project }: { project: Project }) {
  const { locale, ui } = useLocale();
  const [designs, setDesigns] = useState<DesignLayout[]>([]);

  useEffect(() => {
    setDesigns(new LocalStorageDesignRepository().listDesigns(project.id));
  }, [project.id]);

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "方案库" : "Gallery"}
          title={ui("gallery")}
          description={locale === "zh" ? "读取当前浏览器保存的方案；旧版 Mock 分数不会作为 platform_v2 结果展示。" : "Reads layouts saved in this browser. Legacy mock scores are not shown as platform_v2 results."}
        />
        {designs.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-sm text-slate-500">{ui("noLocalDesigns")}</p>
            <Button href={`/projects/${project.id}/studio`} className="mt-4">{ui("openStudio")}</Button>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {designs.map((design) => {
              const score = design.evaluationResult?.overallScore;
              return (
                <Card key={design.designId} className="p-5">
                  <div className="text-xs font-bold text-blue-600">{design.nickname} / {design.role ?? (locale === "zh" ? "未设置身份" : "role not set")}</div>
                  <h2 className="mt-2 text-lg font-bold">{design.title}</h2>
                  <p className="mt-2 text-sm text-slate-500">
                    {design.placedUnits.length} {locale === "zh" ? "个已放置单元" : "placed units"} / {locale === "zh" ? "评分" : "score"} {score === null || score === undefined ? "--" : Number(score.toFixed(1))}
                  </p>
                  {!design.evaluationResult ? <p className="mt-1 text-xs text-amber-700">{locale === "zh" ? "旧版方案，进入 Studio 后将按当前配置重新评估。" : "Legacy layout; reopen it in Studio to evaluate with the current configuration."}</p> : null}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button href={`/design/${design.designId}`} variant="secondary">{ui("viewDetails")}</Button>
                    <Button href={`/projects/${project.id}/studio?layoutId=${encodeURIComponent(design.designId)}`}>{locale === "zh" ? "\u5728 Studio \u6253\u5f00" : "Open in Studio"}</Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}