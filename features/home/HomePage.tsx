"use client";

import { ArrowRight, Boxes, ChartNoAxesCombined, FileText, Layers, MessageSquare, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";

const capabilities = [
  {
    id: "units",
    title: { zh: "空间单元库", en: "Space Unit Library" },
    short: { zh: "管理可被摆放的建筑、景观和活动单元。", en: "Manage placeable building, landscape, and activity units." },
    what: { zh: "空间单元库把复杂场地要素拆成可理解、可比较、可重复摆放的 SpaceUnit。", en: "The library turns site elements into understandable and reusable SpaceUnits." },
    action: { zh: "用户可以浏览单元属性、选择单元，并在 Studio 中放置到网格。", en: "Users browse properties, select a unit, and place it on the Studio grid." },
    relation: { zh: "它是方案共创的基础输入，决定后续评分和模拟反馈的对象。", en: "It is the base input for co-design, scoring, and simulation feedback." },
    href: "/projects/dtwin-student-community/units",
    icon: Boxes
  },
  {
    id: "studio",
    title: { zh: "协同工作台", en: "Studio Workspace" },
    short: { zh: "在 2D 网格和示意 3D 中组织空间方案。", en: "Compose spatial layouts in 2D and mock 3D views." },
    what: { zh: "Studio 是项目内的主要操作界面，用于摆放、检查和保存方案。", en: "Studio is the main project workspace for placing, checking, and saving layouts." },
    action: { zh: "用户选择空间单元，点击网格放置，并查看冲突、评分和图层反馈。", en: "Users select units, place them on the grid, and inspect conflicts, scores, and layers." },
    relation: { zh: "它把参与者的空间想法转化为可比较的方案。", en: "It turns participant ideas into comparable design layouts." },
    href: "/projects/dtwin-student-community/studio",
    icon: Layers
  },
  {
    id: "scoring",
    title: { zh: "评分规则", en: "Score Rules" },
    short: { zh: "用 mock 指标解释方案表现。", en: "Explain layout performance through mock indicators." },
    what: { zh: "评分规则展示当前五维指标结构，Prototype 0.1 中仍是 mock 公式。", en: "Score rules show the current five-dimension structure with mock formulas in v0.1." },
    action: { zh: "用户可以理解方案为什么得分高或低，并据此迭代布局。", en: "Users understand why a layout scores high or low and iterate accordingly." },
    relation: { zh: "评分把空间布置和决策讨论连接起来。", en: "Scoring connects spatial arrangement with decision discussion." },
    href: "/projects/dtwin-student-community/rules",
    icon: ChartNoAxesCombined
  },
  {
    id: "simulation",
    title: { zh: "模拟规则", en: "Simulation Rules" },
    short: { zh: "用图层表达日照、动线、绿化等反馈。", en: "Use layers for sunlight, circulation, greenery, and similar feedback." },
    what: { zh: "模拟规则定义可查看的反馈图层；当前结果是规则演示，不是真实 CFD。", en: "Simulation rules define visible feedback layers; current results are rule demos, not CFD." },
    action: { zh: "用户切换图层，观察方案可能带来的空间影响。", en: "Users toggle layers to inspect likely spatial impacts." },
    relation: { zh: "它帮助参与者用同一套可解释语言讨论方案。", en: "It gives participants a shared language for discussing layouts." },
    href: "/projects/dtwin-student-community/sim",
    icon: SlidersHorizontal
  },
  {
    id: "gallery",
    title: { zh: "方案库", en: "Design Gallery" },
    short: { zh: "保存、查看和比较本地方案。", en: "Save, review, and compare local layouts." },
    what: { zh: "方案库读取浏览器 localStorage 中保存的 DesignLayout。", en: "The gallery reads DesignLayouts saved in browser localStorage." },
    action: { zh: "用户可以回看自己的方案和 platform_v2 可解释评估结果。", en: "Users revisit their layouts and explainable platform_v2 evaluation results." },
    relation: { zh: "它支持多轮迭代，而不是一次性提交。", en: "It supports iterative participation instead of one-time submission." },
    href: "/projects/dtwin-student-community/gallery",
    icon: FileText
  },
  {
    id: "discussion",
    title: { zh: "成员与讨论", en: "Members and Discussion" },
    short: { zh: "为后续协作、邀请和讨论预留入口。", en: "Reserve entry points for future collaboration and invitations." },
    what: { zh: "当前成员与讨论仍是占位，不接入真实账号或实时协作。", en: "Members and discussion are placeholders without real accounts or realtime sync." },
    action: { zh: "用户可以理解未来项目参与角色和协作边界。", en: "Users can understand future roles and collaboration boundaries." },
    relation: { zh: "它让平台从单人设计工具扩展到参与式决策流程。", en: "It frames the platform as a participatory decision process, not just a design tool." },
    href: "/projects/dtwin-student-community/members",
    icon: MessageSquare
  }
];

const flow = [
  { zh: "选择模板或进入示例项目", en: "Choose a template or open the demo project" },
  { zh: "在 Studio 中布置空间单元", en: "Place SpaceUnits in Studio" },
  { zh: "查看五维十二指标与评估图层", en: "Review the five-dimension evaluation and layers" },
  { zh: "保存方案并持续迭代", en: "Save and iterate layouts" }
];

export function HomePage() {
  const { locale, t } = useLocale();
  const [activeId, setActiveId] = useState(capabilities[0].id);
  const [detailId, setDetailId] = useState<string>();
  const active = capabilities.find((item) => item.id === activeId) ?? capabilities[0];
  const detail = capabilities.find((item) => item.id === detailId);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <section className="grid min-h-[520px] items-center gap-10 py-8 lg:grid-cols-[1.02fr_0.98fr]">
        <div>
          <div className="mb-4 inline-flex rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">{locale === "zh" ? "真实 DTwin 资源 / 测试评分" : "Real DTwin assets / Test scoring"}</div>
          <h1 className="text-5xl font-extrabold tracking-tight text-slate-950">CoSpace Decision Platform</h1>
          <p className="mt-5 max-w-2xl text-xl font-semibold leading-8 text-slate-700">
            {locale === "zh" ? "面向参与式空间决策的协同工作平台" : "A collaborative workspace for participatory spatial decisions"}
          </p>
          <p className="mt-3 max-w-2xl text-base leading-7 text-slate-500">
            {locale === "zh"
              ? "帮助设计者、管理者和参与者围绕空间单元布置、规则评分、模拟反馈和方案迭代建立共同讨论基础。"
              : "It helps designers, managers, and participants discuss spatial units, rule-based scoring, simulation feedback, and design iteration in one shared workflow."}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button href="/projects/dtwin-student-community">
              {locale === "zh" ? "进入 DTwin 项目" : "Open DTwin project"} <ArrowRight size={16} />
            </Button>
            <Button href="/templates" variant="secondary">{locale === "zh" ? "查看 DTwin 模板" : "View DTwin template"}</Button>
            <Button href="#platform-flow" variant="ghost">{locale === "zh" ? "了解平台流程" : "Explore workflow"}</Button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-panel">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "平台核心流程" : "Core workflow"}</div>
              <h2 className="mt-1 text-lg font-bold">{t(active.title)}</h2>
            </div>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">mock aware</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {capabilities.map((item) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveId(item.id)}
                onFocus={() => setActiveId(item.id)}
                onClick={() => setDetailId(item.id)}
                className={`rounded-lg border p-3 text-left transition ${activeId === item.id ? "border-blue-200 bg-blue-50" : "border-slate-200 bg-slate-50 hover:border-blue-200 hover:bg-white"}`}
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-blue-600 shadow-sm">
                    <item.icon size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900">{t(item.title)}</div>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{t(item.short)}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-600">{t(active.what)}</div>
        </div>
      </section>

      <section id="platform-flow" className="py-8">
        <div className="mb-5">
          <div className="mb-2 text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "工作流程" : "Workflow"}</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-950">{locale === "zh" ? "从空间想法到可比较方案" : "From spatial ideas to comparable layouts"}</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          {flow.map((step, index) => (
            <div key={step.zh} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-xs font-bold text-blue-600">0{index + 1}</div>
              <div className="mt-2 text-sm font-semibold text-slate-800">{t(step)}</div>
            </div>
          ))}
        </div>
      </section>

      {detail ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4">
          <div className="w-full max-w-xl rounded-lg bg-white p-5 shadow-panel">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "功能详情" : "Feature detail"}</div>
                <h2 className="mt-1 text-xl font-bold">{t(detail.title)}</h2>
              </div>
              <button type="button" onClick={() => setDetailId(undefined)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
              <p><strong>{locale === "zh" ? "它是什么：" : "What it is: "}</strong>{t(detail.what)}</p>
              <p><strong>{locale === "zh" ? "用户做什么：" : "What users do: "}</strong>{t(detail.action)}</p>
              <p><strong>{locale === "zh" ? "决策关系：" : "Decision role: "}</strong>{t(detail.relation)}</p>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDetailId(undefined)}>{locale === "zh" ? "关闭" : "Close"}</Button>
              <Button href={detail.href}>{locale === "zh" ? "进入相关页面" : "Open related page"}</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
