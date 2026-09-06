import type {
  AgentGoalSetVersion,
  AgentOperation,
  AgentSession,
  AgentTransitionProposal,
  CandidateGoalProvenanceState
} from "@/domain/agent-core";
import { scopeEquals, type AgentActionScope } from "./agent-action-policy";

export type AgentEventType =
  | "session_opened"
  | "session_closed"
  | "transition_proposed"
  | "transition_validated"
  | "tool_invoked"
  | "domain_outcome"
  | "candidate_provenance"
  | "runtime_failure";

export type AgentDomainOutcomeCode =
  | "not_found"
  | "unresolved"
  | "ambiguous"
  | "unsupported"
  | "unknown"
  | "infeasible"
  | "candidate_not_found"
  | "confirmation_required"
  | "candidate_operation_locked"
  | "candidate_gate_required";

type AgentEventBase = {
  eventId: string;
  eventType: AgentEventType;
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
  turnId?: string;
  requestId?: string;
  createdAt: string;
};

export type AgentSessionOpenedEvent = AgentEventBase & {
  eventType: "session_opened";
  status: "active";
};

export type AgentSessionClosedEvent = AgentEventBase & {
  eventType: "session_closed";
  closedReason?: AgentSession["closedReason"];
};

export type AgentTransitionProposedEvent = AgentEventBase & {
  eventType: "transition_proposed";
  transition: AgentTransitionProposal["transition"];
  sourceTurnId?: string;
};

export type AgentTransitionValidatedEvent = AgentEventBase & {
  eventType: "transition_validated";
  goalSetVersionId: string;
  transition: AgentGoalSetVersion["transition"];
};

export type AgentToolInvokedEvent = AgentEventBase & {
  eventType: "tool_invoked";
  operationId: string;
  toolName: string;
  toolInputDigest: string;
  outcomeClass: AgentOperation["outcome"];
};

export type AgentRuntimeFailureEvent = AgentEventBase & {
  eventType: "runtime_failure";
  operationId: string;
  toolName: string;
  runtimeFailureKey: string;
};

export type AgentDomainOutcomeEvent = AgentEventBase & {
  eventType: "domain_outcome";
  outcomeCode: AgentDomainOutcomeCode;
};

export type AgentCandidateProvenanceEvent = AgentEventBase & {
  eventType: "candidate_provenance";
  candidateId: string;
  generatedAgainstGoalSetVersionId?: string;
  candidateGoalProvenanceState: CandidateGoalProvenanceState;
};

export type AgentEvent =
  | AgentSessionOpenedEvent
  | AgentSessionClosedEvent
  | AgentTransitionProposedEvent
  | AgentTransitionValidatedEvent
  | AgentToolInvokedEvent
  | AgentRuntimeFailureEvent
  | AgentDomainOutcomeEvent
  | AgentCandidateProvenanceEvent;

export class AgentEventLog {
  private sequence = 0;
  private readonly events: AgentEvent[] = [];
  private readonly now: () => string;

  constructor(private readonly deps: { scope: AgentActionScope; now?: () => string }) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  get boundScope(): AgentActionScope {
    return this.deps.scope;
  }

  recordSessionOpened(session: AgentSession): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, sessionScope(session))) return undefined;
    if (session.status !== "active") return undefined;
    return this.appendEvent("session_opened", { status: "active" });
  }

  recordSessionClosed(session: AgentSession): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, sessionScope(session))) return undefined;
    if (session.status !== "closed") return undefined;
    return this.appendEvent("session_closed", { closedReason: session.closedReason });
  }

  recordTransitionProposed(scope: AgentActionScope, proposal: AgentTransitionProposal): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, scope)) return undefined;
    return this.appendEvent("transition_proposed", {
      transition: proposal.transition,
      sourceTurnId: proposal.sourceTurnId
    });
  }

  recordTransitionValidated(scope: AgentActionScope, version: AgentGoalSetVersion): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, scope)) return undefined;
    return this.appendEvent("transition_validated", {
      goalSetVersionId: version.versionId,
      transition: version.transition
    });
  }

  recordOperation(scope: AgentActionScope, operation: AgentOperation, requestId?: string): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, scope)) return undefined;
    const runtimeFailureKey = validatedRuntimeFailureKey(operation);
    if (operation.outcome === "runtime_failure" && runtimeFailureKey === undefined) return undefined;
    const common = {
      turnId: operation.turnId,
      ...(requestId ? { requestId } : {})
    };
    const toolEvent = this.appendEvent("tool_invoked", {
      operationId: operation.operationId,
      toolName: operation.toolName,
      toolInputDigest: operation.toolInputDigest,
      outcomeClass: operation.outcome,
      ...common
    });
    if (runtimeFailureKey !== undefined) {
      this.appendEvent("runtime_failure", {
        operationId: operation.operationId,
        toolName: operation.toolName,
        runtimeFailureKey,
        ...common
      });
    }
    return toolEvent;
  }

  recordDomainOutcome(
    scope: AgentActionScope,
    outcomeCode: AgentDomainOutcomeCode,
    turnId?: string,
    requestId?: string
  ): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, scope)) return undefined;
    return this.appendEvent("domain_outcome", {
      outcomeCode,
      ...(turnId ? { turnId } : {}),
      ...(requestId ? { requestId } : {})
    });
  }

  recordCandidateProvenance(
    scope: AgentActionScope,
    candidateId: string,
    generatedAgainstGoalSetVersionId: string | undefined,
    state: CandidateGoalProvenanceState
  ): AgentEvent | undefined {
    if (!scopeEquals(this.deps.scope, scope)) return undefined;
    return this.appendEvent("candidate_provenance", {
      candidateId,
      ...(generatedAgainstGoalSetVersionId ? { generatedAgainstGoalSetVersionId } : {}),
      candidateGoalProvenanceState: state
    });
  }

  list(): AgentEvent[] {
    return this.events.map((event) => structuredClone(event));
  }

  get(eventId: string): AgentEvent | undefined {
    const event = this.events.find((item) => item.eventId === eventId);
    return event ? structuredClone(event) : undefined;
  }

  private appendEvent(eventType: AgentEventType, extra: Record<string, unknown>): AgentEvent {
    this.sequence += 1;
    const event = {
      eventId: `agent-event:${this.deps.scope.sessionId}:${this.sequence}:${eventType}`,
      eventType,
      sessionId: this.deps.scope.sessionId,
      actorId: this.deps.scope.actorId,
      projectId: this.deps.scope.projectId,
      ...(this.deps.scope.designId ? { designId: this.deps.scope.designId } : {}),
      createdAt: this.now(),
      ...extra
    } as AgentEvent;
    this.events.push(event);
    return event;
  }
}

function sessionScope(session: AgentSession): AgentActionScope {
  return {
    sessionId: session.sessionId,
    actorId: session.actorId,
    projectId: session.projectId,
    designId: session.designId
  };
}

function validatedRuntimeFailureKey(operation: AgentOperation): string | undefined {
  if (operation.outcome !== "runtime_failure") return undefined;
  const key = operation.runtimeFailureKey;
  return typeof key === "string" && key.trim().length > 0 ? key : undefined;
}
