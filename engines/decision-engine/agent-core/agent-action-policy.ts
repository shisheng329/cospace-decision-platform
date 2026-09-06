import type {
  AssistantDecisionResponse,
  DecisionIntent,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import { hasConfirmedDestructiveIntent } from "../conversation-policy";

export type AgentActionScope = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
};

export type AgentDestructiveConfirmationContext = {
  scope: AgentActionScope;
  state?: DestructiveIntentState;
};

export type AgentCandidateGateProjection = {
  activeCandidateId?: string;
  gatePhase?:
    | "turn_pending"
    | "turn_failed"
    | "planning_blocked"
    | "pending_replacement"
    | "replacement_stale";
  mutationBlocked: boolean;
  planningAuthorizedByHostGate: boolean;
};

export type AgentActionKind = "advisory" | "planning";

export type AgentPolicyAction = {
  kind: AgentActionKind;
  intent?: DecisionIntent;
};

export type AgentPolicyReason =
  | "advisory_allowed"
  | "planning_allowed"
  | "confirmation_required"
  | "scope_mismatch"
  | "candidate_gate_required";

export type AgentPolicyResult =
  | { decision: "allow"; reason: "advisory_allowed" | "planning_allowed" }
  | { decision: "requires_confirmation"; reason: "confirmation_required" }
  | { decision: "blocked"; reason: "scope_mismatch" }
  | { decision: "defer_to_host_gate"; reason: "candidate_gate_required" };

export function scopeEquals(left: AgentActionScope, right: AgentActionScope): boolean {
  return left.sessionId === right.sessionId
    && left.actorId === right.actorId
    && left.projectId === right.projectId
    && left.designId === right.designId;
}

function intentResponseProjection(intent: DecisionIntent): AssistantDecisionResponse {
  return {
    type: "intent",
    message: "",
    executableRequested: true,
    evidenceRefs: [],
    claims: [],
    assumptions: [],
    intent
  };
}

export class AgentActionPolicy {
  constructor(readonly verifiedScope: AgentActionScope) {}

  evaluate(input: {
    scope: AgentActionScope;
    action: AgentPolicyAction;
    destructiveConfirmation?: AgentDestructiveConfirmationContext;
    candidateGate?: AgentCandidateGateProjection;
  }): AgentPolicyResult {
    if (!scopeEquals(this.verifiedScope, input.scope)) {
      return { decision: "blocked", reason: "scope_mismatch" };
    }

    if (input.action.intent?.mode === "remove") {
      if (!this.removeConfirmed(input.action.intent, input.destructiveConfirmation)) {
        return { decision: "requires_confirmation", reason: "confirmation_required" };
      }
    }

    if (input.action.kind === "planning") {
      const activeCandidate = Boolean(input.candidateGate?.activeCandidateId);
      if (activeCandidate && !input.candidateGate?.planningAuthorizedByHostGate) {
        return { decision: "defer_to_host_gate", reason: "candidate_gate_required" };
      }
    }

    return input.action.kind === "planning"
      ? { decision: "allow", reason: "planning_allowed" }
      : { decision: "allow", reason: "advisory_allowed" };
  }

  private removeConfirmed(
    intent: DecisionIntent,
    confirmation: AgentDestructiveConfirmationContext | undefined
  ): boolean {
    if (intent.referencedDisplayCodes.length !== 1) return false;
    if (!confirmation) return false;
    if (!scopeEquals(this.verifiedScope, confirmation.scope)) return false;
    return hasConfirmedDestructiveIntent(intentResponseProjection(intent), confirmation.state);
  }
}
