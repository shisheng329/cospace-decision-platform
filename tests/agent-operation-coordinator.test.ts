import { describe, expect, it } from "vitest";
import type { DecisionProposal } from "@/domain/decision";
import type { DecisionIntent } from "@/domain/decision-assistant";
import type { AgentTurnRouteIdentity } from "@/engines/decision-engine/agent-core/agent-turn-router";
import {
  AgentOperationCoordinator,
  selectAgentPipeline,
  type AgentPipelineKind
} from "@/engines/decision-engine/agent-core/agent-operation-coordinator";
import {
  AgentToolRegistry,
  snapshotFromBundle,
  type AgentProjectContextSource,
  type AgentProjectScope
} from "@/engines/decision-engine/agent-core/agent-tools";
import { WorkingMemoryStore, defaultWorkingMemoryDeps } from "@/engines/decision-engine/agent-core/working-memory-store";
import type { DeterministicDecisionPlanner } from "@/engines/decision-engine/local-provider";
import { decisionContextFixture } from "./fixtures/decision-context";

const scope: AgentProjectScope = {
  sessionId: "session-1",
  actorId: "actor-1",
  projectId: "project-1",
  designId: "design-1"
};

function baseline(overrides: Partial<AgentTurnRouteIdentity> = {}): AgentTurnRouteIdentity {
  return {
    sessionId: "session-1",
    actorId: "actor-1",
    projectId: "project-1",
    designId: "design-1",
    turnId: "turn-1",
    requestId: "request-1",
    workingRevisionId: "revision-1",
    contextFingerprint: "fp-1",
    ...overrides
  };
}

function contextSource(context = decisionContextFixture()): AgentProjectContextSource {
  return {
    getCurrentSnapshot: async (s) => snapshotFromBundle(s, { context, contextFingerprint: context.workingRevisionId === "revision-1" ? "fp-1" : "fp-2" })
  };
}

