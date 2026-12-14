"use client";

import { ArrowDown, ArrowRight, ChevronRight, Boxes, ChartNoAxesCombined, FileText, Layers, MessageSquare, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LocalStorageDesignRepository } from "@/repositories";
import type { Design } from "@/domain/design";
import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectCover } from "@/components/ui/ProjectCover";
import { Button } from "@/components/ui/Button";

const capabilities = [
  { id: "units", title: { zh: "空间单元库", en: "Space Unit Library" }, short: { zh: "管理可放置的建筑、景观和活动单元。", en: "Manage placeable building, landscape, and activity units." }, what: { zh: "查看每个单元占几格、有多高，以及它的绿化和开放空间比例。", en: "The library turns site elements into understandable and reusable SpaceUnits." }, action: { zh: "浏览单元属性，在设计工作台中选择并放置。", en: "Browse properties, select a unit, and place it on the Studio grid." }, relation: { zh: "单元的类型、占地和高度都会影响方案评分和环境分析。", en: "It is the base input for layout work, scoring, and simulation feedback." }, href: "/projects/dtwin-student-community/units", icon: Boxes },
  { id: "studio", title: { zh: "设计工作台", en: "Studio Workspace" }, short: { zh: "在 2D 网格和 3D 视图中组织空间方案。", en: "Compose spatial layouts in 2D and 3D views." }, what: { zh: "在工作台布置、检查和保存你的设计。", en: "Studio is the main project workspace for placing, checking, and saving layouts." }, action: { zh: "选择空间单元，在网格中放置并查看冲突、评分和图层。", en: "Select units, place them on the grid, and inspect conflicts, scores, and layers." }, relation: { zh: "保存不同布局，方便参与者对照讨论。", en: "It turns participant ideas into comparable design layouts." }, href: "/projects/dtwin-student-community/studio", icon: Layers },
  { id: "scoring", title: { zh: "评分规则", en: "Score Rules" }, short: { zh: "查看各项指标及其权重。", en: "Explain layout performance through spatial indicators." }, what: { zh: "评分规则展示当前五维指标结构与公式引用。", en: "Score rules show the current five-dimension structure and its formula references." }, action: { zh: "理解方案得分并据此迭代空间布局。", en: "Understand why a layout scores high or low and iterate accordingly." }, relation: { zh: "比较各项得分，找出不同设计的取舍。", en: "Scoring connects spatial arrangement with decision discussion." }, href: "/projects/dtwin-student-community/rules", icon: ChartNoAxesCombined },
  { id: "simulation", title: { zh: "模拟规则", en: "Simulation Rules" }, short: { zh: "了解日照、风环境和绿化图层。", en: "Use layers for sunlight, wind, greenery, and similar feedback." }, what: { zh: "模拟规则定义设计工作台可用的环境分析图层。", en: "Simulation rules define the environmental feedback layers available in the workspace." }, action: { zh: "切换图层，观察方案带来的空间影响。", en: "Toggle layers to inspect likely spatial impacts." }, relation: { zh: "对照图层，找出需要调整的空间。", en: "It gives participants a shared language for discussing layouts." }, href: "/projects/dtwin-student-community/sim", icon: SlidersHorizontal },
  { id: "gallery", title: { zh: "方案库", en: "Design Gallery" }, short: { zh: "保存、查看并比较浏览器中的方案。", en: "Save, review, and compare layouts in this browser." }, what: { zh: "方案库读取浏览器中保存的设计版本。", en: "The gallery reads design versions saved in this browser." }, action: { zh: "回看方案及其评分结果。", en: "Revisit layouts and their evaluation results." }, relation: { zh: "从已保存的版本重新进入设计工作台，继续修改。", en: "It supports iterative participation instead of one-time submission." }, href: "/projects/dtwin-student-community/gallery", icon: FileText },
  { id: "members", title: { zh: "成员与参与", en: "Members and Participation" }, short: { zh: "查看项目的参与方式与提交约定。", en: "Review project participation and submission conventions." }, what: { zh: "成员页面说明当前项目的参与方式。", en: "Members describes the participation options available for this project." }, action: { zh: "了解项目中的参与和提交约定。", en: "Understand the participation conventions for this project." }, relation: { zh: "提交前，确认自己的参与角色和署名方式。", en: "It keeps participation information alongside the spatial design workflow." }, href: "/projects/dtwin-student-community/members", icon: MessageSquare }
];

const example = "/projects/dtwin-student-community";

const flow = [
  { zh: "选一个建筑或景观", en: "Choose a building or landscape" },
  { zh: "点击空白格放置", en: "Click an empty cell to place it" },
  { zh: "查看评分与分析图层", en: "Review scores and analysis layers" },
  { zh: "在方案库找回保存的设计", en: "Save and find it in the gallery" }
];

