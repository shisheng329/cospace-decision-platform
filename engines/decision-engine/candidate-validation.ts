import type { CandidateLayout } from "@/domain/design";
import type { CandidateAnalysisComparison } from "@/domain/decision";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { projectCandidateLayout } from "@/engines/candidate-layout-engine";
import { buildDecisionContext } from "./context";
import { fingerprintLayout } from "./fingerprint";
import { buildIntentTargetAggregate } from "./intent-target";
import { getStableAnalysisDomain } from "./analysis-domain";

export async function validateCandidateContext(input: {
  project: Project;
  candidate: CandidateLayout;
  placedUnits: PlacedSpaceUnit[];
  workingRevisionId: string;
  designId?: string;
  analysisState?: import("@/domain/design").SpatialAnalysisState;
  signal?: AbortSignal;
}) {
  const baseline = input.candidate.decisionProposalSnapshot?.requestBaseline;
  const bundle = await buildDecisionContext({
    project: input.project,
    placedUnits: input.placedUnits,
    workingRevisionId: input.workingRevisionId,
    designId: input.designId,
    analysisState: input.analysisState,
    selectedPlacementId: baseline?.selectedPlacementId,
    selectedSpaceUnitId: baseline?.selectedSpaceUnitId,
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
  return getStableAnalysisDomain(project, layerId);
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
  const targetRegion = input.candidate.decisionProposalSnapshot?.requestBaseline.targetRegion;
  const target = targetRegion ? (() => {
    const currentTarget = buildIntentTargetAggregate(current.context, targetRegion);
    const projectedTarget = buildIntentTargetAggregate(projected.context, targetRegion);
    const layerIds = [...new Set([...Object.keys(currentTarget.layers), ...Object.keys(projectedTarget.layers)])].sort();
    return {
      ...targetRegion,
      deltas: layerIds.map((layerId) => {
        const before = currentTarget.layers[layerId]?.value ?? null;
        const after = projectedTarget.layers[layerId]?.value ?? null;
        return {
          layerId,
          before,
          after,
          delta: before !== null && after !== null ? after - before : null,
          unit: projectedTarget.layers[layerId]?.unit ?? currentTarget.layers[layerId]?.unit,
          domain: stableAnalysisDomain(input.project, layerId)
        };
      })
    };
  })() : undefined;
  return { current, projected, projectedPlacedUnits, deltas, target, colorDomains } satisfies CandidateAnalysisComparison;
}
