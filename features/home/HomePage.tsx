import { ArrowRight, Boxes, FilePlus2, Grid3X3, LayoutTemplate, Share2, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";

const capabilities = [
  { title: "创建空间决策项目", icon: FilePlus2 },
  { title: "上传场地与网格", icon: Grid3X3 },
  { title: "配置空间单元", icon: Boxes },
  { title: "设置评分规则", icon: SlidersHorizontal },
  { title: "邀请用户共创", icon: Share2 },
  { title: "比较方案与导出结果", icon: LayoutTemplate }
];

const steps = ["选择模板 / 创建项目", "设置场地和网格", "上传空间单元", "配置评分与模拟", "邀请参与者", "生成并比较方案"];

export function HomePage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <section className="grid min-h-[420px] content-center gap-8 py-8 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <div className="mb-4 inline-flex rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">Prototype 0.1 / Mock Data</div>
          <h1 className="text-5xl font-extrabold tracking-tight text-slate-950">CoSpace Decision Platform</h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">一个以 Project 为核心的可配置线上参与式空间决策平台。</p>
          <p className="mt-2 max-w-2xl text-base leading-7 text-slate-500">A configurable participatory spatial decision platform for creating projects, placing spatial units, running mock feedback, and comparing design layouts.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button href="/projects/new">开始创建项目 <ArrowRight size={16} /></Button>
            <Button href="/templates" variant="secondary">查看模板库</Button>
            <Button href="/projects/dtwin-student-community" variant="secondary">打开 DTwin 示例项目</Button>
          </div>
        </div>
        <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-panel">
          {capabilities.map((item) => (
            <div key={item.title} className="flex items-center gap-3 rounded-lg border border-slate-100 bg-slate-50 px-4 py-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <item.icon size={18} />
              </span>
              <span className="text-sm font-semibold text-slate-700">{item.title}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="py-8">
        <SectionTitle eyebrow="Templates" title="内置模板" description="DTwin 学生社区模板是第一个示范模板；空白网格模板作为未来创建向导占位。" />
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-5">
            <div className="text-xs font-bold uppercase tracking-widest text-blue-600">Student Community</div>
            <h2 className="mt-2 text-xl font-bold">DTwin 学生社区模板</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">包含 216m x 156m 场地、18 x 13 网格、SpaceUnit、评分规则和模拟图层 mock 数据。</p>
            <Button href="/projects/dtwin-student-community" className="mt-4">进入项目</Button>
          </Card>
          <Card className="p-5">
            <div className="text-xs font-bold uppercase tracking-widest text-slate-400">Blank</div>
            <h2 className="mt-2 text-xl font-bold">空白网格模板</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">创建向导占位模板，Prototype 0.1 暂不接真实上传。</p>
            <Button href="/projects/new" variant="secondary" className="mt-4">查看占位向导</Button>
          </Card>
        </div>
      </section>

      <section className="py-8">
        <SectionTitle eyebrow="Flow" title="使用流程" />
        <div className="grid gap-3 md:grid-cols-3">
          {steps.map((step, index) => (
            <Card key={step} className="p-4">
              <div className="text-xs font-bold text-blue-600">Step {index + 1}</div>
              <div className="mt-2 text-sm font-semibold">{step}</div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
