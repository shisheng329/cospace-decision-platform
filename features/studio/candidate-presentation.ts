import type { CandidateAnalysisComparison, DecisionAnalysisDelta } from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";

type Locale = "zh" | "en";

function placementFor(operation: LayoutOperation): PlacedSpaceUnit {
  return operation.kind === "add" || operation.kind === "remove" ? operation.placement : operation.after;
}

function position(placement: PlacedSpaceUnit, locale: Locale) {
  return locale === "zh" ? `第 ${placement.row + 1} 行、第 ${placement.col + 1} 列` : `row ${placement.row + 1}, column ${placement.col + 1}`;
}

function existingCode(project: Project, placement: PlacedSpaceUnit, locale: Locale) {
  return getPlacementDisplayCode(project, placement) ?? (locale === "zh" ? "所选单元" : "selected unit");
}

export function presentCandidateOperation(project: Project, operation: LayoutOperation, locale: Locale) {
  const placement = placementFor(operation);
  const unit = project.spaceUnits.find((item) => item.id === placement.spaceUnitId);
  const unitName = unit?.name[locale] ?? (locale === "zh" ? "空间单元" : "space unit");
  if (operation.kind === "add") return {
    title: locale === "zh" ? `新增${unitName}` : `Add ${unitName}`,
    location: locale === "zh" ? `新增至${position(operation.placement, locale)}` : `Add at ${position(operation.placement, locale)}`
  };
  if (operation.kind === "remove") return {
    title: locale === "zh" ? `删除 ${existingCode(project, operation.placement, locale)}` : `Remove ${existingCode(project, operation.placement, locale)}`,
    location: position(operation.placement, locale)
  };
  if (operation.kind === "move") return {
    title: locale === "zh" ? `移动 ${existingCode(project, operation.before, locale)}` : `Move ${existingCode(project, operation.before, locale)}`,
    location: `${position(operation.before, locale)} → ${position(operation.after, locale)}`
  };
  if (operation.kind === "rotate") return {
    title: locale === "zh" ? `旋转 ${existingCode(project, operation.before, locale)}` : `Rotate ${existingCode(project, operation.before, locale)}`,
    location: `${operation.before.rotationDeg}° → ${operation.after.rotationDeg}°`
  };
  return { title: locale === "zh" ? `调整 ${existingCode(project, operation.before, locale)}` : `Adjust ${existingCode(project, operation.before, locale)}`, location: "" };
}

const labels: Record<string, { zh: string; en: string }> = {
  "green-ratio": { zh: "绿化率", en: "Green ratio" },
  sunlight: { zh: "日照", en: "Sunlight" },
  wind: { zh: "相对风强", en: "Normalized wind strength" },
  visibility: { zh: "可见性", en: "Visibility" }
};

function numeric(value: number | null) {
  return value === null ? "--" : Number(value.toFixed(1)).toString();
}

function valueWithUnit(delta: DecisionAnalysisDelta, value: number | null, locale: Locale) {
  const text = numeric(value);
  if (value === null) return text;
  if (delta.layerId === "green-ratio") return `${text}%`;
  if (delta.layerId === "sunlight") return locale === "zh" ? `${text} 小时` : `${text} hours`;
  return text;
}

export function presentDelta(delta: DecisionAnalysisDelta, locale: Locale) {
  const label = labels[delta.layerId]?.[locale] ?? delta.layerId;
  const change = delta.delta === null ? "--" : `${delta.delta >= 0 ? "+" : ""}${Number(delta.delta.toFixed(1))}${delta.layerId === "green-ratio" ? "%" : delta.layerId === "sunlight" ? (locale === "zh" ? " 小时" : " hours") : ""}`;
  return `${label}：${valueWithUnit(delta, delta.before, locale)} → ${valueWithUnit(delta, delta.after, locale)}（${change}）`;
}

export function primaryCandidateDelta(comparison: CandidateAnalysisComparison | undefined) {
  if (!comparison) return undefined;
  const source = comparison.target?.deltas ?? comparison.deltas;
  return source.find((delta) => delta.layerId === "green-ratio" && delta.delta !== null)
    ?? source.find((delta) => delta.delta !== null);
}
