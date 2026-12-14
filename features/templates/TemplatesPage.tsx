"use client";

import { useState } from "react";
import { CheckCircle2, Eye, Plus } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectCover } from "@/components/ui/ProjectCover";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { ProjectTemplate } from "@/domain/types";

const categoryNames: Record<string, { zh: string; en: string }> = {
  "student-community": { zh: "学生社区", en: "Student community" },
  "campus-space": { zh: "校园空间", en: "Campus space" },
  "community-renewal": { zh: "社区更新", en: "Community renewal" },
  "park-landscape": { zh: "公园景观", en: "Park landscape" },
  "block-renewal": { zh: "街区更新", en: "Block renewal" },
  blank: { zh: "空白模板", en: "Blank template" }
};

export function TemplatesPage({ templates }: { templates: ProjectTemplate[] }) {
  const { locale, t } = useLocale();
  const [filter, setFilter] = useState("all");
  const available = templates.filter((template) => template.projectId !== "blank-grid");
  const categories = ["all", ...new Set(available.map((template) => template.category))];

  return (
    <div className="page-wrap py-9 sm:py-12">
      <SectionTitle
        title={locale === "zh" ? "模板库" : "Templates"}
        description={locale === "zh" ? "查看模板包含的场地、空间单元和规则配置。" : "Explore the site, space units and rules included in each template."}
      />
      <div className="mb-5 mt-8 flex flex-wrap gap-x-6 gap-y-2 border-b border-slate-200 text-[13px] text-slate-500">
        {categories.map((category) => (
          <button key={category} type="button" aria-pressed={category === filter} onClick={() => setFilter(category)} className="border-b-2 border-transparent py-2.5 hover:text-blue-700 aria-pressed:border-blue-600 aria-pressed:font-semibold aria-pressed:text-blue-700">
            {category === "all" ? (locale === "zh" ? "全部" : "All") : categoryNames[category] ? t(categoryNames[category]) : category}
          </button>
        ))}
      </div>
      <div className="grid gap-5">
        {available.filter((template) => filter === "all" || filter === template.category).map((template) => (
          <Card key={template.id} className="flex flex-col gap-6 p-5 sm:p-7 md:flex-row md:items-center md:gap-10">
            <div className="w-full shrink-0 md:w-[32%]">
              <ProjectCover src={template.coverImage} sizes="(max-width: 767px) 90vw, 360px" />
            </div>
            <div>
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t(template.name)}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{t(template.description)}</p>
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-3 text-[13px] text-slate-600">
                {([
                  [{ zh: "包含场地", en: "Site included" }, template.containsSite],
                  [{ zh: "空间单元", en: "Space units" }, template.containsSpaceUnits],
                  [{ zh: "评分体系", en: "Scoring rules" }, template.containsScoringRuleSet],
                  [{ zh: "模拟规则", en: "Simulation rules" }, template.containsSimulationRuleSet]
                ] as const).map(([label, enabled]) => (
                  <div key={label.en} className="flex items-center gap-1.5">
                    <CheckCircle2 size={15} className={enabled ? "text-emerald-600" : "text-slate-300"} />
                    {t(label)}
                  </div>
                ))}
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button href={`/projects/${template.projectId}`} variant="secondary"><Eye size={16} />{locale === "zh" ? "预览模板" : "Preview template"}</Button>
                <Button href="/projects/new"><Plus size={16} />{locale === "zh" ? "使用此模板" : "Use template"}</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
