import { describe, expect, it } from "vitest";
import type { DecisionIntent, DestructiveIntentState } from "@/domain/decision-assistant";
import {
  AgentActionPolicy,
  type AgentActionScope,
  type AgentCandidateGateProjection,
  type AgentDestructiveConfirmationContext
} from "@/engines/decision-engine/agent-core/agent-action-policy";

const scope: AgentActionScope = {
  sessionId: "session-1",
  actorId: "actor-1",
  projectId: "project-1",
  designId: "design-1"
};

function policy(s: AgentActionScope = scope): AgentActionPolicy {
  return new AgentActionPolicy(s);
}

function optimizeIntent(): DecisionIntent {
  return {
    mode: "optimize",
    goals: [{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary" }],
    regionIds: [],
    referencedDisplayCodes: [],
    protectedDisplayCodes: [],
    forbiddenOperations: [],
    preferredOperations: [],
    spaceUnitReferences: []
  };
}

function removeIntent(targets: string[]): DecisionIntent {
  return {
    mode: "remove",
    goals: [],
    regionIds: [],
    referencedDisplayCodes: targets,
    protectedDisplayCodes: [],
    forbiddenOperations: [],
    preferredOperations: [],
    spaceUnitReferences: []
  };
}

function confirmedRemoveState(target: string): DestructiveIntentState {
  return {
    operation: "remove",
    sourceUserTurnId: "turn-1",
    sourceUserMessage: "remove",
    targetPendingConfirmation: false,
    confirmedTargetCode: target,
    confirmedByUserTurnId: "turn-1"
  };
}

function confirmation(
  s: AgentActionScope = scope,
  state: DestructiveIntentState = confirmedRemoveState("A3")
): AgentDestructiveConfirmationContext {
  return { scope: s, state };
}

function gate(overrides: Partial<AgentCandidateGateProjection> = {}): AgentCandidateGateProjection {
  return {
    activeCandidateId: undefined,
    mutationBlocked: false,
    planningAuthorizedByHostGate: false,
    ...overrides
  };
}

describe("AgentActionPolicy", () => {
  it("allows advisory actions", () => {
    expect(policy().evaluate({ scope, action: { kind: "advisory" } })).toEqual({
      decision: "allow",
      reason: "advisory_allowed"
    });
  });

  it("allows planning without a Candidate conflict", () => {
    expect(policy().evaluate({ scope, action: { kind: "planning", intent: optimizeIntent() } })).toEqual({
      decision: "allow",
      reason: "planning_allowed"
    });
  });

  it("allows analysis even with an active Candidate", () => {
    const candidateGate = gate({ activeCandidateId: "candidate-1", mutationBlocked: true });
    expect(policy().evaluate({ scope, action: { kind: "advisory" }, candidateGate })).toEqual({
      decision: "allow",
      reason: "advisory_allowed"
    });
  });

  it.each([
    ["session", { sessionId: "session-other" }],
    ["actor", { actorId: "actor-other" }],
    ["project", { projectId: "project-other" }],
    ["design", { designId: "design-other" }]
  ])("blocks an exact %s scope mismatch", (_label, overrides) => {
    const mismatched = { ...scope, ...overrides };
    expect(policy().evaluate({ scope: mismatched, action: { kind: "advisory" } })).toEqual({
      decision: "blocked",
      reason: "scope_mismatch"
    });
  });

  it("is deterministic for the same input", () => {
    const input = { scope, action: { kind: "planning" as const, intent: optimizeIntent() } };
    const first = policy().evaluate(input);
    const second = policy().evaluate(input);
    expect(first).toEqual(second);
  });

  it("requires confirmation for an unconfirmed remove", () => {
    expect(policy().evaluate({ scope, action: { kind: "planning", intent: removeIntent(["A3"]) } })).toEqual({
      decision: "requires_confirmation",
      reason: "confirmation_required"
    });
  });

  it("requires confirmation for a zero-target remove even with a confirmation present", () => {
    expect(policy().evaluate({
      scope,
      action: { kind: "planning", intent: removeIntent([]) },
      destructiveConfirmation: confirmation()
    })).toEqual({ decision: "requires_confirmation", reason: "confirmation_required" });
  });

  it("requires confirmation for a multi-target remove even when the first target is confirmed", () => {
    expect(policy().evaluate({
      scope,
      action: { kind: "planning", intent: removeIntent(["A3", "B7"]) },
      destructiveConfirmation: confirmation(scope, confirmedRemoveState("A3"))
    })).toEqual({ decision: "requires_confirmation", reason: "confirmation_required" });
  });

  it("allows a matching confirmed remove", () => {
    expect(policy().evaluate({
      scope,
      action: { kind: "planning", intent: removeIntent(["A3"]) },
      destructiveConfirmation: confirmation()
    })).toEqual({ decision: "allow", reason: "planning_allowed" });
  });

  it("requires confirmation when the confirmed target differs", () => {
    expect(policy().evaluate({
      scope,
      action: { kind: "planning", intent: removeIntent(["A3"]) },
      destructiveConfirmation: confirmation(scope, confirmedRemoveState("B7"))
    })).toEqual({ decision: "requires_confirmation", reason: "confirmation_required" });
  });

  it.each([
    ["session", { sessionId: "session-other" }],
    ["actor", { actorId: "actor-other" }],
    ["project", { projectId: "project-other" }],
    ["design", { designId: "design-other" }]
  ])("treats a confirmation from another %s scope as invalid", (_label, overrides) => {
    expect(policy().evaluate({
      scope,
      action: { kind: "planning", intent: removeIntent(["A3"]) },
      destructiveConfirmation: confirmation({ ...scope, ...overrides })
    })).toEqual({ decision: "requires_confirmation", reason: "confirmation_required" });
  });

  it("defers planning for an active Candidate without host gate authorization", () => {
    const candidateGate = gate({ activeCandidateId: "candidate-1", planningAuthorizedByHostGate: false });
    expect(policy().evaluate({ scope, action: { kind: "planning", intent: optimizeIntent() }, candidateGate })).toEqual({
      decision: "defer_to_host_gate",
      reason: "candidate_gate_required"
    });
  });

  it("allows planning for an active Candidate with host gate authorization", () => {
    const candidateGate = gate({ activeCandidateId: "candidate-1", planningAuthorizedByHostGate: true });
    expect(policy().evaluate({ scope, action: { kind: "planning", intent: optimizeIntent() }, candidateGate })).toEqual({
      decision: "allow",
      reason: "planning_allowed"
    });
  });

  it("does not mutate the candidate gate projection", () => {
    const candidateGate = gate({ activeCandidateId: "candidate-1", planningAuthorizedByHostGate: false });
    const before = { ...candidateGate };
    policy().evaluate({ scope, action: { kind: "planning", intent: optimizeIntent() }, candidateGate });
    expect(candidateGate).toEqual(before);
  });
});
