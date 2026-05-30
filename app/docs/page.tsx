import { Card, SectionTitle } from "@/components/ui/Card";

export default function Page() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <SectionTitle eyebrow="Help" title="帮助文档入口" description="详细开发、部署和交互说明位于项目 docs 目录。" />
      <Card className="p-6 text-sm leading-6 text-slate-600">请查看 docs/design-system.md、docs/deployment.md 和 docs/ui-interaction-spec.md。</Card>
    </div>
  );
}
