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

  it("A/D/I keeps constraints across turns and revalidates the authoritative revision before continuing", async () => {
    const host = new AgentHostRuntime(deterministicDeps());
    host.activate(scope);
    const context = decisionContextFixture();
    const input = { message: "提高开敞度", response: openRatioIntent(), context, contextFingerprint: "fp-1" };
    await host.commitAssistantLifecycleTurn({ ...input, turnId: "new" });
    const response = intent([]);
    if (response.type !== "intent") throw new Error("expected intent");
    response.intent.forbiddenOperations = ["remove"];
    response.intent.maxOverallScoreDecrease = 2;
    await host.commitAssistantLifecycleTurn({ ...input, turnId: "refine", message: "不要删除，最多降两分", response });
    expect(host.planningIntent()).toMatchObject({
      goals: [{ metricId: "target-open-cell-ratio" }], forbiddenOperations: ["remove"], maxOverallScoreDecrease: 2
    });
    host.getMemory()?.add({ kind: "planning_outcome", scope: "session", value: { feasible: true },
      provenance: { source: "local_engine" }, observedRevisionId: context.workingRevisionId, observedFingerprint: "fp-1" });
    const updated = { context: { ...context, workingRevisionId: "accepted" }, contextFingerprint: "fp-2" };
    await host.revalidate(updated);
    expect(host.getMemory()?.list().find(item => item.kind === "planning_outcome")?.status).toBe("stale");
    expect(host.getCurrent()).toMatchObject({ transition: "system_revalidate", version: 3, baselineRevisionId: "accepted" });
    await host.revalidate(updated);
    expect(host.getCurrent()?.version).toBe(3);
    await host.commitAssistantLifecycleTurn({ ...input, ...updated, turnId: "continue", message: "继续" });
    expect(host.getCurrent()).toMatchObject({ transition: "continue", version: 4 });
    expect(host.planningIntent()?.forbiddenOperations).toEqual(["remove"]);
  });

  it("E discards an in-flight turn after a scope switch without writing events into the next session", async () => {
    const host = new AgentHostRuntime(deterministicDeps());
    host.activate(scope);
    const pending = host.commitAssistantLifecycleTurn({
      turnId: "old", message: "优化", response: openRatioIntent(), context: decisionContextFixture(), contextFingerprint: "fp-1"
    });
    host.activate({ ...scope, designId: "new" });
    await expect(pending).resolves.toMatchObject({ status: "no_session" });
    expect(host.getCurrent()).toBeUndefined();
    expect(host.getEventLog()?.list().map(event => event.eventType)).toEqual(["session_opened"]);
  });

  it("cannot commit a superseded request even within the same session", async () => {
    const host = new AgentHostRuntime(deterministicDeps());
    host.activate(scope);
    let active = true;
    const pending = host.commitAssistantLifecycleTurn({
      turnId: "old", message: "优化", response: openRatioIntent(), context: decisionContextFixture(),
      contextFingerprint: "fp-1", isCurrent: () => active
    });
    active = false;
    await expect(pending).resolves.toMatchObject({ status: "rejected" });
    expect(host.getCurrent()).toBeUndefined();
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
