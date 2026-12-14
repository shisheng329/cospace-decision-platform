"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/Card";

const steps = [
  {
    title: { zh: "选择建筑或景观", en: "Pick a building or landscape" },
    body: { zh: "工作台里，每种可放置的建筑或景观都叫“空间单元”。先在单元库里选择“学习与活动空间”。它占两格，留出上下相邻的两块空地。", en: "Each building or landscape is a space unit. Choose Learning & Activity Space in the library. It needs two vertically adjacent empty cells." }
  },
  {
    title: { zh: "在地图上放置和调整", en: "Place and adjust" },
    body: { zh: "切到 2D，点击白色空地放置。还想放同一种？再点一处空地。点“结束放置”后，选中地图上的单元即可旋转、复制或锁定。拖动可移动，点撤销可回到上一步。", en: "In 2D, click open ground to place a unit. Click again to add another. Finish placing, then select a unit to rotate, duplicate or lock it. Drag to move and use Undo to step back." }
  },
  {
    title: { zh: "看懂方案的变化", en: "Read the results" },
    body: { zh: "放置后会自动评分。点一个评分维度看细项，再在图层控制中选择日照或风环境，对照图例查看不同位置。结果用于比较设计，日照和风环境是估算值。", en: "Scores update after placement. Select a dimension to see its indicators. Choose sunlight or wind under Layers and read the legend. These estimates help compare design options." }
  },
  {
    title: { zh: "保存，再试另一种布局", en: "Save and explore alternatives" },
    body: { zh: "点“保存方案”，填写方案标题和昵称。再次保存会产生新版本。去方案库查看、比较或继续编辑。方案保存在当前浏览器，复制网址不会把设计发给别人。", en: "Use Save layout, enter a title and nickname, then save again to create a new version. Reopen or compare designs in the gallery. Page links do not transfer local designs." }
  }
];

export function DocsPage() {
  const { locale, t } = useLocale();
  return (
    <div className="page-wrap max-w-4xl py-10">
      <SectionTitle title={locale === "zh" ? "第一次设计" : "Your first design"} description={locale === "zh" ? "从一栋楼开始，试试它放在哪里更合适。" : "Start with one building and find a good location for it."} />
      <ol className="divide-y divide-slate-200 border-y border-slate-200">
        {steps.map((step, index) => (
          <li key={step.title.en} className="flex gap-5 py-5">
            <span className="font-mono text-blue-700">0{index + 1}</span>
            <div>
              <h2 className="font-semibold">{t(step.title)}</h2>
              <p className="mt-2 text-sm leading-7 text-slate-600">{t(step.body)}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="my-6 flex flex-wrap gap-3">
        <Button href="/projects/dtwin-student-community/studio">{locale === "zh" ? "打开设计工作台" : "Open Studio"}</Button>
        <Button href="/projects/dtwin-student-community/gallery" variant="secondary">{locale === "zh" ? "查看方案库" : "Open gallery"}</Button>
      </div>
      <details className="text-sm leading-7 text-slate-600">
        <summary className="cursor-pointer font-medium text-slate-800">{locale === "zh" ? "快捷键和更多帮助" : "Shortcuts and more help"}</summary>
        <p className="mt-2">{locale === "zh" ? "Esc 退出放置或取消选择，R 旋转选中的单元，Delete 删除，Ctrl + Z 撤销，Ctrl + Shift + Z 重做。鼠标滚轮缩放，中键拖动平移。" : "Esc cancels placement or selection. R rotates a selected unit. Delete removes it. Ctrl + Z undoes and Ctrl + Shift + Z redoes. Scroll to zoom, middle-drag to pan."}</p>
        <p className="mt-2 text-xs">{locale === "zh" ? "项目技术文档" : "Technical documentation"} · docs/design-system.md · docs/deployment.md · docs/ui-interaction-spec.md</p>
      </details>
    </div>
  );
}
