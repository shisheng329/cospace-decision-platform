"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";

export function DocsPage() {
  const { locale, ui } = useLocale();

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <SectionTitle
        eyebrow={locale === "zh" ? "帮助" : "Help"}
        title={ui("help")}
        description={locale === "zh" ? "详细开发、部署和交互说明位于项目 docs 目录。" : "Detailed development, deployment, and interaction notes are in the project docs directory."}
      />
      <Card className="p-6 text-sm leading-6 text-slate-600">
        {locale === "zh" ? "请查看 docs/design-system.md、docs/deployment.md 和 docs/ui-interaction-spec.md。" : "See docs/design-system.md, docs/deployment.md, and docs/ui-interaction-spec.md."}
      </Card>
    </div>
  );
}
