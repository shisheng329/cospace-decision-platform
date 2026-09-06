import { describe, expect, it } from "vitest";
import type {
  AgentGoal,
  AgentConstraint,
  AgentGoalSetVersion,
  AgentOperation,
  AgentSession,
  AgentTransitionProposal
} from "@/domain/agent-core";
import { AgentEventLog } from "@/engines/decision-engine/agent-core/agent-event-log";
import type { AgentActionScope } from "@/engines/decision-engine/agent-core/agent-action-policy";

const scope: AgentActionScope = {
  sessionId: "session-1",
  actorId: "actor-1",
  projectId: "project-1",
  designId: "design-1"
};

function eventLog(s: AgentActionScope = scope): AgentEventLog {
  return new AgentEventLog({ scope: s, now: () => "2026-01-01T00:00:00.000Z" });
}

function sessionFixture(overrides: Partial<AgentSession> = {}): AgentSession {
  return {
    sessionId: "session-1",
    actorId: "actor-1",
    projectId: "project-1",
    designId: "design-1",
    status: "active",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  };
}

function proposalFixture(): AgentTransitionProposal {
  return {
    transition: "refine",
    sourceTurnId: "turn-1",
    baselineRevisionId: "revision-1",
    baselineFingerprint: "fp-1"
  };
}

const goal: AgentGoal = {
  agentGoalId: "goal-1",
  semanticKey: "{}",
  sourceMeaning: "绿化",
  priority: "primary",
  status: "active",
  dependsOnAgentGoalIds: [],
  provenance: { createdInTurnId: "turn-1", createdInVersion: "v-1" }
};

const constraint: AgentConstraint = {
  constraintId: "constraint-1",
  kind: "protected_object",
  sourceMeaning: "A3",
  status: "active",
  provenance: { createdInTurnId: "turn-1" }
};

function versionFixture(): AgentGoalSetVersion {
  return {
    versionId: "v-1",
    goalSetId: "gs-1",
    version: 1,
    transition: "new",
    goals: [goal],
    constraints: [constraint],
    sourceTurnId: "turn-1",
    baselineRevisionId: "revision-1",
    baselineFingerprint: "fp-1",
    createdAt: "2026-01-01T00:00:00.000Z"
  };
}

function operationFixture(overrides: Partial<AgentOperation> = {}): AgentOperation {
  return {
    operationId: "agent-op:turn-1:request-1:1:getCurrentProjectContext",
    turnId: "turn-1",
    toolName: "getCurrentProjectContext",
    toolInputDigest: "digest-1",
    outcome: "domain_outcome",
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: "2026-01-01T00:00:01.000Z",
    ...overrides
  };
}

