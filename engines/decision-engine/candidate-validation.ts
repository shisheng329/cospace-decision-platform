import type { CandidateLayout } from "@/domain/design";
import type { CandidateAnalysisComparison, CandidateOption, GroundedGoalSet } from "@/domain/decision";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { candidateOperationStatus, projectCandidateLayout } from "@/engines/candidate-layout-engine";
import { applyLayoutTransaction, createLayoutTransaction } from "@/engines/layout-operation-engine";
import { buildDecisionContext } from "./context";
import { fingerprintDecisionContext, fingerprintLayout } from "./fingerprint";
import { buildIntentTargetAggregate } from "./intent-target";
import { getStableAnalysisDomain } from "./analysis-domain";
import { decisionMetricObservations, decisionScoreDeltas } from "./metric-evaluation";
import { evaluateGoalSatisfaction, evaluateGoalSatisfactionPolicy } from "./generalized-planner";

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

/** A save changes identity, but cannot make a mismatched recommendation fresh. */
export async function prepareCandidateSave(
  input: Parameters<typeof validateCandidateContext>[0], designId: string, revisionId: string
) {
  const validation = await validateCandidateContext(input);
  const baseline = {
    designId, revisionId, candidateId: input.candidate.id, expectedUpdatedAt: input.candidate.updatedAt,
    expectedRevisionId: input.workingRevisionId, expectedDesignId: input.designId
  };
  if (!validation.ok) return { ...baseline, fingerprints: undefined };
  const context = { ...validation.bundle.context, designId, workingRevisionId: revisionId };
  const [baseLayoutFingerprint, baseContextFingerprint] = await Promise.all([
    fingerprintLayout(context), fingerprintDecisionContext(context)
  ]);
  return { ...baseline, fingerprints: { baseLayoutFingerprint, baseContextFingerprint } };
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

export async function evaluateCandidateOptionAgainstCurrent(input: {
  project: Project;
  candidate: CandidateLayout;
  option: CandidateOption;
  goalSet: GroundedGoalSet;
  placedUnits: PlacedSpaceUnit[];
  workingRevisionId: string;
  designId?: string;
  analysisState?: import("@/domain/design").SpatialAnalysisState;
  signal?: AbortSignal;
}) {
  const operationIds = new Set(input.option.operationIds);
  const operations = input.candidate.operations
    .filter((item) => operationIds.has(item.operation.id) && candidateOperationStatus(input.candidate, item.operation.id) === "pending")
    .map((item) => item.operation);
  if (operations.length !== input.option.operationIds.length) return { structurallyValid: false as const, status: "stale_operation" as const };
  const applied = applyLayoutTransaction(input.project, input.placedUnits, createLayoutTransaction("Refresh candidate option", operations, "candidate"));
  if (!applied.ok) return { structurallyValid: false as const, status: applied.status };
  const current = await buildDecisionContext({
    project: input.project,
    placedUnits: input.placedUnits,
    workingRevisionId: input.workingRevisionId,
    designId: input.designId,
    analysisState: input.analysisState,
    selectedPlacementId: input.candidate.decisionProposalSnapshot?.requestBaseline.selectedPlacementId,
    selectedSpaceUnitId: input.candidate.decisionProposalSnapshot?.requestBaseline.selectedSpaceUnitId,
    signal: input.signal
  });
  const projected = await buildDecisionContext({
    project: input.project,
    placedUnits: applied.placedUnits,
    workingRevisionId: `${input.workingRevisionId}:option:${input.option.optionId}`,
    designId: input.designId,
    analysisState: input.analysisState,
    selectedPlacementId: input.candidate.decisionProposalSnapshot?.requestBaseline.selectedPlacementId,
    selectedSpaceUnitId: input.candidate.decisionProposalSnapshot?.requestBaseline.selectedSpaceUnitId,
    signal: input.signal
  });
  const currentByLayer = new Map(current.context.analysisResults.map((result) => [result.layerId, result.aggregate?.value ?? null]));
  const globalDeltas = Object.fromEntries(projected.context.analysisResults.map((result) => {
    const before = currentByLayer.get(result.layerId) ?? null;
    const after = result.aggregate?.value ?? null;
    return [result.layerId, before !== null && after !== null ? after - before : null];
  }));
  const targetRegion = input.candidate.decisionProposalSnapshot?.requestBaseline.targetRegion;
  const targetDeltas = targetRegion ? (() => {
    const before = buildIntentTargetAggregate(current.context, targetRegion);
    const after = buildIntentTargetAggregate(projected.context, targetRegion);
    const layerIds = new Set([...Object.keys(before.layers), ...Object.keys(after.layers)]);
    return Object.fromEntries([...layerIds].map((layerId) => {
      const beforeValue = before.layers[layerId]?.value ?? null;
      const afterValue = after.layers[layerId]?.value ?? null;
      return [layerId, beforeValue !== null && afterValue !== null ? afterValue - beforeValue : null];
    }));
  })() : {};
  const scoreDeltas = decisionScoreDeltas(current.context, projected.context);
  const evaluation = {
    valid: true,
    globalDeltas,
    targetDeltas,
    scoreDeltas,
    metricObservations: decisionMetricObservations(current.context, projected.context, targetRegion)
  };
  const goalSatisfaction = evaluateGoalSatisfaction(input.goalSet, current.context, evaluation);
  const policy = evaluateGoalSatisfactionPolicy(input.goalSet, goalSatisfaction, scoreDeltas.overall);
  return {
    structurallyValid: true as const,
    current,
    goalSatisfaction,
    policy,
    overallScoreDelta: scoreDeltas.overall ?? null
  };
}
