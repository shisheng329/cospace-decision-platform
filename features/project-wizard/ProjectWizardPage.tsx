"use client";

import { UploadCloud } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";

const steps = [
  { zh: "项目信息", en: "Project info" },
  { zh: "选择模板", en: "Choose template" },
  { zh: "场地与底图", en: "Site and basemap" },
  { zh: "网格设置", en: "Grid settings" },
  { zh: "allowedCells 设置", en: "allowedCells setup" },
  { zh: "空间单元模式", en: "SpaceUnit mode" },
  { zh: "评分体系", en: "Scoring system" },
  { zh: "模拟规则", en: "Simulation rules" },
  { zh: "参与方式", en: "Participation" },
  { zh: "创建完成", en: "Finish" }
];

export function ProjectWizardPage() {
  const { locale, t } = useLocale();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SectionTitle eyebrow="Project Wizard" title={locale === "zh" ? "创建项目向导" : "Create project wizard"} description={locale === "zh" ? "Prototype 0.1 只提供结构和上传控件占位，不接真实存储。" : "Prototype 0.1 only provides structure and upload placeholders; no real storage is connected."} />
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <Card className="p-3">
          {steps.map((step, index) => (
            <div key={step.en} className={`mb-1 rounded-lg px-3 py-2 text-sm font-semibold ${index === 0 ? "bg-blue-50 text-blue-700" : "text-slate-500"}`}>{index + 1}. {t(step)}</div>
          ))}
        </Card>
        <Card className="p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">{locale === "zh" ? "项目名称" : "Project name"}<input className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder={locale === "zh" ? "例如：社区公共空间协同决策项目" : "Example: Community public space decision project"} /></label>
            <label className="text-sm font-semibold text-slate-700">{locale === "zh" ? "项目类型" : "Project type"}<input className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder="student-community / campus / park" /></label>
            <label className="text-sm font-semibold text-slate-700 md:col-span-2">{locale === "zh" ? "项目简介" : "Project brief"}<textarea className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder={locale === "zh" ? "描述项目背景、参与对象和决策目标" : "Describe project context, participants, and decision goals"} /></label>
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center md:col-span-2">
              <UploadCloud className="mx-auto mb-3 text-slate-400" />
              <div className="font-semibold">{locale === "zh" ? "场地底图 / 封面图上传占位" : "Basemap / cover upload placeholder"}</div>
              <p className="mt-2 text-sm text-slate-500">{locale === "zh" ? "Prototype 0.1 暂不支持真实上传，请使用内置模板或 mock data。" : "Prototype 0.1 does not support real upload yet. Use a built-in template or mock data."}</p>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button href="/projects/dtwin-student-community">{locale === "zh" ? "使用 DTwin 模板" : "Use DTwin template"}</Button>
            <Button href="/templates" variant="secondary">{locale === "zh" ? "返回模板库" : "Back to templates"}</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
