import { describe, expect, it } from "vitest";
import type { AssistantDecisionResponse, DecisionIntent } from "@/domain/decision-assistant";
import { AgentHostRuntime, type AgentHostRuntimeDeps } from "@/engines/decision-engine/agent-core/agent-host-runtime";
import type { AgentSessionScope } from "@/engines/decision-engine/agent-core/agent-session";
import { decisionContextFixture } from "./fixtures/decision-context";

const scope: AgentSessionScope = { actorId: "actor-1", projectId: "project-1", designId: "design-1" };

function deterministicDeps(): AgentHostRuntimeDeps {
  let session = 0;
  let goalSet = 0;
  let version = 0;
  let turn = 0;
  let memory = 0;
  return {
    now: () => "2026-01-01T00:00:00.000Z",
    createSessionId: () => `session-${++session}`,
    createGoalSetId: () => `gs-${++goalSet}`,
    createGoalSetVersionId: () => `v-${++version}`,
    createTurnId: () => `lifecycle-turn-${++turn}`,
    createMemoryId: () => `memory-${++memory}`
  };
}

function intent(goals: DecisionIntent["goals"]): AssistantDecisionResponse {
  return {
    type: "intent",
    message: "优化西侧",
    executableRequested: false,
    evidenceRefs: [],
    claims: [],
    assumptions: [],
    intent: {
      mode: "optimize",
      goals,
      regionIds: [],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: [],
      preferredOperations: [],
      spaceUnitReferences: []
    }
  };
}

function openRatioIntent(): AssistantDecisionResponse {
  return intent([{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary" }]);
}

function labels() {
  return {
    metricLabel: (metricId: string) => (metricId === "target-open-cell-ratio" ? "开敞度" : undefined),
    regionLabel: () => undefined
  };
}

describe("AgentHostRuntime", () => {
  it("activates a session and records session_opened", () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    const session = runtime.activate(scope);
    expect(session.status).toBe("active");
    expect(session.sessionId).toBe("session-1");
    expect(runtime.getEventLog()?.list().map((event) => event.eventType)).toEqual(["session_opened"]);
  });

  it("closes the old session and isolates a new bundle on scope change", () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    const first = runtime.activate(scope);
    const firstLog = runtime.getEventLog()!;

    const second = runtime.activate({ ...scope, projectId: "project-2" });
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.sessionId).toBe("session-2");
    expect(first.status).toBe("closed");
    expect(first.closedReason).toBe("scope_change");
    expect(firstLog.list().map((event) => event.eventType)).toEqual(["session_opened", "session_closed"]);
    expect(runtime.getEventLog()?.list().map((event) => event.eventType)).toEqual(["session_opened"]);
  });

  it("commits a real new GoalSetVersion for a normal intent turn, then refine", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const context = decisionContextFixture();

    const first = await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1",
      message: "优化",
      response: openRatioIntent(),
      context,
      contextFingerprint: "fp-1"
    });
    expect(first.status).toBe("committed");
    if (first.status !== "committed") return;
    expect(first.version.transition).toBe("new");
    expect(first.version.goals.length).toBeGreaterThan(0);
    expect(first.version.goals[0].agentGoalId).toBe("session-1:goal:1");

    const second = await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-2",
      message: "优化",
      response: openRatioIntent(),
      context,
      contextFingerprint: "fp-1"
    });
    expect(second.status).toBe("committed");
    if (second.status !== "committed") return;
    expect(second.version.transition).toBe("refine");
    expect(second.version.version).toBe(2);
    // Same semantic goal keeps its agentGoalId across refine.
    expect(second.version.goals[0].agentGoalId).toBe("session-1:goal:1");
  });

  it("commits the same turn at most once (recovery idempotency)", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const context = decisionContextFixture();

    const first = await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1", message: "优化", response: openRatioIntent(), context, contextFingerprint: "fp-1"
    });
    expect(first.status).toBe("committed");
    const retry = await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1", message: "优化", response: openRatioIntent(), context, contextFingerprint: "fp-1"
    });
    expect(retry.status).toBe("unchanged");
    expect(runtime.getCurrent()?.version).toBe(1);
  });

  it("performs deterministic whole-goal cancel via canonical command regardless of UI", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const context = decisionContextFixture();
    await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1", message: "优化", response: openRatioIntent(), context, contextFingerprint: "fp-1"
    });

    const result = await runtime.endCurrentGoal({ context, contextFingerprint: "fp-1" });
    expect(result.status).toBe("committed");
    if (result.status !== "committed") return;
    expect(result.version.transition).toBe("cancel");
    expect(result.version.goals.every((goal) => goal.status === "cancelled")).toBe(true);
    expect(result.version.sourceTurnId).toBe("lifecycle-turn-1");
  });

  it("does not fabricate state when ending with no active GoalSet", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const result = await runtime.endCurrentGoal({ context: decisionContextFixture(), contextFingerprint: "fp-1" });
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") return;
    expect(result.code).toBe("no_active_goal_set");
  });

  it("records and resolves generation-time proposal provenance", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const context = decisionContextFixture();
    await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1", message: "优化", response: openRatioIntent(), context, contextFingerprint: "fp-1"
    });
    const versionId = runtime.getCurrent()!.versionId;
    runtime.recordProposalProvenance("proposal-1");
    expect(runtime.resolveProposalProvenance("proposal-1")).toBe(versionId);
    expect(runtime.resolveProposalProvenance("proposal-2")).toBeUndefined();
  });

  it("projects a current goal summary and visible transitions", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const context = decisionContextFixture();
    await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1", message: "优化", response: openRatioIntent(), context, contextFingerprint: "fp-1"
    });

    const projection = runtime.getUiProjection(labels());
    expect(projection.currentGoalSummary?.labels).toEqual(["开敞度"]);
    expect(projection.goalTransitions.map((item) => item.transition)).toEqual(["new"]);
  });

  it("closes the session on refresh and clears the session-bound bundle", async () => {
    const runtime = new AgentHostRuntime(deterministicDeps());
    runtime.activate(scope);
    const context = decisionContextFixture();
    await runtime.commitAssistantLifecycleTurn({
      turnId: "turn-1", message: "优化", response: openRatioIntent(), context, contextFingerprint: "fp-1"
    });
    const closed = runtime.close("refresh");
    expect(closed?.status).toBe("closed");
    expect(closed?.closedReason).toBe("refresh");
    expect(runtime.getCurrent()).toBeUndefined();
  });
});
