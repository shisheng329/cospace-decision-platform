import type {
  AgentGoalSetVersion,
  AgentSession,
  AgentTransitionProposal
} from "@/domain/agent-core";
import type { AssistantDecisionResponse } from "@/domain/decision-assistant";
import type { DecisionContext } from "@/domain/decision";
import { AgentSessionManager, type AgentSessionScope } from "./agent-session";
import { GoalManager, type GoalManagerRejectionCode } from "./goal-manager";
import { WorkingMemoryStore, type WorkingMemoryDeps } from "./working-memory-store";
import { AgentEventLog } from "./agent-event-log";
import { deriveAgentTransitionProposal } from "./agent-turn-router";
import type { AgentActionScope } from "./agent-action-policy";
import {
  projectCurrentGoalSummary,
  projectVisibleTransitions,
  type AgentLabelResolver,
  type AgentUiProjection
} from "./agent-ui-projection";

export type AgentHostRuntimeDeps = {
  now?: () => string;
  createSessionId?: () => string;
  createGoalSetId?: () => string;
  createGoalSetVersionId?: () => string;
  createTurnId?: () => string;
  createMemoryId?: () => string;
};

export type AgentHostCommitResult =
  | { status: "committed"; version: AgentGoalSetVersion }
  | { status: "rejected"; code: GoalManagerRejectionCode; message: string; issues?: string[] }
  | { status: "clarification_required"; code: "ambiguous_cancel" | "ambiguous_refinement"; message: string }
  | { status: "no_transition" }
  | { status: "unchanged" }
  | { status: "no_session" };

export type AgentCommitTurnInput = {
  turnId: string;
  message: string;
  response: AssistantDecisionResponse;
  context: DecisionContext;
  contextFingerprint: string;
  metricAliases?: readonly string[];
  requestId?: string;
  isCurrent?: () => boolean;
};

export type AgentEndGoalInput = {
  isCurrent?: () => boolean;
  context: DecisionContext;
  contextFingerprint: string;
};

export type AgentEndGoalResult =
  | { status: "committed"; version: AgentGoalSetVersion }
  | { status: "rejected"; code: "no_active_goal_set" | GoalManagerRejectionCode; message: string; issues?: string[] }
  | { status: "no_session" };

function defaultDeps(): Required<AgentHostRuntimeDeps> {
  let turnSeq = 0;
  let goalSetSeq = 0;
  let memorySeq = 0;
  const randomId = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return {
    now: () => new Date().toISOString(),
    createSessionId: randomId,
    createGoalSetId: () => `goal-set-${++goalSetSeq}`,
    createGoalSetVersionId: () => `goal-set-version-${randomId()}`,
    createTurnId: () => `agent-turn-${++turnSeq}`,
    createMemoryId: () => `memory-${++memorySeq}`
  };
}

function sessionToActionScope(session: AgentSession): AgentActionScope {
  return {
    sessionId: session.sessionId,
    actorId: session.actorId,
    projectId: session.projectId,
    designId: session.designId
  };
}

/**
 * Session-only Agent lifecycle host. Owns exactly one AgentSessionManager and
 * rebuilds the session-bound bundle (GoalManager, WorkingMemoryStore,
 * AgentEventLog) whenever the session identity changes. It is NOT Zustand
 * authority and owns no formal Project/Design/Candidate data.
 */
export class AgentHostRuntime {
  private readonly deps: Required<AgentHostRuntimeDeps>;
  private readonly sessionManager: AgentSessionManager;
  private session: AgentSession | undefined;
  private goalManager: GoalManager | undefined;
  private memory: WorkingMemoryStore | undefined;
  private eventLog: AgentEventLog | undefined;
  private readonly committedTurnIds = new Set<string>();
  private readonly proposalProvenance = new Map<string, string>();

  constructor(deps: AgentHostRuntimeDeps = {}) {
    this.deps = { ...defaultDeps(), ...deps };
    this.sessionManager = new AgentSessionManager({
      now: this.deps.now,
      createSessionId: this.deps.createSessionId
    });
  }

  getSession(): AgentSession | undefined {
    return this.session;
  }

  getCurrent(): AgentGoalSetVersion | undefined {
    return this.goalManager?.getCurrent();
  }

  getEventLog(): AgentEventLog | undefined {
    return this.eventLog;
  }

