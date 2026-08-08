"use client";

import { useEffect, useState } from "react";
import { Check, History, Sparkles, X } from "lucide-react";
import type { CandidateLayoutOperation } from "@/domain/design";
import type { CandidateAnalysisComparison } from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { candidateOperationLabel, candidateOperationStatus, projectCandidateLayout } from "@/engines/candidate-layout-engine";
import { compareCandidateAnalysis } from "@/engines/decision-engine/candidate-validation";
import { LocalStorageDesignRepository } from "@/repositories";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "./studio-store";

function placementForOperation(operation: LayoutOperation): PlacedSpaceUnit {
  if (operation.kind === "add" || operation.kind === "remove") return operation.placement;
  return operation.after;
}

function operationDetails(project: Project, item: CandidateLayoutOperation) {
  const placement = placementForOperation(item.operation);
  const unit = project.spaceUnits.find((candidate) => candidate.id === placement.spaceUnitId);
  if (!unit) return `${placement.row + 1} · ${placement.col + 1}`;
  return `${unit.name.zh} · ${unit.category} · ${unit.footprint.h}×${unit.footprint.w} · ${placement.rotationDeg}°`;
}

function comparisonText(locale: string, placedCount: number, projectedCount: number, comparison: CandidateAnalysisComparison | undefined) {
  const prefix = locale === "zh" ? `\u5f53\u524d\u5e03\u5c40 ${placedCount} \u4e2a\u5355\u5143\uff1b\u9884\u6d4b\u5e03\u5c40 ${projectedCount} \u4e2a\u5355\u5143\u3002` : `Current layout ${placedCount} units; projected layout ${projectedCount} units.`;
  if (!comparison) return prefix;
  const labels: Record<string, { zh: string; en: string; unit: string }> = {
    "green-ratio": { zh: "\u7eff\u5316\u7387", en: "Green ratio", unit: "%" },
    sunlight: { zh: "\u65e5\u7167", en: "Sunlight", unit: "h" },
    wind: { zh: "\u76f8\u5bf9\u98ce\u5f3a", en: "Relative wind strength", unit: "" },
    visibility: { zh: "\u53ef\u89c1\u6027", en: "Visibility", unit: "" }
  };
  const deltas = comparison.deltas.filter((item) => item.delta !== null).map((item) => {
    const label = labels[item.layerId] ?? { zh: item.layerId, en: item.layerId, unit: item.unit ?? "" };
    const unit = label.unit || item.unit || "";
    const before = item.before === null ? "--" : item.before.toFixed(1);
    const after = item.after === null ? "--" : item.after.toFixed(1);
    const delta = item.delta! >= 0 ? `+${item.delta!.toFixed(1)}` : item.delta!.toFixed(1);
    return `${locale === "zh" ? label.zh : label.en} ${before} \u2192 ${after} (${delta}${unit ? ` ${unit}` : ""})`;
  }).join(locale === "zh" ? "?" : "; ");
  return deltas ? `${prefix} ${locale === "zh" ? "\u56fe\u5c42\u5b9e\u9645\u53d8\u5316" : "Layer changes"}: ${deltas}` : prefix;
}

