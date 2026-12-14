"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Button } from "@/components/ui/Button";
import { getAnalysisColorScale } from "@/features/studio/analysis-color-scale";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function SimulationSettingsPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const zh = locale === "zh";
  const tips: Record<string, string> = {
    "green-ratio": zh ? "绿色越深，这一格的绿化占比越高。" : "Darker green means a higher proportion of greenery.",
    sunlight: zh ? "从浅蓝到红色，代表获得日照的时间从短到长。" : "Pale blue to red represents fewer to more hours of sunlight.",
    wind: zh ? "蓝色越深，相对风力越强。箭头表示风向。" : "Darker blue means stronger relative wind. Arrows show direction.",
    visibility: zh ? "在平面图上设置观察位置，查看哪些地方会被建筑挡住。" : "Pick a viewpoint on the plan to see where buildings block the view."
  };

  return (
    <>
      <ProjectNav project={project} />
      <div className="page-wrap py-9">
        <SectionTitle
          title={locale === "zh" ? "模拟规则" : "Simulation rules"}
          description={locale === "zh" ? "在工作台的“图层控制”中选择一项，对照下面的颜色查看布局的影响。模拟结果用于比较方案，实际环境可能不同。" : "Choose a layer in the workspace and use the colors below to compare layouts. Real conditions may differ."}
        />
        <Card className="divide-y divide-slate-200 px-5 sm:px-7">
          {project.simulationRuleSet.layers.map((layer) => {
            const scale = getAnalysisColorScale(project, layer.id);
            const labels = scale.discrete
              ? (zh ? ["受遮挡", "部分可见", "可见"] : ["Blocked", "Partly visible", "Visible"])
              : scale.stops.map((stop) => zh ? stop.label.replace(" h", " 小时") : stop.label);
            return (
              <section key={layer.id} className="grid items-start gap-3 py-6 md:grid-cols-[9rem_1fr_15rem] md:gap-6">
                <div>
                  <h2 className="font-semibold">{t(layer.name)}</h2>
                  {layer.estimated && <span className="text-xs text-amber-800">{zh ? "估算值" : "Estimate"}</span>}
                  {layer.mock && <span className="text-xs text-amber-800">{zh ? "示例数据" : "Sample data"}</span>}
                </div>
                <div>
                  <p className="text-sm leading-6 text-slate-700">{tips[layer.id] ?? t(layer.description)}</p>
                  <details className="mt-2 text-xs leading-5 text-slate-500">
                    <summary className="cursor-pointer font-medium text-blue-700">{zh ? "查看模拟方法" : "Simulation method"}</summary>
                    <p className="mt-2">{t(layer.description)}</p>
                    <p>{layer.id} · {t(layer.legend)}</p>
                  </details>
                </div>
                {tips[layer.id] && <div>
                  {scale.discrete ? (
                    <div className="flex h-2 gap-1">{scale.stops.map((stop) => <span key={stop.value} className="flex-1 rounded-sm" style={{ backgroundColor: stop.color }} />)}</div>
                  ) : <div className="h-2 rounded-sm" style={{ background: `linear-gradient(to right, ${scale.stops.map((stop) => stop.color).join(", ")})` }} />}
                  <div className="mt-2 flex justify-between text-xs text-slate-600">{labels.map((value) => <span key={value}>{value}</span>)}</div>
                </div>}
              </section>
            );
          })}
        </Card>
        <Button className="mt-6" href={`/projects/${project.id}/studio`}>{zh ? "打开设计工作台" : "Open Studio"}</Button>
      </div>
    </>
  );
}
