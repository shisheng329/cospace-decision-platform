import { LocalStorageDesignActorRepository } from "@/repositories";
import type { AgentGoalSetVersion } from "@/domain/agent-core";
import { boundedMemoryRecord, InMemoryAgentRepository } from "@/repositories/agent/agent-repository";
import { observeAssistantReply } from "@/engines/decision-engine/agent-core/turn-memory";
import type { CandidateLayout } from "@/domain/design";
import { projectCandidateProvenance } from "@/engines/decision-engine/agent-core/agent-ui-projection";
import { isActiveCandidate } from "@/engines/candidate-layout-engine";
import { AgentAssistantTurn } from "@/engines/decision-engine/agent-core/agent-assistant-turn";
import type { AssistantDecisionResponse } from "@/domain/decision-assistant";
import type { DecisionContext, DecisionContextBundle } from "@/domain/decision";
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
let repository: InMemoryAgentRepository | undefined;

function syncSession() {
  const session = runtime?.getSession();
  if (!runtime || !session || !repository) return;
  const { sessionId, actorId, projectId, designId } = session;
  const scope = { sessionId, actorId, projectId, designId };
  repository.saveSession(scope, session);
  const current = runtime.getCurrent();
  if (current) {
    const { versionId, goalSetId, version, previousVersionId, transition, sourceTurnId, baselineRevisionId, baselineFingerprint, createdAt } = current;
    repository.saveGoalSet(scope, {
      versionId, goalSetId, version, previousVersionId, transition, sourceTurnId, baselineRevisionId, baselineFingerprint, createdAt,
      goals: current.goals.map(goal => ({
        agentGoalId: goal.agentGoalId, semanticKey: goal.semanticKey, priority: goal.priority, status: goal.status,
        parentAgentGoalId: goal.parentAgentGoalId, dependsOnAgentGoalIds: goal.dependsOnAgentGoalIds, provenance: goal.provenance,
        supersedes: goal.supersedes && {
          previousAgentGoalId: goal.supersedes.previousAgentGoalId, sourceTurnId: goal.supersedes.sourceTurnId,
          reasonCode: "semantic_replacement"
        }
      })),
      constraints: current.constraints.map(({ constraintId, kind, status, provenance }) => ({ constraintId, kind, status, provenance }))
    });
  }
  repository.saveMemory(scope, runtime.getMemory()?.listActive().map(boundedMemoryRecord) ?? []);
}

export function createStudioAgentTurn(input: Omit<ConstructorParameters<typeof AgentAssistantTurn>[0], "host">) {
  if (!runtime) throw new Error("Agent session unavailable");
  lastContext = input.bundle.context;
  return new AgentAssistantTurn({ ...input, host: runtime });
}

export async function revalidateAgent(bundle: DecisionContextBundle, isCurrent: () => boolean) {
  const session = runtime?.getSession();
  if (!runtime || !session || session.projectId !== bundle.context.projectId || session.designId !== bundle.context.designId || !isCurrent()) return;
  await runtime.revalidate({ ...bundle, isCurrent });
  if (session !== runtime?.getSession() || !isCurrent()) return;
  lastContext = bundle.context;
  syncSession();
}

export function finishAgentTurn(turnId: string, response?: AssistantDecisionResponse) {
  const memory = runtime?.getMemory();
  if (!memory) return;
  if (response && lastContext) {
    const current = runtime?.getCurrent();
    observeAssistantReply(memory, lastContext, turnId, response, current?.sourceTurnId === turnId && current.transition === "new");
  }
  syncSession();
}

export function observeStudioCandidate(candidate?: CandidateLayout) {
  const session = runtime?.getSession();
  const memory = runtime?.getMemory();
  if (!session || !memory || !runtime || (candidate && (candidate.projectId !== session.projectId || candidate.designId !== session.designId))) return;
  const active = isActiveCandidate(candidate) ? candidate : undefined;
  for (const ref of memory.listActive().filter(item => item.kind === "candidate_reference")) {
    if (active && ref.value && typeof ref.value === "object" && "candidateId" in ref.value && ref.value.candidateId === active.id) return;
    memory.invalidate(ref.memoryId, active ? "superseded" : "stale");
  }
  if (active) {
    const { sessionId, actorId, projectId, designId } = session;
    const { id: candidateId, generatedAgainstGoalSetVersionId } = active;
    memory.add({
      kind: "candidate_reference", scope: "session", value: { candidateId, generatedAgainstGoalSetVersionId },
      provenance: { source: "repository" }, observedRevisionId: active.baseRevisionId,
      observedFingerprint: active.baseContextFingerprint || active.decisionProposalSnapshot?.requestBaseline.contextFingerprint
    });
    runtime.getEventLog()?.recordCandidateProvenance(
      { sessionId, actorId, projectId, designId }, candidateId, generatedAgainstGoalSetVersionId,
      projectCandidateProvenance(generatedAgainstGoalSetVersionId, runtime.getCurrent()?.versionId)
    );
  }
  syncSession();
}

function resolveActorId(): string {
  if (typeof window === "undefined" && runtime?.getSession()) return runtime.getSession()!.actorId;
  return new LocalStorageDesignActorRepository().getCurrentActor().id;
}

function labelResolverFromContext(context: DecisionContext, locale: "zh" | "en"): AgentLabelResolver {
  const metricById = new Map(context.metricCatalog.map((metric) => [metric.metricId, metric.businessName[locale]]));
  const regionById = new Map((context.targetRegions ?? []).map((region) => [region.id, region.name[locale]]));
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
  const previousId = runtime.getSession()?.sessionId;
  if (runtime.activate(scope).sessionId !== previousId) {
    lastContext = undefined;
    repository = new InMemoryAgentRepository();
    syncSession();
  }
  return scope;
}

export function getAgentSession() {
  return runtime?.getSession();
}

export function commitAssistantLifecycleTurn(input: AgentCommitTurnInput): Promise<AgentHostCommitResult> {
  if (!runtime) return Promise.resolve({ status: "no_session" });
  lastContext = input.context;
  return runtime.commitAssistantLifecycleTurn(input);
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

export function getAgentUiProjection(locale: "zh" | "en" = "zh"): AgentUiProjection {
  if (!runtime) return { goalTransitions: [] };
  return runtime.getUiProjection(lastContext ? labelResolverFromContext(lastContext, locale) : identityResolver());
}

export function closeAgent(reason: "explicit" | "refresh"): void {
  runtime?.close(reason);
  repository = undefined;
  lastContext = undefined;
}

export function resetAgentBridgeForTest(): void {
  runtime = undefined;
  repository = undefined;
  lastContext = undefined;
}