export function HomePage() {
  const { locale, t } = useLocale();
  const [recent, setRecent] = useState<Design>();
  useEffect(() => {
    const records = new LocalStorageDesignRepository().listDesignRecords();
    setRecent(records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]);
  }, []);
  const [activeId, setActiveId] = useState(capabilities[0].id);
  const [detailId, setDetailId] = useState<string>();
  const detailDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!detailId || !detailDialog.current) return;
    const dialog = detailDialog.current;
    dialog.showModal();
    return () => dialog.close();
  }, [detailId]);
  const active = capabilities.find((item) => item.id === activeId) ?? capabilities[0];
  const detail = capabilities.find((item) => item.id === detailId);

  return (
    <div className="bg-white">
      <section className="page-wrap grid items-center gap-6 pb-8 pt-10 md:grid-cols-[0.85fr_1.15fr] md:gap-8 md:py-9 lg:gap-12 lg:py-10">
        <div>
          <p className="mb-5 flex items-center gap-3 text-xs font-medium tracking-[0.12em] text-slate-600">
            <span aria-hidden className="h-0.5 w-8 bg-blue-600" />
            {locale === "zh" ? "DTwin 学生社区" : "DTwin Student Community"}
          </p>
          <h1 className="text-[clamp(2.125rem,4vw,3.5rem)] font-semibold leading-[1.16] tracking-tight text-slate-950">
            {locale === "zh" ? "设计你的学生社区" : "Design a student community"}
          </h1>
          <p className="mt-5 max-w-[26em] text-pretty text-[15px] leading-7 text-slate-600 lg:text-[17px] lg:leading-8">
            {locale === "zh"
              ? "先选一栋建筑或一处绿地，点一下地图放好它。看看阳光和通风会怎样变化，再试试不同的布局。"
              : "Pick a building or green space and place it on the map. Explore sunlight and wind, then try another arrangement."}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button href={`${example}/studio`} className="min-h-11 px-5">
              {locale === "zh" ? "开始设计" : "Start designing"} <ArrowRight size={17} />
            </Button>
            <Button href={example} variant="secondary" className="min-h-11 px-5">
              {locale === "zh" ? "了解场地" : "Explore the site"}
            </Button>
            <Button href="/templates" variant="ghost">{locale === "zh" ? "查看模板" : "View templates"}</Button>
          </div>
          {recent ? (
            <Link href={`/projects/${recent.projectId}/studio?layoutId=${encodeURIComponent(recent.id)}`} className="mt-6 flex max-w-md items-center gap-3 border-t border-slate-200 pt-4 text-sm hover:text-blue-700">
              <span className="shrink-0 text-slate-500">{locale === "zh" ? "继续上次保存的方案" : "Resume last save"}</span>
              <span className="truncate font-semibold">{recent.title}</span>
              <ArrowRight size={15} className="shrink-0" />
            </Link>
          ) : (
            <p className="mt-4 text-xs leading-5 text-slate-500">{locale === "zh" ? "无需注册。设计保存在当前浏览器中。" : "No sign-in needed. Designs stay in this browser."}</p>
          )}
        </div>
        <ProjectCover src="/placeholders/dtwin-cover.svg" sizes="(max-width: 767px) 100vw, (max-width: 1280px) 55vw, 675px" priority />
      </section>

      <section className="page-wrap pb-10">
        <div className="flex items-center justify-between gap-4 border-b border-slate-300 pb-4">
          <h2 className="section-heading">{locale === "zh" ? "项目工具" : "Project tools"}</h2>
          <a href="#platform-flow" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-blue-700">
            {locale === "zh" ? "如何上手" : "Explore workflow"} <ArrowDown size={15} />
          </a>
        </div>
        <div className="grid gap-x-8 md:grid-cols-2 lg:grid-cols-3 lg:gap-x-12">
          {capabilities.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-haspopup="dialog"
              onMouseEnter={() => setActiveId(item.id)}
              onFocus={() => setActiveId(item.id)}
              onClick={() => setDetailId(item.id)}
              className={`module-row group ${activeId === item.id ? "border-blue-500 text-blue-700" : ""}`}
            >
              <item.icon size={25} strokeWidth={1.6} className="shrink-0" />
              <span>
                <span className="block font-semibold">{t(item.title)}</span>
                <span className="mt-1 block text-[13px] leading-5 text-slate-500">{t(item.short)}</span>
              </span>
              <ChevronRight className="ml-auto shrink-0 text-slate-400 group-hover:text-blue-700" size={17} />
            </button>
          ))}
        </div>
        <p className="mt-5 min-h-12 text-sm leading-6 text-slate-600 md:min-h-6">
          <strong className="mr-3 border-r border-slate-300 pr-3 font-medium text-slate-900">{t(active.title)}</strong>
          {t(active.what)}
        </p>
      </section>

      <section id="platform-flow" className="scroll-mt-20 border-t border-slate-200 bg-slate-50 py-10">
        <div className="page-wrap">
          <div className="flex items-center justify-between gap-3">
            <h2 className="section-heading">{locale === "zh" ? "第一次设计" : "Your first design"}</h2>
            <Link href="/docs" className="text-sm font-medium text-blue-700 hover:underline">{locale === "zh" ? "查看操作指南" : "Read the guide"} →</Link>
          </div>
          <ol className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {flow.map((step, index) => (
              <li key={step.en} className="flex items-baseline gap-3 text-sm text-slate-700">
                <span className="font-mono text-xs text-blue-700">0{index + 1}</span>
                {t(step)}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {detail ? (
        <dialog ref={detailDialog} aria-labelledby="feature-name" onCancel={() => setDetailId(undefined)}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg bg-white p-6 shadow-panel backdrop:bg-slate-950/35">
            <div className="flex items-center justify-between gap-4">
              <h2 id="feature-name" className="section-heading">{t(detail.title)}</h2>
              <button type="button" aria-label={locale === "zh" ? "关闭详情" : "Close details"} onClick={() => setDetailId(undefined)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-950">
                <X size={18} />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
              <p>{t(detail.what)}</p>
              <p>{t(detail.action)}</p>
              <p>{t(detail.relation)}</p>
            </div>
            <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-5">
              <Button variant="secondary" onClick={() => setDetailId(undefined)}>{locale === "zh" ? "关闭" : "Close"}</Button>
              <Button href={detail.href}>{locale === "zh" ? `打开${t(detail.title)}` : `Open ${t(detail.title)}`} <ArrowRight size={15} /></Button>
            </div>
        </dialog>
      ) : null}
    </div>
  );
}
