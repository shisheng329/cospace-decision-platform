import type { CandidateLayout } from "@/domain/design";
import type { CandidateAnalysisComparison } from "@/domain/decision";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { projectCandidateLayout } from "@/engines/candidate-layout-engine";
import { buildDecisionContext } from "./context";
import { fingerprintLayout } from "./fingerprint";

export async function validateCandidateContext(input: {
  project: Project;
  candidate: CandidateLayout;
  placedUnits: PlacedSpaceUnit[];
  workingRevisionId: string;
  designId?: string;
  analysisState?: import("@/domain/design").SpatialAnalysisState;
  signal?: AbortSignal;
}) {
  const bundle = await buildDecisionContext({
    project: input.project,
    placedUnits: input.placedUnits,
    workingRevisionId: input.workingRevisionId,
    designId: input.designId,
    analysisState: input.analysisState,
    signal: input.signal
  });
  const layoutFingerprint = await fingerprintLayout(bundle.context);
  const baseRevisionMatches = input.candidate.baseRevisionId === input.workingRevisionId || input.candidate.lastAppliedRevisionId === input.workingRevisionId;
  const layoutMatches = !input.candidate.baseLayoutFingerprint || input.candidate.baseLayoutFingerprint === layoutFingerprint;
  const contextMatches = !input.candidate.baseContextFingerprint || input.candidate.baseContextFingerprint === bundle.contextFingerprint;
  return {
    ok: baseRevisionMatches && layoutMatches && contextMatches,
    bundle,
    layoutFingerprint,
    reason: !baseRevisionMatches ? "revision" : !layoutMatches ? "layout" : !contextMatches ? "context" : undefined
  } as const;
}
function stableAnalysisDomain(project: Project, layerId: string): readonly [number, number] {
  if (layerId === "green-ratio") return [0, 100];
  if (layerId === "wind") return [0, 1];
  if (layerId === "visibility") return [0, 1];
  const configured = project.simulationRuleSet.layers.find((layer) => layer.id === "sunlight")?.valueRange;
  return configured && configured.length >= 2 && Number.isFinite(configured[0]) && Number.isFinite(configured[1]) && configured[1] > configured[0] ? [configured[0], configured[1]] : [0, 6];
}
export async function compareCandidateAnalysis(input: {
  project: Project;
  candidate: CandidateLayout;
  placedUnits: PlacedSpaceUnit[];
  workingRevisionId: string;
  designId?: string;
  analysisState?: import("@/domain/design").SpatialAnalysisState;
  signal?: AbortSignal;
}) {
  const current = await buildDecisionContext({
    project: input.project,
    placedUnits: input.placedUnits,
    workingRevisionId: input.workingRevisionId,
    designId: input.designId,
    analysisState: input.analysisState,
    signal: input.signal
  });
  const projectedPlacedUnits = projectCandidateLayout(input.project, input.placedUnits, input.candidate);
  const projected = await buildDecisionContext({
    project: input.project,
    placedUnits: projectedPlacedUnits,
    workingRevisionId: `${input.workingRevisionId}:projected`,
    designId: input.designId,
    analysisState: input.analysisState,
    signal: input.signal
  });
  const currentByLayer = new Map(current.context.analysisResults.map((result) => [result.layerId, result]));
  const deltas = projected.context.analysisResults.map((result) => {
    const before = currentByLayer.get(result.layerId);
    const beforeScore = before?.aggregate?.value ?? null;
    const afterScore = result.aggregate?.value ?? null;
    return {
      layerId: result.layerId,
      before: typeof beforeScore === "number" ? beforeScore : null,
      after: typeof afterScore === "number" ? afterScore : null,
      delta: typeof beforeScore === "number" && typeof afterScore === "number" ? afterScore - beforeScore : null,
      unit: result.aggregate?.unit,
      domain: stableAnalysisDomain(input.project, result.layerId)
    };
  }).sort((left, right) => left.layerId.localeCompare(right.layerId));
  const colorDomains = Object.fromEntries(current.context.analysisResults.map((result) => [result.layerId, stableAnalysisDomain(input.project, result.layerId)]));
  return { current, projected, projectedPlacedUnits, deltas, colorDomains } satisfies CandidateAnalysisComparison;
}