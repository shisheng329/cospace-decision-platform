import { LocalStorageDesignActorRepository } from "@/repositories";
import type { AgentGoalSetVersion } from "@/domain/agent-core";
import type { DecisionContext } from "@/domain/decision";
import { AgentHostRuntime } from "@/engines/decision-engine/agent-core/agent-host-runtime";
import type {
  AgentCommitTurnInput,
  AgentEndGoalInput,
  AgentEndGoalResult,
  AgentHostCommitResult
} from "@/engines/decision-engine/agent-core/agent-host-runtime";
import type { AgentSessionScope } from "@/engines/decision-engine/agent-core/agent-session";
import type {
  AgentLabelResolver,
  AgentUiProjection
} from "@/engines/decision-engine/agent-core/agent-ui-projection";

let runtime: AgentHostRuntime | undefined;
let lastContext: DecisionContext | undefined;

function resolveActorId(): string {
  return new LocalStorageDesignActorRepository().getCurrentActor().id;
}

function labelResolverFromContext(context: DecisionContext): AgentLabelResolver {
  const metricById = new Map(context.metricCatalog.map((metric) => [metric.metricId, metric.businessName.zh]));
  const regionById = new Map((context.targetRegions ?? []).map((region) => [region.id, region.name.zh]));
  return {
    metricLabel: (metricId) => metricById.get(metricId),
    regionLabel: (regionId) => regionById.get(regionId)
  };
}

function identityResolver(): AgentLabelResolver {
  return { metricLabel: () => undefined, regionLabel: () => undefined };
}

export function activateAgent(projectId: string, designId?: string): AgentSessionScope {
  if (!runtime) runtime = new AgentHostRuntime();
  const scope: AgentSessionScope = { actorId: resolveActorId(), projectId, designId };
  runtime.activate(scope);
  return scope;
}

export function commitAssistantLifecycleTurn(input: AgentCommitTurnInput): Promise<AgentHostCommitResult> {
  if (!runtime) return Promise.resolve({ status: "no_session" });
  lastContext = input.context;
  return runtime.commitAssistantLifecycleTurn(input);
}

export function recordProposalProvenance(proposalId: string): void {
  runtime?.recordProposalProvenance(proposalId);
}

export function resolveProposalProvenance(proposalId: string): string | undefined {
  return runtime?.resolveProposalProvenance(proposalId);
}

export function endCurrentGoal(input: AgentEndGoalInput): Promise<AgentEndGoalResult> {
  if (!runtime) return Promise.resolve({ status: "no_session" });
  lastContext = input.context;
  return runtime.endCurrentGoal(input);
}

export function getCurrentGoalSetVersion(): AgentGoalSetVersion | undefined {
  return runtime?.getCurrent();
}

export function getAgentUiProjection(): AgentUiProjection {
  if (!runtime) return { goalTransitions: [] };
  return runtime.getUiProjection(lastContext ? labelResolverFromContext(lastContext) : identityResolver());
}

export function closeAgent(reason: "explicit" | "refresh"): void {
  runtime?.close(reason);
  lastContext = undefined;
}

export function resetAgentBridgeForTest(): void {
  runtime = undefined;
  lastContext = undefined;
}
