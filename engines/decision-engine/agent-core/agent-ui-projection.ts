import type {
  AgentGoalSetVersion,
  CandidateGoalProvenanceState
} from "@/domain/agent-core";
import type { AgentEvent } from "./agent-event-log";
import { parseAgentSemanticKey, type AgentSemanticDescriptor } from "./goal-manager";

export type AgentLabelResolver = {
  metricLabel(metricId: string): string | undefined;
  regionLabel(regionId: string): string | undefined;
};

export type AgentCurrentGoalSummary = {
  versionId: string;
  labels: string[];
  overflowCount: number;
};

export type AgentGoalTransitionPresentation = {
  transition: "new" | "refine" | "cancel";
  versionId: string;
};

export type AgentUiProjection = {
  currentGoalSummary?: AgentCurrentGoalSummary;
  goalTransitions: AgentGoalTransitionPresentation[];
};

function resolveGoalLabel(descriptor: AgentSemanticDescriptor, labels: AgentLabelResolver): string {
  // A missing label is NOT the same as "no active goal": fall back to the
  // metricId as a bounded generic identifier instead of dropping the goal.
  const metric = labels.metricLabel(descriptor.metricId) ?? descriptor.metricId;
  if (descriptor.scope === "region" && descriptor.regionId) {
    const region = labels.regionLabel(descriptor.regionId);
    return region ? `${region}${metric}` : metric;
  }
  return metric;
}

/**
 * Bounded current-goal summary derived only from the current committed
 * AgentGoalSetVersion. Terminal goals are excluded, primary goals come first,
 * and labels resolve through the supplied project/context label resolver.
 * Unresolvable goals are skipped (no semantic guessing), and raw sourceMeaning
 * is never used.
 */
export function projectCurrentGoalSummary(
  version: AgentGoalSetVersion | undefined,
  labels: AgentLabelResolver,
  options?: { maxLabels?: number }
): AgentCurrentGoalSummary | undefined {
  if (!version) return undefined;
  const nonTerminal = version.goals.filter(
    (goal) => goal.status !== "cancelled" && goal.status !== "superseded"
  );
  if (nonTerminal.length === 0) return undefined;

  const primary = nonTerminal.filter((goal) => goal.priority === "primary");
  const secondary = nonTerminal.filter((goal) => goal.priority === "secondary");
  const resolved: string[] = [];
  for (const goal of [...primary, ...secondary]) {
    const descriptor = parseAgentSemanticKey(goal.semanticKey);
    if (!descriptor) continue;
    const label = resolveGoalLabel(descriptor, labels);
    resolved.push(label);
  }

  const max = options?.maxLabels ?? 3;
  const visible = resolved.slice(0, max);
  return {
    versionId: version.versionId,
    labels: visible,
    overflowCount: Math.max(0, resolved.length - visible.length)
  };
}

/**
 * Visible goal-transition history sourced only from committed
 * transition_validated facts. continue/system_revalidate are audit facts and
 * are never surfaced as user-facing goal-change items.
 */
export function projectVisibleTransitions(events: readonly AgentEvent[]): AgentGoalTransitionPresentation[] {
  const visible: AgentGoalTransitionPresentation[] = [];
  for (const event of events) {
    if (event.eventType !== "transition_validated") continue;
    const transition = event.transition;
    if (transition === "new" || transition === "refine" || transition === "cancel") {
      visible.push({ transition, versionId: event.goalSetVersionId });
    }
  }
  return visible;
}

/**
 * Canonical four-state Candidate provenance resolution.
 */
export function projectCandidateProvenance(
  generatedAgainstGoalSetVersionId: string | undefined,
  currentVersionId: string | undefined
): CandidateGoalProvenanceState {
  if (generatedAgainstGoalSetVersionId === undefined) return "unknown";
  if (currentVersionId === undefined) return "unresolved";
  if (generatedAgainstGoalSetVersionId === currentVersionId) return "aligned";
  return "different";
}
