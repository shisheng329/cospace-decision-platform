"use client";

import { CheckCircle2, Eye, Plus } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { ProjectTemplate } from "@/domain/types";

const categories = [
  { zh: "全部", en: "All" },
  { zh: "学生社区", en: "Student community" },
  { zh: "校园空间", en: "Campus space" },
  { zh: "社区更新", en: "Community renewal" },
  { zh: "公园景观", en: "Park landscape" },
  { zh: "街区更新", en: "Block renewal" },
  { zh: "空白模板", en: "Blank template" }
];

export function TemplatesPage({ templates }: { templates: ProjectTemplate[] }) {
  const { locale, t, ui } = useLocale();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SectionTitle
        eyebrow={locale === "zh" ? "模板库" : "Template Library"}
        title={locale === "zh" ? "模板库" : "Templates"}
        description={locale === "zh" ? "模板用于复制项目结构。第一版提供 DTwin 学生社区模板和空白网格模板。" : "Templates copy a project structure. This version includes the DTwin student community template and a blank grid placeholder."}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {categories.map((category, index) => (
          <span key={category.en} className={`rounded-full border px-3 py-1 text-xs font-semibold ${index === 0 ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-500"}`}>{t(category)}</span>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {templates.map((template) => (
          <Card key={template.id} className="p-5">
            <div className="mb-4 h-36 rounded-lg border border-slate-200 bg-slate-100 p-4">
              <div className="flex h-full items-center justify-center rounded-md bg-white text-sm font-semibold text-slate-500">{t(template.name)}</div>
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">{t(template.name)}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">{t(template.description)}</p>
              </div>
              {template.mock ? <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">{ui("mock")}</span> : null}
            </div>
            <div className="mt-4 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
              {[
                [{ zh: "包含场地", en: "Site included" }, template.containsSite],
                [{ zh: "空间单元", en: "SpaceUnits" }, template.containsSpaceUnits],
                [{ zh: "评分体系", en: "Scoring rules" }, template.containsScoringRuleSet],
                [{ zh: "模拟规则", en: "Simulation rules" }, template.containsSimulationRuleSet]
              ].map(([label, enabled]) => (
                <div key={(label as { en: string }).en} className="flex items-center gap-2">
                  <CheckCircle2 size={14} className={enabled ? "text-emerald-500" : "text-slate-300"} />
                  {t(label as { zh: string; en: string })}
                </div>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <Button href={`/projects/${template.projectId}`} variant="secondary"><Eye size={16} />{locale === "zh" ? "预览模板" : "Preview template"}</Button>
              <Button href="/projects/new"><Plus size={16} />{locale === "zh" ? "基于此模板创建" : "Create from template"}</Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
