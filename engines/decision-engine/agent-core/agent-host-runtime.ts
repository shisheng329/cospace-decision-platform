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
};

export type AgentEndGoalInput = {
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
  let versionSeq = 0;
  let memorySeq = 0;
  const randomId = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return {
    now: () => new Date().toISOString(),
    createSessionId: randomId,
    createGoalSetId: () => `goal-set-${++goalSetSeq}`,
    createGoalSetVersionId: () => `goal-set-version-${++versionSeq}`,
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

  async commitAssistantLifecycleTurn(input: AgentCommitTurnInput): Promise<AgentHostCommitResult> {
    if (this.committedTurnIds.has(input.turnId)) return { status: "unchanged" };
    if (!this.session || !this.goalManager || !this.eventLog) return { status: "no_session" };

    const proposal = deriveAgentTransitionProposal({
      message: input.message,
      response: input.response,
      hasActiveGoalSet: this.goalManager.getCurrent() !== undefined,
      metricAliases: input.metricAliases,
      sourceTurnId: input.turnId,
      baselineRevisionId: input.context.workingRevisionId,
      baselineFingerprint: input.contextFingerprint
    });
    if (!proposal) return { status: "no_transition" };

    const scope = sessionToActionScope(this.session);
    this.eventLog.recordTransitionProposed(scope, proposal);
    const result = await this.goalManager.applyTransition({
      proposal,
      expectedCurrentVersionId: this.goalManager.getCurrent()?.versionId,
      context: input.context,
      contextFingerprint: input.contextFingerprint,
      sourceRequirement: input.message,
      validatedIntent: input.response.type === "intent" ? input.response.intent : undefined
    });

    if (result.status === "committed") {
      this.committedTurnIds.add(input.turnId);
      this.eventLog.recordTransitionValidated(scope, result.version);
    }
    return result;
  }

  async endCurrentGoal(input: AgentEndGoalInput): Promise<AgentEndGoalResult> {
    if (!this.session || !this.goalManager || !this.eventLog) return { status: "no_session" };
    const current = this.goalManager.getCurrent();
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
      // Canonical whole-goal lifecycle command, independent of UI locale.
      sourceRequirement: "结束当前目标",
      validatedIntent: undefined
    });
    if (result.status === "committed") {
      this.committedTurnIds.add(proposal.sourceTurnId);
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