  getMemory(): WorkingMemoryStore | undefined {
    return this.memory;
  }

  activate(scope: AgentSessionScope): AgentSession {
    const session = this.sessionManager.ensureSession(scope);
    if (this.session && this.session.sessionId !== session.sessionId) {
      this.eventLog?.recordSessionClosed(this.session);
      this.rebuildBundle(session);
      this.eventLog?.recordSessionOpened(session);
      this.committedTurnIds.clear();
      this.proposalProvenance.clear();
    } else if (!this.session) {
      this.rebuildBundle(session);
      this.eventLog?.recordSessionOpened(session);
    }
    this.session = session;
    return session;
  }

  close(reason: "explicit" | "refresh"): AgentSession | undefined {
    const closed = this.sessionManager.close(reason);
    if (closed) {
      this.eventLog?.recordSessionClosed(closed);
      this.session = closed;
      this.goalManager = undefined;
      this.memory = undefined;
      this.eventLog = undefined;
      this.committedTurnIds.clear();
      this.proposalProvenance.clear();
    }
    return closed;
  }

  planningIntent() {
    return this.goalManager?.planningIntent();
  }

  private observeBaseline(input: AgentEndGoalInput) {
    this.memory?.revalidate({
      revisionId: input.context.workingRevisionId,
      fingerprint: input.contextFingerprint,
      displayCodes: input.context.placements.flatMap(placement => placement.displayCode ? [placement.displayCode] : []),
      currentGoalSetVersionId: this.getCurrent()?.versionId
    });
  }

  private recordVersion(version: AgentGoalSetVersion, input: AgentEndGoalInput) {
    this.committedTurnIds.add(version.sourceTurnId);
    this.observeBaseline(input);
    if (!version.goals.some(goal => goal.status !== "cancelled" && goal.status !== "superseded")) return;
    const reference = {
      scope: "session" as const,
      observedRevisionId: version.baselineRevisionId,
      observedFingerprint: version.baselineFingerprint,
      value: { goalSetVersionId: version.versionId },
      provenance: { source: "local_engine" as const, turnId: version.sourceTurnId }
    };
    this.memory?.add({ ...reference, kind: "goal_reference" });
    if (version.constraints.some(constraint => constraint.status === "active")) {
      this.memory?.add({ ...reference, kind: "constraint" });
    }
  }

  async revalidate(input: AgentEndGoalInput): Promise<AgentHostCommitResult> {
    if (!this.session || !this.goalManager || !this.eventLog) return { status: "no_session" };
    if (input.isCurrent && !input.isCurrent()) return { status: "unchanged" };
    this.observeBaseline(input);
    const current = this.getCurrent();
    if (!current || !current.goals.some(goal => goal.status !== "cancelled" && goal.status !== "superseded")
      || (current.baselineRevisionId === input.context.workingRevisionId && current.baselineFingerprint === input.contextFingerprint)) {
      return { status: "unchanged" };
    }
    const proposal: AgentTransitionProposal = {
      transition: "system_revalidate", sourceTurnId: this.deps.createTurnId(),
      baselineRevisionId: input.context.workingRevisionId, baselineFingerprint: input.contextFingerprint
    };
    const manager = this.goalManager;
    const scope = sessionToActionScope(this.session);
    this.eventLog.recordTransitionProposed(scope, proposal);
    const result = await manager.applyTransition({
      ...input, proposal, expectedCurrentVersionId: current.versionId,
      sourceRequirement: current.groundedGoalSet?.sourceRequirement ?? "",
      isCurrent: () => this.goalManager === manager && (input.isCurrent?.() ?? true)
    });
    if (this.goalManager !== manager) return { status: "no_session" };
    if (result.status === "committed") {
      this.recordVersion(result.version, input);
      this.eventLog.recordTransitionValidated(scope, result.version);
    }
    return result;
  }

