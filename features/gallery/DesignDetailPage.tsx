"use client";

import { useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";
import { useProjectWithUserSpaceUnits } from "@/features/space-units/useProjectWithUserSpaceUnits";
import { LayoutPreview } from "./LayoutPreview";
import type { DesignLayout, Project } from "@/domain/types";
import { DESIGN_STORAGE_KEY, JsonProjectRepository, LocalStorageDesignRepository } from "@/repositories";

export function DesignDetailPage({ designId }: { designId: string }) {
  const { locale } = useLocale();
  const [project, setProject] = useState<Project>();
  const [design, setDesign] = useState<DesignLayout | undefined>();
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const reload = () => { setDesign(new LocalStorageDesignRepository().getDesign(designId)); setLoaded(true); };
    const onStorage = (event: StorageEvent) => { if (event.key === DESIGN_STORAGE_KEY) reload(); };
    reload();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [designId]);

  const projectId = design?.projectId;
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    void new JsonProjectRepository().getProject(projectId).then((value) => {
      if (active) setProject(value);
    });
    return () => { active = false; };
  }, [projectId]);

  if (!loaded) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <SectionTitle eyebrow="Design Detail" title={locale === "zh" ? "方案详情" : "Design detail"} description={locale === "zh" ? "正在读取方案。" : "Reading the saved layout."} />
      </div>
    );
  }

  if (!design) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <SectionTitle eyebrow="Design Detail" title={locale === "zh" ? "未找到本地方案" : "Local design not found"} description={locale === "zh" ? "请在保存方案时使用的浏览器中打开，或检查方案是否已被删除。" : "This layout does not exist or has been deleted."} />
        <Card className="p-6">
          <p className="text-sm text-slate-600">Design ID: {designId}</p>
          <Button href="/projects/dtwin-student-community/gallery" className="mt-4" variant="secondary">{locale === "zh" ? "返回方案库" : "Back to gallery"}</Button>
        </Card>
      </div>
    );
  }

  const zh = locale === "zh";
  const roles = { student: "学生", designer: "设计师", manager: "管理者", public: "公众参与者", other: "其他" };
  return (
    <div className="page-wrap py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button href={`/projects/${design.projectId}/gallery`} variant="secondary">{zh ? "返回方案库" : "Back to gallery"}</Button>
        <Button href={`/projects/${design.projectId}/studio?layoutId=${encodeURIComponent(design.designId)}`}>{zh ? "继续编辑" : "Continue editing"}</Button>
      </div>
      <h1 className="break-words text-2xl font-semibold">{design.title}</h1>
      <p className="mb-5 mt-2 break-words text-sm text-slate-600">
        {design.nickname} {design.role && (zh ? roles[design.role] : design.role)} · {zh ? "保存于" : "Saved"} {new Date(design.updatedAt).toLocaleString()} · {design.placedUnits.length} {zh ? "个单元" : "units"}
      </p>
      {project && project.id === design.projectId ? <SavedPlan project={project} design={design} /> : (
        <Card className="p-5">{zh ? "暂时无法显示场地平面图" : "Site plan unavailable"} · {zh ? "综合评分" : "Score"} {design.evaluationResult?.overallScore?.toFixed(1) ?? "—"}</Card>
      )}
      <details className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold">{zh ? "版本信息" : "Version information"}</summary>
        <div className="mt-3 grid gap-2 break-words text-slate-600 md:grid-cols-2">
          <div>{zh ? "项目编号" : "Project"} · {design.projectId}</div>
          <div>{zh ? "方案编号" : "Design"} · {design.designId}</div>
          <div>{zh ? "数据格式" : "Schema"} · {design.schemaVersion}</div>
          <div>{zh ? "项目版本" : "Project version"} · {design.projectVersion}</div>
          <div>{zh ? "评分规则" : "Rule set"} · {design.ruleSetVersion}</div>
          <div>{zh ? "模拟规则" : "Simulation"} · {design.simulationVersion}</div>
          <div>{zh ? "创建时间" : "Created"} · {new Date(design.createdAt).toLocaleString()}</div>
          <div>{zh ? "修改时间" : "Updated"} · {new Date(design.updatedAt).toLocaleString()}</div>
        </div>
      </details>
    </div>
  );
}

function SavedPlan({ project, design }: { project: Project; design: DesignLayout }) {
  const { locale, t } = useLocale();
  const zh = locale === "zh";
  const { project: active } = useProjectWithUserSpaceUnits(project);
  const result = design.evaluationResult;
  return (
    <>
      <div className="grid items-start gap-4 md:grid-cols-[1.4fr_1fr]">
        <Card className="p-4"><LayoutPreview project={active} layout={design} /></Card>
        <Card className="p-5">
          <h2 className="flex items-baseline justify-between text-sm font-semibold">{zh ? "保存时的综合评分" : "Score at save time"}<span className="text-3xl text-blue-700">{result?.overallScore?.toFixed(1) ?? "—"}</span></h2>
          <dl className="mt-4 divide-y divide-slate-200 text-sm">
            {result?.dimensions.map((item) => {
              const dimension = project.scoringRuleSet.dimensions.find((d) => d.id === item.dimensionId);
              return <div key={item.dimensionId} className="flex justify-between py-3"><dt>{dimension ? t(dimension.name) : item.dimensionId}</dt><dd className="font-semibold">{item.score?.toFixed(1) ?? "—"}</dd></div>;
            })}
          </dl>
          <p className="mt-3 text-xs leading-5 text-slate-500">{zh ? "横线表示暂无结果。日照和风环境为估算，仅供比较布局时参考。" : "A dash indicates missing results. Sunlight and wind are estimates for comparing designs."}</p>
        </Card>
      </div>
      <Card className="mt-4 p-4">
        <h2 className="mb-2 text-sm font-semibold">{zh ? "已放置单元" : "Placed units"}</h2>
        <ul className="grid max-h-72 gap-x-8 overflow-y-auto md:grid-cols-2">
          {design.placedUnits.map((item) => {
            const unit = active.spaceUnits.find((u) => u.id === item.spaceUnitId);
            return (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 py-2 text-sm">
                <span>{getPlacementDisplayCode(active, item)} {unit ? t(unit.name) : item.spaceUnitId}</span>
                <span className="text-slate-600">{zh ? `第 ${item.row + 1} 行，第 ${item.col + 1} 列` : `Row ${item.row + 1}, column ${item.col + 1}`} · {item.rotationDeg}°</span>
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
