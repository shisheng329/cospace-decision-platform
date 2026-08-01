"use client";

import { useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { DesignLayout } from "@/domain/types";
import { DESIGN_STORAGE_KEY, LocalStorageDesignRepository } from "@/repositories";

export function DesignDetailPage({ designId }: { designId: string }) {
  const { locale, ui } = useLocale();
  const [design, setDesign] = useState<DesignLayout | undefined>();
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const reload = () => { setDesign(new LocalStorageDesignRepository().getDesign(designId)); setLoaded(true); };
    const onStorage = (event: StorageEvent) => { if (event.key === DESIGN_STORAGE_KEY) reload(); };
    reload();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [designId]);

  if (!loaded) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <SectionTitle eyebrow="Design Detail" title={locale === "zh" ? "方案详情" : "Design detail"} description={locale === "zh" ? "正在读取方案。" : "Reading the saved layout."} />
      </div>
    );
  }

  if (!design) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <SectionTitle eyebrow="Design Detail" title={locale === "zh" ? "未找到本地方案" : "Local design not found"} description={locale === "zh" ? "该方案不存在或已被删除。" : "This layout does not exist or has been deleted."} />
        <Card className="p-6">
          <p className="text-sm text-slate-600">Design ID: {designId}</p>
          <Button href="/projects/dtwin-student-community/gallery" className="mt-4" variant="secondary">{locale === "zh" ? "返回方案库" : "Back to gallery"}</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <SectionTitle eyebrow="Design Detail" title={design.title} description={locale === "zh" ? "查看当前浏览器中保存的方案记录。" : "Review the design record saved in this browser."} />
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">{locale === "zh" ? "提交者" : "Participant"}</div>
          <div className="mt-2 text-lg font-bold">{design.nickname}</div>
          {design.role ? <div className="mt-1 text-sm text-slate-500">{design.role}</div> : null}
        </Card>
        <Card className="p-4">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">{locale === "zh" ? "综合评分" : "Overall score"}</div>
          <div className="mt-2 text-3xl font-extrabold text-blue-600">{design.evaluationResult?.overallScore === null || design.evaluationResult?.overallScore === undefined ? "--" : Number(design.evaluationResult.overallScore.toFixed(1))}</div>
          <div className="mt-1 text-sm text-slate-500">{design.evaluationResult ? (locale === "zh" ? "综合评分" : "Evaluation result") : (locale === "zh" ? "打开工作区后可按当前规则更新评分" : "Open workspace to update scoring with the current rules")}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">{ui("units")}</div>
          <div className="mt-2 text-3xl font-extrabold">{design.placedUnits.length}</div>
          <div className="mt-1 text-sm text-slate-500">{locale === "zh" ? "已放置单元" : "placed units"}</div>
        </Card>
      </div>

      <Card className="mt-4 p-4">
        <h2 className="text-sm font-bold">{locale === "zh" ? "版本信息" : "Version info"}</h2>
        <div className="mt-3 grid gap-2 text-sm text-slate-600 md:grid-cols-2">
          <div>Project: {design.projectId}</div>
          <div>Design ID: {design.designId}</div>
          <div>Schema: {design.schemaVersion}</div>
          <div>Project version: {design.projectVersion}</div>
          <div>Rule set: {design.ruleSetVersion}</div>
          <div>Simulation: {design.simulationVersion}</div>
          <div>Created: {new Date(design.createdAt).toLocaleString()}</div>
          <div>Updated: {new Date(design.updatedAt).toLocaleString()}</div>
        </div>
      </Card>

      <Card className="mt-4 p-4">
        <h2 className="text-sm font-bold">{locale === "zh" ? "已放置 SpaceUnit" : "Placed SpaceUnits"}</h2>
        <div className="mt-3 grid gap-2">
          {design.placedUnits.map((unit) => (
            <div key={unit.id} className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
              {unit.spaceUnitId} / row {unit.row + 1}, col {unit.col + 1} / rotation {unit.rotationDeg}deg
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-5">
        <Button href={`/projects/${design.projectId}/gallery`} variant="secondary">{locale === "zh" ? "返回方案库" : "Back to gallery"}</Button>
        <Button href={`/projects/${design.projectId}/studio?layoutId=${encodeURIComponent(design.designId)}`} className="ml-2">{locale === "zh" ? "\u5728 Studio \u6253\u5f00" : "Open workspace"}</Button>
      </div>
    </div>
  );
}
