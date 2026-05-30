import { UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";

const steps = ["项目信息", "选择模板", "场地与底图", "网格设置", "allowedCells 设置", "空间单元模式", "评分体系", "模拟规则", "参与方式", "创建完成"];

export function ProjectWizardPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SectionTitle eyebrow="Project Wizard" title="创建项目向导" description="Prototype 0.1 只提供结构和上传控件占位，不接真实存储。" />
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <Card className="p-3">
          {steps.map((step, index) => (
            <div key={step} className={`mb-1 rounded-lg px-3 py-2 text-sm font-semibold ${index === 0 ? "bg-blue-50 text-blue-700" : "text-slate-500"}`}>{index + 1}. {step}</div>
          ))}
        </Card>
        <Card className="p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">项目名称<input className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder="例如：社区公共空间协同决策项目" /></label>
            <label className="text-sm font-semibold text-slate-700">项目类型<input className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder="student-community / campus / park" /></label>
            <label className="md:col-span-2 text-sm font-semibold text-slate-700">项目简介<textarea className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder="描述项目背景、参与对象和决策目标" /></label>
            <div className="md:col-span-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
              <UploadCloud className="mx-auto mb-3 text-slate-400" />
              <div className="font-semibold">场地底图 / 封面图上传占位</div>
              <p className="mt-2 text-sm text-slate-500">Prototype 0.1 暂不支持真实上传，请使用内置模板或 mock data。</p>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button href="/projects/dtwin-student-community">使用 DTwin 模板</Button>
            <Button href="/templates" variant="secondary">返回模板库</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
