"use client";

import { ArrowRight, LayoutTemplate } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";

export function ProjectWizardPage() {
  const { locale } = useLocale();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SectionTitle
        eyebrow={locale === "zh" ? "选择模板" : "Choose a template"}
        title={locale === "zh" ? "从模板开始" : "Start from a template"}
        description={locale === "zh" ? "选择一个已配置的项目模板，直接进入空间方案工作区。" : "Choose a configured project template and open its spatial design workspace."}
      />
      <div className="grid gap-5 md:grid-cols-2">
        <Card className="p-6">
          <div className="flex items-start gap-4">
            <div className="rounded-xl bg-blue-50 p-3 text-blue-700"><LayoutTemplate size={24} /></div>
            <div>
              <h2 className="text-lg font-bold text-slate-950">{locale === "zh" ? "DTwin 学生社区" : "DTwin Student Community"}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{locale === "zh" ? "包含场地网格、空间单元库、评分规则和环境模拟配置。" : "Includes a site grid, SpaceUnit library, scoring rules, and environmental simulation settings."}</p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button href="/projects/dtwin-student-community"><ArrowRight size={16} />{locale === "zh" ? "进入模板项目" : "Open template project"}</Button>
            <Button href="/templates" variant="secondary">{locale === "zh" ? "查看模板库" : "Browse templates"}</Button>
          </div>
        </Card>
        <Card className="p-6">
          <h2 className="text-lg font-bold text-slate-950">{locale === "zh" ? "模板使用方式" : "Using a template"}</h2>
          <ol className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
            <li>1. {locale === "zh" ? "进入模板项目并查看场地与空间单元。" : "Open the template project and review its site and SpaceUnits."}</li>
            <li>2. {locale === "zh" ? "在工作区中布置、比较和保存方案。" : "Arrange, compare, and save layouts in the workspace."}</li>
            <li>3. {locale === "zh" ? "通过方案库查看已保存的设计版本。" : "Review saved design versions in the gallery."}</li>
          </ol>
        </Card>
      </div>
    </div>
  );
}