  async commitAssistantLifecycleTurn(input: AgentCommitTurnInput): Promise<AgentHostCommitResult> {
    if (this.committedTurnIds.has(input.turnId)) return { status: "unchanged" };
    if (!this.session || !this.goalManager || !this.eventLog) return { status: "no_session" };

    const manager = this.goalManager;
    const proposal = deriveAgentTransitionProposal({
      message: input.message,
      response: input.response,
      hasActiveGoalSet: Boolean(this.getCurrent()?.goals.some(goal => goal.status !== "cancelled" && goal.status !== "superseded")),
      metricAliases: input.metricAliases,
      sourceTurnId: input.turnId,
      baselineRevisionId: input.context.workingRevisionId,
      baselineFingerprint: input.contextFingerprint
    });
    if (!proposal) return { status: "no_transition" };
    // An explicit edit of one object may be valid without defining a long-lived metric goal.
    if (input.response.type === "intent" && !input.response.intent.goals.length && proposal.transition === "new"
      && ["add", "move", "rotate", "remove"].includes(input.response.intent.mode)) return { status: "no_transition" };

    const scope = sessionToActionScope(this.session);
    this.eventLog.recordTransitionProposed(scope, proposal);
    const result = await this.goalManager.applyTransition({
      proposal,
      expectedCurrentVersionId: manager.getCurrent()?.versionId,
      isCurrent: () => this.goalManager === manager && (input.isCurrent?.() ?? true),
      context: input.context,
      contextFingerprint: input.contextFingerprint,
      sourceRequirement: input.message,
      validatedIntent: input.response.type === "intent" ? input.response.intent : undefined
    });

    if (this.goalManager !== manager) return { status: "no_session" };
    if (result.status === "committed") {
      this.recordVersion(result.version, input);
      this.eventLog.recordTransitionValidated(scope, result.version);
    }
    return result;
  }

  async endCurrentGoal(input: AgentEndGoalInput): Promise<AgentEndGoalResult> {
    if (!this.session || !this.goalManager || !this.eventLog) return { status: "no_session" };
    const manager = this.goalManager;
    const current = manager.getCurrent();
    if (!current) return { status: "rejected", code: "no_active_goal_set", message: "No active GoalSet exists." };

    const proposal: AgentTransitionProposal = {
      transition: "cancel",
      sourceTurnId: this.deps.createTurnId(),
      baselineRevisionId: input.context.workingRevisionId,
      baselineFingerprint: input.contextFingerprint
    };
    const scope = sessionToActionScope(this.session);
    this.eventLog.recordTransitionProposed(scope, proposal);
    const result = await this.goalManager.applyTransition({
      proposal,
      expectedCurrentVersionId: current.versionId,
      context: input.context,
      contextFingerprint: input.contextFingerprint,
      isCurrent: () => this.goalManager === manager && (input.isCurrent?.() ?? true),
      // Canonical whole-goal lifecycle command, independent of UI locale.
      sourceRequirement: "结束当前目标",
      validatedIntent: undefined
    });
    if (this.goalManager !== manager) return { status: "no_session" };
    if (result.status === "committed") {
      this.recordVersion(result.version, input);
      this.eventLog.recordTransitionValidated(scope, result.version);
      return { status: "committed", version: result.version };
    }
    if (result.status === "clarification_required") {
      // Whole-goal cancel is deterministic and never ambiguous; defensive mapping.
      return { status: "rejected", code: "invalid_transition", message: result.message };
    }
    return result;
  }

  getUiProjection(labels: AgentLabelResolver): AgentUiProjection {
    const events = this.eventLog?.list() ?? [];
    return {
      currentGoalSummary: projectCurrentGoalSummary(this.goalManager?.getCurrent(), labels),
      goalTransitions: projectVisibleTransitions(events)
    };
  }

  recordProposalProvenance(proposalId: string): void {
    const current = this.goalManager?.getCurrent();
    if (current) this.proposalProvenance.set(proposalId, current.versionId);
  }

  resolveProposalProvenance(proposalId: string): string | undefined {
    return this.proposalProvenance.get(proposalId);
  }

  private rebuildBundle(session: AgentSession): void {
    this.goalManager = new GoalManager({
      sessionId: session.sessionId,
      now: this.deps.now,
      createGoalSetId: this.deps.createGoalSetId,
      createGoalSetVersionId: this.deps.createGoalSetVersionId
    });
    const memoryDeps: WorkingMemoryDeps = {
      sessionId: session.sessionId,
      now: this.deps.now,
      createMemoryId: this.deps.createMemoryId
    };
    this.memory = new WorkingMemoryStore(memoryDeps);
    this.eventLog = new AgentEventLog({
      scope: sessionToActionScope(session),
      now: this.deps.now
    });
  }
}
