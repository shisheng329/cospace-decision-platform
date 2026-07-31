"use client";

import Link from "next/link";
import { ArrowRight, Box, CalendarClock, CheckCircle2, Gauge, Grid3X3, Layers, Ruler, Users } from "lucide-react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

const modules = [
  { suffix: "/studio", title: { zh: "Studio 工作台", en: "Studio Workspace" }, desc: { zh: "摆放 SpaceUnit、查看评分和模拟反馈。", en: "Place SpaceUnits and review scoring and simulation feedback." }, icon: Layers },
  { suffix: "/units", title: { zh: "空间单元", en: "Space Units" }, desc: { zh: "浏览项目可用 SpaceUnit 与 BaseUnit。", en: "Browse available SpaceUnits and BaseUnits." }, icon: Box },
  { suffix: "/rules", title: { zh: "评分规则", en: "Score Rules" }, desc: { zh: "查看五维指标和 mock 公式边界。", en: "Inspect dimensions, indicators, and mock formula boundaries." }, icon: Gauge },
  { suffix: "/sim", title: { zh: "模拟规则", en: "Simulation Rules" }, desc: { zh: "查看可用图层和示意反馈。", en: "Review available layers and placeholder feedback." }, icon: Grid3X3 },
  { suffix: "/gallery", title: { zh: "方案库", en: "Design Gallery" }, desc: { zh: "查看本地保存的方案。", en: "Review locally saved layouts." }, icon: Users }
];

const flowZh = ["选择或理解项目模板", "在工作台中布置空间单元", "查看评分和图层反馈", "保存方案并继续讨论"];
const flowEn = ["Understand the project template", "Place SpaceUnits in Studio", "Review scores and layer feedback", "Save layouts and continue discussion"];

export function ProjectHomePage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const stats = [
    { label: locale === "zh" ? "场地尺寸" : "Site size", value: `${project.site.widthM}m x ${project.site.heightM}m`, icon: Ruler },
    { label: locale === "zh" ? "网格尺寸" : "Grid", value: `${project.grid.cols} x ${project.grid.rows}`, icon: Grid3X3 },
    { label: locale === "zh" ? "空间单元" : "SpaceUnits", value: `${project.spaceUnits.length}`, icon: Box },
    { label: locale === "zh" ? "评分维度" : "Score dimensions", value: `${project.scoringRuleSet.dimensions.length}`, icon: Gauge }
  ];

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <section className="mb-6 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
          <Card className="p-6">
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{project.status}</span>
              <span className="rounded-full bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{locale === "zh" ? "真实资源 / 测试评分" : "Real assets / Test scoring"}</span>
              <span className="rounded-full bg-blue-50 px-2 py-1 font-bold text-blue-700">{locale === "zh" ? "方案共创阶段" : "Co-design phase"}</span>
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-950">{t(project.name)}</h1>
            <p className="mt-3 max-w-4xl text-sm leading-6 text-slate-500">{t(project.description)}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button href={`/projects/${project.id}/studio`}>{locale === "zh" ? "进入 Studio 工作台" : "Open Studio"} <ArrowRight size={16} /></Button>
              <Button href={`/projects/${project.id}/gallery`} variant="secondary">{locale === "zh" ? "查看方案库" : "View gallery"}</Button>
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><CalendarClock size={18} /> {locale === "zh" ? "当前阶段" : "Current phase"}</div>
            <p className="mt-3 text-sm leading-6 text-slate-500">
              {locale === "zh"
                ? "当前项目已接入真实场地、Base Unit、Space Unit、模型和 platform_v2 五维十二指标评估；日照、通风和视觉通透性为确定性简化评估。暂不接真实后端、登录或高精度仿真。"
                : "This project uses real site, BaseUnit, SpaceUnit, and model assets with platform_v2 evaluation. Sunlight, wind, and visibility are deterministic simplified evaluations; backend, login, and high-fidelity simulation are not connected yet."}
            </p>
            <p className="mt-3 text-xs text-slate-400">{locale === "zh" ? "最近更新时间" : "Updated"}: {new Date(project.updatedAt).toLocaleString()}</p>
          </Card>
        </section>

        <section className="mb-6 grid gap-3 md:grid-cols-4">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label} className="p-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Icon size={17} /></span>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{stat.label}</div>
                    <div className="text-lg font-bold">{stat.value}</div>
                  </div>
                </div>
              </Card>
            );
          })}
        </section>

        <section className="grid gap-4 lg:grid-cols-[0.82fr_1.18fr]">
          <Card className="p-5">
            <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "参与流程" : "Participation flow"}</div>
            <div className="mt-4 space-y-3">
              {(locale === "zh" ? flowZh : flowEn).map((item, index) => (
                <div key={item} className="flex gap-3 rounded-lg bg-slate-50 p-3 text-sm">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{index + 1}</span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "已启用模块" : "Enabled modules"}</div>
                <h2 className="mt-1 text-xl font-bold">{locale === "zh" ? "下一步建议进入 Studio" : "Next step: open Studio"}</h2>
              </div>
              <CheckCircle2 className="text-emerald-500" size={22} />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {modules.map((module) => {
                const Icon = module.icon;
                return (
                  <Link key={module.suffix} href={`/projects/${project.id}${module.suffix}`} className="rounded-lg border border-slate-200 bg-slate-50 p-3 transition hover:border-blue-200 hover:bg-white">
                    <div className="flex items-center gap-2 text-sm font-bold"><Icon size={16} className="text-blue-600" /> {t(module.title)}</div>
                    <p className="mt-2 text-xs leading-5 text-slate-500">{t(module.desc)}</p>
                  </Link>
                );
              })}
            </div>
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-white p-3 text-xs leading-5 text-slate-500">
              {locale === "zh" ? "最近活动仍为占位：真实多人协作、评论和提交流将在后续阶段确认后接入。" : "Recent activity is still a placeholder: collaboration, comments, and submission flows will be connected after later confirmation."}
            </div>
          </Card>
        </section>
      </div>
    </>
  );
}