function stubPlanner(): DeterministicDecisionPlanner {
  return {
    generate: async () => ({
      proposalId: "proposal-1",
      projectId: "project-1",
      summary: "bounded proposal summary",
      operations: []
    }) as unknown as DecisionProposal
  } as unknown as DeterministicDecisionPlanner;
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

function analyzeIntent(): DecisionIntent {
  return { ...optimizeIntent(), mode: "analyze" };
}

describe("selectAgentPipeline", () => {
  it("does not authorize tools from Provider answer/clarification alone", () => {
    expect(selectAgentPipeline({ responseType: "answer" })).toBe("none");
    expect(selectAgentPipeline({ responseType: "clarification" })).toBe("none");
  });

  it("maps a deterministic read action to exactly one read pipeline", () => {
    expect(selectAgentPipeline({ responseType: "answer", readAction: "capability_inquiry" })).toBe("capabilities");
    expect(selectAgentPipeline({ responseType: "answer", readAction: "metric_inquiry" })).toBe("metric_query");
    expect(selectAgentPipeline({ responseType: "answer", readAction: "region_inquiry" })).toBe("region_query");
    expect(selectAgentPipeline({ responseType: "answer", readAction: "reference_resolution" })).toBe("reference_resolution");
  });

  it("selects analysis for a validated analyze intent", () => {
    expect(selectAgentPipeline({ responseType: "intent", intentMode: "analyze" })).toBe("analysis");
  });

  it("selects planning for an executable optimize/add/move/rotate/remove intent", () => {
    for (const mode of ["optimize", "add", "move", "rotate", "remove"] as const) {
      expect(selectAgentPipeline({ responseType: "intent", intentMode: mode, executableRequested: true })).toBe("planning");
    }
  });

  it("does not auto-plan a non-executable goal transition", () => {
    expect(selectAgentPipeline({ responseType: "intent", intentMode: "optimize", executableRequested: false })).toBe("none");
  });
});

describe("AgentOperationCoordinator", () => {
  it("runs the capabilities pipeline with one snapshot", async () => {
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    const result = await coordinator.execute({
      pipeline: "capabilities",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline()
    });
    expect(result.toolSequence).toEqual(["getCurrentProjectContext", "getProjectCapabilities"]);
    expect((result.outcome as { metrics: unknown[] }).metrics.length).toBeGreaterThan(0);
  });

  it("stops before the planner when feasibility is infeasible", async () => {
    const analyzeOnlyContext = decisionContextFixture({
      metricCatalog: [
        ...decisionContextFixture().metricCatalog,
        {
          metricId: "heritage-quality",
          businessName: { zh: "文化品质", en: "Heritage quality" },
          aliases: ["文化品质"],
          metricKind: "indicator",
          valueBasis: "raw",
          objectiveKind: "toward-target",
          unit: "ratio",
          dependencies: [],
          planningSupport: "analyze-only",
          operationSensitivity: {},
          current: { rawValue: 0.5 }
        }
      ]
    });
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(analyzeOnlyContext),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    const intent: DecisionIntent = { ...optimizeIntent(), goals: [{ metricId: "heritage-quality", direction: "increase", priority: "primary" }] };
    const result = await coordinator.execute({
      pipeline: "planning",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      intent,
      sourceRequirement: "提高文化品质"
    });
    expect(result.toolSequence).toEqual(["getCurrentProjectContext", "checkPlanningFeasibility"]);
    expect((result.outcome as { status: string }).status).toBe("infeasible");
  });

  it("runs the full planning pipeline and produces a proposal without mutating context", async () => {
    const context = decisionContextFixture();
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(context),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    const result = await coordinator.execute({
      pipeline: "planning",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      intent: optimizeIntent(),
      sourceRequirement: "优化西侧"
    });
    expect(result.toolSequence).toEqual(["getCurrentProjectContext", "checkPlanningFeasibility", "requestCandidatePlan"]);
    expect((result.outcome as { proposalId: string }).proposalId).toBe("proposal-1");
    expect((result.outcome as { summary: string }).summary).toBe("bounded proposal summary");
  });

  it("returns one AgentOperation per invoked tool matching the invocation sequence", async () => {
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    const result = await coordinator.execute({
      pipeline: "planning",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      intent: optimizeIntent(),
      sourceRequirement: "优化西侧"
    });
    expect(result.operations.map((operation) => operation.toolName)).toEqual([
      "getCurrentProjectContext",
      "checkPlanningFeasibility",
      "requestCandidatePlan"
    ]);
    expect(result.operations.map((operation) => operation.toolName)).toEqual(result.toolSequence);
    expect(result.operations.every((operation) => operation.outcome === "domain_outcome")).toBe(true);
    expect(result.operations.every((operation) => operation.turnId === "turn-1")).toBe(true);
  });

  it("does not leak DecisionContext or sourceRequirement into toolInputDigest", async () => {
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    const result = await coordinator.execute({
      pipeline: "planning",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      intent: optimizeIntent(),
      sourceRequirement: "优化西侧"
    });
    for (const operation of result.operations) {
      expect(operation.toolInputDigest).toBeTruthy();
      expect(operation.toolInputDigest).not.toContain("context");
      expect(operation.toolInputDigest).not.toContain("优化西侧");
    }
  });

  it("records a runtime_failure operation through onOperation and still rethrows", async () => {
    const recorded: unknown[] = [];
    const coordinator = new AgentOperationCoordinator({
      contextSource: {
        getCurrentSnapshot: async (s) => {
          throw new Error("DECISION_FINGERPRINT_NON_FINITE_NUMBER:boom");
        }
      },
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    await expect(coordinator.execute({
      pipeline: "capabilities",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      onOperation: (operation) => recorded.push(operation)
    })).rejects.toMatchObject({ stage: "fingerprint" });
    expect(recorded).toHaveLength(1);
    expect((recorded[0] as { outcome: string; runtimeFailureKey: string }).outcome).toBe("runtime_failure");
    expect((recorded[0] as { runtimeFailureKey: string }).runtimeFailureKey).toContain(":");
  });

  it("throws stale when identity changes after await and writes no memory", async () => {
    const memory = new WorkingMemoryStore(defaultWorkingMemoryDeps("session-1"));
    let current = baseline();
    const coordinator = new AgentOperationCoordinator({
      contextSource: {
        getCurrentSnapshot: async (s) => {
          current = baseline({ workingRevisionId: "revision-2", contextFingerprint: "fp-2" });
          return snapshotFromBundle(s, { context: decisionContextFixture(), contextFingerprint: "fp-1" });
        }
      },
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    await expect(coordinator.execute({
      pipeline: "analysis",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => current,
      memory
    })).rejects.toMatchObject({ stage: "stale" });
    expect(memory.list()).toHaveLength(0);
  });

  it("writes only bounded planning_outcome memory and no snapshot", async () => {
    const memory = new WorkingMemoryStore(defaultWorkingMemoryDeps("session-1"));
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    await coordinator.execute({
      pipeline: "planning",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      intent: optimizeIntent(),
      sourceRequirement: "优化西侧",
      memory
    });
    const items = memory.list();
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe("planning_outcome");
    expect(JSON.stringify(items[0].value)).not.toContain("context");
  });

  it("isolates actor/session memory across collaborators", async () => {
    const memoryA = new WorkingMemoryStore(defaultWorkingMemoryDeps("session-a"));
    const memoryB = new WorkingMemoryStore(defaultWorkingMemoryDeps("session-b"));
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(),
      planner: stubPlanner(),
      registry: new AgentToolRegistry()
    });
    await coordinator.execute({
      pipeline: "planning", scope, signal: new AbortController().signal,
      baseline: baseline(), getCurrentIdentity: () => baseline(),
      intent: optimizeIntent(), sourceRequirement: "优化", memory: memoryA
    });
    expect(memoryA.list()).toHaveLength(1);
    expect(memoryB.list()).toHaveLength(0);
  });

  it("returns candidate_not_found for a missing candidate", async () => {
    const coordinator = new AgentOperationCoordinator({
      contextSource: contextSource(),
      planner: stubPlanner(),
      registry: new AgentToolRegistry(),
      candidateSource: async () => undefined
    });
    const result = await coordinator.execute({
      pipeline: "candidate_state",
      scope,
      signal: new AbortController().signal,
      baseline: baseline(),
      getCurrentIdentity: () => baseline(),
      candidateId: "missing"
    });
    expect((result.outcome as { status: string }).status).toBe("candidate_not_found");
  });
});