describe("AgentEventLog", () => {
  it("assigns deterministic event IDs and preserves append order", () => {
    const log = eventLog();
    const opened = log.recordSessionOpened(sessionFixture());
    const closed = log.recordSessionClosed(sessionFixture({ status: "closed", closedReason: "explicit" }));
    expect(opened?.eventId).toBe("agent-event:session-1:1:session_opened");
    expect(closed?.eventId).toBe("agent-event:session-1:2:session_closed");
    expect(log.list().map((event) => event.eventId)).toEqual([
      "agent-event:session-1:1:session_opened",
      "agent-event:session-1:2:session_closed"
    ]);
  });

  it("uses the injected now() for createdAt", () => {
    const log = eventLog();
    const event = log.recordSessionOpened(sessionFixture());
    expect(event?.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("projects a bounded session_opened event", () => {
    const event = eventLog().recordSessionOpened(sessionFixture());
    expect(event).toMatchObject({ eventType: "session_opened", status: "active" });
  });

  it("projects a bounded session_closed event with closedReason", () => {
    const event = eventLog().recordSessionClosed(sessionFixture({ status: "closed", closedReason: "scope_change" }));
    expect(event).toMatchObject({ eventType: "session_closed", closedReason: "scope_change" });
  });

  it("rejects a session_opened whose session is not active and appends nothing", () => {
    const log = eventLog();
    expect(log.recordSessionOpened(sessionFixture({ status: "closed" }))).toBeUndefined();
    expect(log.list()).toHaveLength(0);
  });

  it("rejects a session_closed whose session is not closed and appends nothing", () => {
    const log = eventLog();
    expect(log.recordSessionClosed(sessionFixture({ status: "active" }))).toBeUndefined();
    expect(log.list()).toHaveLength(0);
  });

  it("projects transition_proposed without the source user message", () => {
    const event = eventLog().recordTransitionProposed(scope, proposalFixture());
    expect(event).toMatchObject({ eventType: "transition_proposed", transition: "refine", sourceTurnId: "turn-1" });
    expect(event).not.toHaveProperty("userMessage");
    expect(event).not.toHaveProperty("baselineRevisionId");
  });

  it("projects transition_validated with exact versionId and no goals/constraints", () => {
    const event = eventLog().recordTransitionValidated(scope, versionFixture());
    expect(event).toMatchObject({ eventType: "transition_validated", goalSetVersionId: "v-1", transition: "new" });
    expect(event).not.toHaveProperty("goals");
    expect(event).not.toHaveProperty("constraints");
    expect(event).not.toHaveProperty("groundedGoalSet");
    expect(JSON.stringify(event)).not.toContain("绿化");
  });

  it("projects a domain operation as exactly one tool_invoked event", () => {
    const log = eventLog();
    const event = log.recordOperation(scope, operationFixture());
    expect(event?.eventType).toBe("tool_invoked");
    expect(log.list()).toHaveLength(1);
    expect(log.list()[0].eventType).toBe("tool_invoked");
  });

  it("projects a runtime failure as tool_invoked plus runtime_failure with the key preserved", () => {
    const log = eventLog();
    log.recordOperation(scope, operationFixture({
      outcome: "runtime_failure",
      runtimeFailureKey: "planning:unexpected_runtime_error"
    }));
    const events = log.list();
    expect(events.map((event) => event.eventType)).toEqual(["tool_invoked", "runtime_failure"]);
    expect(events[1]).toMatchObject({
      eventType: "runtime_failure",
      runtimeFailureKey: "planning:unexpected_runtime_error",
      toolName: "getCurrentProjectContext"
    });
  });

  it("appends nothing for a runtime_failure operation with a missing key (no partial tool_invoked)", () => {
    const log = eventLog();
    expect(log.recordOperation(scope, operationFixture({ outcome: "runtime_failure" }))).toBeUndefined();
    expect(log.list()).toHaveLength(0);
  });

  it("appends nothing for a runtime_failure operation with a whitespace key (atomic rejection)", () => {
    const log = eventLog();
    expect(log.recordOperation(scope, operationFixture({
      outcome: "runtime_failure",
      runtimeFailureKey: "   "
    }))).toBeUndefined();
    expect(log.list()).toHaveLength(0);
  });

  it("does not fabricate a domain outcome code from a domain operation", () => {
    const event = eventLog().recordOperation(scope, operationFixture());
    expect(event).not.toHaveProperty("outcomeCode");
  });

  it("records an explicit bounded domain_outcome", () => {
    const event = eventLog().recordDomainOutcome(scope, "confirmation_required", "turn-1", "request-1");
    expect(event).toMatchObject({ eventType: "domain_outcome", outcomeCode: "confirmation_required", turnId: "turn-1", requestId: "request-1" });
  });

  it("records candidate provenance with only bounded fields", () => {
    const event = eventLog().recordCandidateProvenance(scope, "candidate-1", "v-4", "aligned");
    expect(event).toMatchObject({
      eventType: "candidate_provenance",
      candidateId: "candidate-1",
      generatedAgainstGoalSetVersionId: "v-4",
      candidateGoalProvenanceState: "aligned"
    });
  });

  it.each(["aligned", "unresolved", "unknown", "different"] as const)("accepts canonical provenance state %s", (state) => {
    const event = eventLog().recordCandidateProvenance(scope, "candidate-1", undefined, state);
    expect(event).toMatchObject({ candidateGoalProvenanceState: state });
  });

  it("rejects a mismatched scope and appends nothing", () => {
    const log = eventLog();
    const mismatched = { ...scope, actorId: "actor-other" };
    expect(log.recordDomainOutcome(mismatched, "confirmation_required")).toBeUndefined();
    expect(log.list()).toHaveLength(0);
  });

  it("isolates collaborator logs", () => {
    const logA = eventLog(scope);
    const logB = eventLog({ ...scope, actorId: "actor-b", sessionId: "session-b" });
    logA.recordDomainOutcome(scope, "confirmation_required");
    expect(logB.recordDomainOutcome(scope, "confirmation_required")).toBeUndefined();
    expect(logA.list()).toHaveLength(1);
    expect(logB.list()).toHaveLength(0);
  });

  it("returns a fresh copy from list()", () => {
    const log = eventLog();
    log.recordSessionOpened(sessionFixture());
    const first = log.list();
    const second = log.list();
    expect(first).toEqual(second);
    expect(first[0]).not.toBe(second[0]);
  });

  it("returns a fresh copy from get()", () => {
    const log = eventLog();
    const event = log.recordSessionOpened(sessionFixture());
    const got = log.get(event!.eventId);
    expect(got).toEqual(event);
    expect(got).not.toBe(event);
  });

  it("caller mutation of a returned event cannot mutate the internal log", () => {
    const log = eventLog();
    log.recordSessionOpened(sessionFixture());
    const returned = log.list()[0];
    (returned as { status: string }).status = "closed";
    expect(log.list()[0]).toMatchObject({ status: "active" });
  });

  it("does not survive malicious extra fields into projected events", () => {
    const log = eventLog();
    const malicious = {
      ...operationFixture(),
      apiKey: "secret",
      prompt: "full prompt"
    } as unknown as AgentOperation;
    const event = log.recordOperation(scope, malicious);
    expect(JSON.stringify(event)).not.toContain("secret");
    expect(JSON.stringify(event)).not.toContain("prompt");
    expect(event).not.toHaveProperty("apiKey");
    expect(event).not.toHaveProperty("prompt");
  });

  it("exposes no generic append API", () => {
    expect((eventLog() as unknown as { append?: unknown }).append).toBeUndefined();
  });
});