export function CandidateVersionPanel({ project }: { project: Project }) {
  const { locale } = useLocale();
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const spatialAnalysisParameters = useStudioStore((state) => state.spatialAnalysisParameters);
  const visibilityProbes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const candidate = useStudioStore((state) => state.candidate);
  const candidatePreviewOpen = useStudioStore((state) => state.candidatePreviewOpen);
  const createCandidate = useStudioStore((state) => state.createDemoCandidate);
  const acceptCandidateOperation = useStudioStore((state) => state.acceptCandidateOperation);
  const acceptCandidateOperationAsync = useStudioStore((state) => state.acceptCandidateOperationAsync);
  const acceptAllCandidateOperations = useStudioStore((state) => state.acceptAllCandidateOperations);
  const acceptAllCandidateOperationsAsync = useStudioStore((state) => state.acceptAllCandidateOperationsAsync);
  const rejectCandidateOperation = useStudioStore((state) => state.rejectCandidateOperation);
  const rejectCandidate = useStudioStore((state) => state.rejectCandidate);
  const exitCandidatePreview = useStudioStore((state) => state.exitCandidatePreview);
  const restoreDesignVersion = useStudioStore((state) => state.restoreDesignVersion);
  const setHoveredCandidateOperationId = useStudioStore((state) => state.setHoveredCandidateOperationId);
  const repository = new LocalStorageDesignRepository();
  const versions = activeLayoutId ? repository.listVersions(activeLayoutId) : [];
  const design = activeLayoutId ? repository.getDesignRecord(activeLayoutId) : undefined;
const pending = candidate?.operations.filter((item) => { const status = candidateOperationStatus(candidate, item.operation.id); return status === "pending" || status === "invalid"; }) ?? [];
  const projected = candidate ? projectCandidateLayout(project, placedUnits, candidate) : [];
  const [comparison, setComparison] = useState<CandidateAnalysisComparison>();
  useEffect(() => {
    let active = true;
    if (!candidate || !candidatePreviewOpen || !workingRevisionId) { setComparison(undefined); return () => { active = false; }; }
    void compareCandidateAnalysis({ project, candidate, placedUnits, workingRevisionId, designId: activeLayoutId, analysisState: { visibilityProbes, activeProbeId, spatialAnalysisParameters } }).then((result) => { if (active) setComparison(result); }).catch(() => { if (active) setComparison(undefined); });
    return () => { active = false; };
  }, [activeLayoutId, activeProbeId, candidate, candidatePreviewOpen, placedUnits, project, spatialAnalysisParameters, visibilityProbes, workingRevisionId]);
  const stale = candidate?.status === "stale" || Boolean(candidate && workingRevisionId && candidate.baseRevisionId !== workingRevisionId);
  const acceptOne = (operationId: string) => { if (candidate?.source === "ai") void acceptCandidateOperationAsync(project, operationId); else acceptCandidateOperation(project, operationId); };
  const acceptAll = () => { if (candidate?.source === "ai") void acceptAllCandidateOperationsAsync(project); else acceptAllCandidateOperations(project); };

  return (
    <section className="border-b border-slate-200 bg-slate-50/70 p-3" aria-label={locale === "zh" ? "候选方案与版本" : "Candidates and versions"}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-700">{locale === "zh" ? "候选方案与版本" : "Candidates & versions"}</div>
          <div className="mt-0.5 text-[10px] text-slate-400">{locale === "zh" ? "在预览中逐项查看、接受或拒绝方案操作。" : "Review, accept, or reject layout operations in the preview."}</div>
        </div>
        <button type="button" onClick={() => createCandidate(project)} className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-cyan-700">
          <Sparkles size={12} /> {locale === "zh" ? "生成候选方案" : "Generate candidate"}
        </button>
      </div>

      {candidate && candidatePreviewOpen ? (
        <div className="mt-3 rounded-lg border border-cyan-200 bg-white p-2.5" data-candidate-status={candidate.status}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-cyan-800">{locale === "zh" ? "候选预览" : "Candidate preview"}</div>
            <button type="button" onClick={exitCandidatePreview} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label={locale === "zh" ? "退出候选预览" : "Exit candidate preview"}><X size={13} /></button>
          </div>
          {stale ? <p className="mt-2 rounded bg-amber-50 p-2 text-[11px] font-semibold text-amber-700">{locale === "zh" ? "候选预览已过期；工作版本已变化，请重新生成。" : "The candidate preview is out of date because the working revision changed."}</p> : null}
          <div className="mt-2 rounded bg-cyan-50 px-2 py-1 text-[10px] text-cyan-800" data-testid="candidate-dynamic-comparison">{comparisonText(locale, placedUnits.length, projected.length, comparison)}</div>
          <div className="mt-2 space-y-1.5">
            {pending.map((item, index) => (
              <div key={item.operation.id} data-candidate-operation={item.operation.id} onMouseEnter={() => setHoveredCandidateOperationId(item.operation.id)} onMouseLeave={() => setHoveredCandidateOperationId(undefined)} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1.5 text-[11px] hover:bg-cyan-50">
                <span className={`min-w-0 ${candidateOperationStatus(candidate, item.operation.id) === "invalid" ? "text-amber-700" : "text-slate-600"}`}>
                  <span className="block font-bold">{index + 1}. {candidateOperationLabel(item.operation.kind)} · {item.validationStatus ?? candidateOperationStatus(candidate, item.operation.id)}</span>
                  <span className="block truncate text-[10px]">{operationDetails(project, item)}</span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" disabled={stale || candidateOperationStatus(candidate, item.operation.id) === "invalid"} onClick={() => acceptOne(item.operation.id)} className="rounded bg-white px-2 py-1 font-bold text-cyan-700 ring-1 ring-cyan-200 disabled:cursor-not-allowed disabled:text-slate-300 disabled:ring-slate-200">{locale === "zh" ? "接受" : "Accept"}</button>
                  <button type="button" disabled={stale} onClick={() => rejectCandidateOperation(project, item.operation.id)} className="rounded bg-white px-2 py-1 font-bold text-rose-600 ring-1 ring-rose-200 disabled:cursor-not-allowed disabled:text-slate-300 disabled:ring-slate-200">{locale === "zh" ? "拒绝" : "Reject"}</button>
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5">
            <button type="button" disabled={stale || pending.length === 0 || pending.some((item) => candidateOperationStatus(candidate, item.operation.id) === "invalid")} onClick={acceptAll} className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-cyan-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300"><Check size={12} /> {locale === "zh" ? "全部接受" : "Accept all"}</button>
            <button type="button" onClick={rejectCandidate} className="flex-1 rounded bg-white px-2 py-1.5 text-[11px] font-bold text-rose-600 ring-1 ring-rose-200">{locale === "zh" ? "拒绝候选" : "Reject"}</button>
          </div>
        </div>
      ) : null}

      <div className="mt-3">
        <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500"><History size={12} /> {locale === "zh" ? "历史版本" : "Version history"}</div>
        {versions.length === 0 ? <p className="mt-1 text-[11px] text-slate-400">{locale === "zh" ? "保存方案后会显示不可变版本。" : "Save the design to create immutable versions."}</p> : (
          <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto">
            {versions.map((version) => <div key={version.id} className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1.5 text-[11px] ring-1 ring-slate-200">
              <span>v{version.versionNumber} · {version.source}{version.restoredFromVersionId ? " →" : ""}</span>
              <button type="button" disabled={design?.currentVersionId === version.id} onClick={() => { if (window.confirm(locale === "zh" ? "恢复该版本将创建一个新的恢复版本，是否继续？" : "Restoring creates a new restored version. Continue?")) restoreDesignVersion(project, version); }} className="font-bold text-blue-600 disabled:text-slate-300">{design?.currentVersionId === version.id ? (locale === "zh" ? "当前" : "Current") : (locale === "zh" ? "恢复" : "Restore")}</button>
            </div>)}
          </div>
        )}
      </div>
    </section>
  );
}