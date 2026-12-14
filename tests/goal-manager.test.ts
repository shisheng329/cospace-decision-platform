import { describe, expect, it } from "vitest";
import type {
  AgentConstraint,
  AgentGoal,
  AgentGoalSetVersion,
  AgentTransitionKind,
  AgentTransitionProposal
} from "@/domain/agent-core";
import type { DecisionContext } from "@/domain/decision";
import type {
  DecisionGoalDirection,
  DecisionIntent,
  DecisionIntentGoal
} from "@/domain/decision-assistant";
import {
  GoalManager,
  parseAgentSemanticKey,
  parseConstraintIdentity,
  semanticKey,
  type AgentSemanticDescriptor,
  type ConstraintIdentity,
  type GoalManagerDeps,
  type GoalManagerResult
} from "@/engines/decision-engine/agent-core/goal-manager";
import { decisionContextFixture, decisionMetricCatalogFixture } from "./fixtures/decision-context";

function makeDeps(): GoalManagerDeps & { setNow: (value: string) => void } {
  let nowValue = "2026-07-01T00:00:00.000Z";
  let goalSetSeq = 0;
  let versionSeq = 0;
  return {
    sessionId: "session-1",
    now: () => nowValue,
    createGoalSetId: () => `goalset-${++goalSetSeq}`,
    createGoalSetVersionId: () => `version-${++versionSeq}`,
    setNow: (value: string) => {
      nowValue = value;
    }
  };
}

function setup() {
  const deps = makeDeps();
  return { manager: new GoalManager(deps), deps };
}

function goal(
  metricId: string,
  direction: DecisionGoalDirection,
  priority: "primary" | "secondary" = "primary",
  regionId?: string
): DecisionIntentGoal {
  return { metricId, direction, priority, ...(regionId ? { regionId } : {}) };
}

function intent(goals: DecisionIntentGoal[], overrides: Partial<DecisionIntent> = {}): DecisionIntent {
  return {
    mode: "optimize",
    goals,
    regionIds: [],
    referencedDisplayCodes: [],
    protectedDisplayCodes: [],
    forbiddenOperations: [],
    preferredOperations: [],
    spaceUnitReferences: [],
    ...overrides
  };
}

function proposal(transition: AgentTransitionKind, overrides: Partial<AgentTransitionProposal> = {}): AgentTransitionProposal {
  return {
    transition,
    sourceTurnId: "turn-1",
    baselineRevisionId: "revision-1",
    baselineFingerprint: "fp-1",
    ...overrides
  };
}

function committed(result: GoalManagerResult): AgentGoalSetVersion {
  expect(result.status).toBe("committed");
  return (result as { version: AgentGoalSetVersion }).version;
}

function context(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return decisionContextFixture(overrides);
}

function activeGoals(version: AgentGoalSetVersion): AgentGoal[] {
  return version.goals.filter((goal) => goal.status === "active");
}

describe("GoalManager semanticKey", () => {
  it("derives the semantic key from metricId/direction/scope/regionId only", () => {
    const descriptor: AgentSemanticDescriptor = {
      metricId: "green-ratio",
      direction: "preserve",
      scope: "global",
      regionId: null
    };
    const key = semanticKey(descriptor);
    expect(key).not.toContain("primary");
    expect(key).not.toContain("secondary");
    expect(key).not.toContain("agentGoalId");
    expect(key).toContain("green-ratio");
  });

  it("keeps semanticKey unchanged when only priority differs", () => {
    const primary = semanticKey({ metricId: "m", direction: "increase", scope: "global", regionId: null });
    const secondary = semanticKey({ metricId: "m", direction: "increase", scope: "global", regionId: null });
    expect(secondary).toBe(primary);
  });

  it("changes semanticKey when region changes", () => {
    const west = semanticKey({ metricId: "m", direction: "increase", scope: "region", regionId: "west" });
    const south = semanticKey({ metricId: "m", direction: "increase", scope: "region", regionId: "south" });
    expect(south).not.toBe(west);
  });
});

describe("GoalManager new and identity", () => {
  it("creates a fresh GoalSet v1 with a stable non-content-addressed agentGoalId", async () => {
    const { manager } = setup();
    const version = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "初始目标",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    expect(version.version).toBe(1);
    expect(version.goalSetId).toBe("goalset-1");
    expect(version.versionId).toBe("version-1");
    expect(version.previousVersionId).toBeUndefined();
    const active = activeGoals(version);
    expect(active).toHaveLength(1);
    expect(active[0].agentGoalId).toBe("session-1:goal:1");
    expect(active[0].agentGoalId).not.toBe(active[0].groundedGoal?.goalId);
    expect(active[0].groundedGoal?.metricId).toBe("target-open-cell-ratio");
    expect(active[0].coverage?.support).toBe("drives-planning");
  });

  it("rejects a new GoalSet without a goal-bearing intent", async () => {
    const { manager } = setup();
    const result = await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "no goals",
      validatedIntent: intent([])
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("missing_intent");
    expect(manager.getCurrent()).toBeUndefined();
  });
});

describe("GoalManager Scenario A", () => {
  it("can return to a previous score limit and never reads a prohibition as permission", async () => {
    const { manager } = setup();
    for (const [i, limit] of [2, 1, 2].entries()) {
      const version = committed(await manager.applyTransition({
        proposal: proposal(i ? "refine" : "new", { sourceTurnId: `change-${i}` }),
        expectedCurrentVersionId: manager.getCurrent()?.versionId,
        context: context(), contextFingerprint: "fp-1",
        sourceRequirement: `不允许删除，综合分最多降${limit}分`,
        validatedIntent: intent(i ? [] : [goal("target-open-cell-ratio", "increase", "primary", "west")],
          { forbiddenOperations: ["remove"], maxOverallScoreDecrease: limit })
      }));
      expect(version.constraints.filter(item => item.kind === "score_bound" && item.status === "active")).toHaveLength(1);
      expect(manager.planningIntent()).toMatchObject({ forbiddenOperations: ["remove"], maxOverallScoreDecrease: limit });
    }
  });

  it("preserves agent identity across new/refine/continue without losing prior goals", async () => {
    const { manager } = setup();

    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "西侧有点挤，帮我优化。",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const westId = v1.goals[0].agentGoalId;

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "但是绿化不要下降。",
      validatedIntent: intent([goal("green-ratio", "preserve", "primary")])
    }));
    expect(v2.version).toBe(2);
    expect(v2.goalSetId).toBe(v1.goalSetId);
    expect(activeGoals(v2)).toHaveLength(2);
    expect(v2.goals.find((goal) => goal.agentGoalId === westId)?.status).toBe("active");
    expect(v2.goals.find((goal) => goal.agentGoalId === westId)?.groundedGoal?.metricId).toBe("target-open-cell-ratio");

    // v3: refine "A3不能动。" -> protect:A3 active.
    const v3 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-3" }),
      expectedCurrentVersionId: v2.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "A3不能动。",
      validatedIntent: intent([], { protectedDisplayCodes: ["A3"] })
    }));
    expect(v3.version).toBe(3);
    expect(v3.goals.map((goal) => goal.agentGoalId).sort()).toEqual(v2.goals.map((goal) => goal.agentGoalId).sort());
    expect(v3.constraints.find((constraint) => constraint.kind === "protected_object")?.status).toBe("active");

    // v4: refine "那A3可以动。" -> protect:A3 cancelled.
    const v4 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-4" }),
      expectedCurrentVersionId: v3.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "那A3可以动。",
      validatedIntent: intent([])
    }));
    expect(v4.version).toBe(4);
    expect(v4.constraints.find((constraint) => constraint.kind === "protected_object")?.status).toBe("cancelled");

    // Ordinary analysis question: GoalManager is not invoked, so no version.
    expect(manager.getCurrent()?.version).toBe(4);

    // v5: continue.
    const v5 = committed(await manager.applyTransition({
      proposal: proposal("continue", { sourceTurnId: "turn-5" }),
      expectedCurrentVersionId: v4.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "继续刚才的调整"
    }));
    expect(v5.version).toBe(5);
    expect(v5.goals.map((goal) => goal.agentGoalId).sort()).toEqual(v4.goals.map((goal) => goal.agentGoalId).sort());
  });
});

describe("GoalManager Scenario F", () => {
  it("supersedes the west goal and creates a south goal with supersedes linkage", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "西侧有点挤，帮我优化。",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const westId = v1.goals[0].agentGoalId;

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "不是西侧，我说的是南侧。",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "south")])
    }));
    const west = v2.goals.find((goal) => goal.agentGoalId === westId)!;
    const south = v2.goals.find((goal) => goal.semanticKey !== west.semanticKey)!;
    expect(west.status).toBe("superseded");
    expect(south.agentGoalId).not.toBe(westId);
    expect(south.supersedes?.previousAgentGoalId).toBe(westId);
    expect(south.status).toBe("active");
    expect(activeGoals(v2)).toHaveLength(1);
  });
});

describe("GoalManager Scenario G and suspended resume", () => {
  const opennessCatalog = decisionMetricCatalogFixture.map((entry) =>
    entry.metricId === "target-open-cell-ratio" ? { ...entry, aliases: [...entry.aliases, "开放度"] } : entry
  );

  it("suspends green and prioritizes openness without changing agentGoalId", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "建立绿化与开放度目标",
      validatedIntent: intent([
        goal("green-ratio", "preserve", "primary"),
        goal("target-open-cell-ratio", "increase", "primary")
      ])
    }));
    const greenId = v1.goals.find((goal) => goal.groundedGoal?.metricId === "green-ratio")!.agentGoalId;
    const openId = v1.goals.find((goal) => goal.groundedGoal?.metricId === "target-open-cell-ratio")!.agentGoalId;

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化先不用管了，开放度优先。",
      validatedIntent: intent([])
    }));
    const green = v2.goals.find((goal) => goal.agentGoalId === greenId)!;
    const open = v2.goals.find((goal) => goal.agentGoalId === openId)!;
    expect(green.agentGoalId).toBe(greenId);
    expect(open.agentGoalId).toBe(openId);
    expect(green.status).toBe("suspended");
    expect(green.priority).toBe("secondary");
    expect(open.status).toBe("active");
    expect(open.priority).toBe("primary");
  });

  it("resumes a suspended goal with the same agentGoalId on explicit reassertion", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "建立绿化与开放度目标",
      validatedIntent: intent([
        goal("green-ratio", "preserve", "primary"),
        goal("target-open-cell-ratio", "increase", "primary")
      ])
    }));
    const greenId = v1.goals.find((goal) => goal.groundedGoal?.metricId === "green-ratio")!.agentGoalId;

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化先不用管了。",
      validatedIntent: intent([])
    }));
    expect(v2.goals.find((goal) => goal.agentGoalId === greenId)?.status).toBe("suspended");

    const v3 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-3" }),
      expectedCurrentVersionId: v2.versionId,
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "重新考虑绿化。",
      validatedIntent: intent([goal("green-ratio", "preserve", "primary")])
    }));
    const green = v3.goals.find((goal) => goal.agentGoalId === greenId)!;
    expect(green.agentGoalId).toBe(greenId);
    expect(green.status).toBe("active");
    expect(green.priority).toBe("primary");
  });
});

describe("GoalManager constraints (A3 protect/allow)", () => {
  it("cancels a protected_object constraint when the protection is removed", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化西侧",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")], { protectedDisplayCodes: ["A3"] })
    }));
    expect(v1.constraints.find((constraint) => constraint.kind === "protected_object")?.status).toBe("active");

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "那A3可以动。",
      validatedIntent: intent([], { protectedDisplayCodes: [] })
    }));
    const protection = v2.constraints.find((constraint) => constraint.kind === "protected_object");
    expect(protection?.status).toBe("cancelled");
    expect(v2.constraints.every((constraint) => constraint.kind !== "protected_object" || constraint.status !== "active")).toBe(true);
  });
});

describe("GoalManager CAS", () => {
  it("commits when expected version, revision, and fingerprint all match", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const result = await manager.applyTransition({
      proposal: proposal("refine"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化不要下降",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    });
    expect(result.status).toBe("committed");
  });

  it("rejects a wrong expectedCurrentVersionId without mutating state", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const result = await manager.applyTransition({
      proposal: proposal("refine"),
      expectedCurrentVersionId: "version-wrong",
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化不要下降",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("cas_mismatch");
    expect(manager.getCurrent()?.versionId).toBe(v1.versionId);
    expect(manager.getCurrent()?.version).toBe(1);
  });

  it("rejects a stale revision", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const result = await manager.applyTransition({
      proposal: proposal("refine", { baselineRevisionId: "revision-stale" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化不要下降",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    });
    expect((result as { code: string }).code).toBe("baseline_mismatch");
  });

  it("rejects a stale fingerprint", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const result = await manager.applyTransition({
      proposal: proposal("refine", { baselineFingerprint: "fp-stale" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化不要下降",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    });
    expect((result as { code: string }).code).toBe("baseline_mismatch");
  });

  it("requires system_revalidate before continue against a stale stored baseline", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const result = await manager.applyTransition({
      proposal: proposal("continue", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "继续"
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("revalidate_required");
  });

  it("commits system_revalidate and then allows continue against the new baseline", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("system_revalidate", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "重新校验"
    }));
    expect(v2.version).toBe(2);
    expect(v2.baselineRevisionId).toBe("revision-2");
    expect(v2.baselineFingerprint).toBe("fp-2");

    const v3 = committed(await manager.applyTransition({
      proposal: proposal("continue", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v2.versionId,
      context: context({ workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "继续"
    }));
    expect(v3.version).toBe(3);
  });
});

describe("GoalManager cancel", () => {
  it("commits a cancelled version for a bare cancel with one active goal", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("cancel"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消"
    }));
    expect(v2.goals[0].status).toBe("cancelled");
    expect(v2.groundedGoalSet).toBeUndefined();
  });

  it("requires clarification for an ambiguous cancel with multiple active goals", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "初始目标",
      validatedIntent: intent([
        goal("green-ratio", "preserve"),
        goal("target-open-cell-ratio", "increase")
      ])
    }));
    const result = await manager.applyTransition({
      proposal: proposal("cancel"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消这个目标"
    });
    expect(result.status).toBe("clarification_required");
    expect((result as { code: string }).code).toBe("ambiguous_cancel");
    expect(manager.getCurrent()?.versionId).toBe(v1.versionId);
  });

  it("cancels only the green goal for a metric-specific cancel", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "初始目标",
      validatedIntent: intent([
        goal("green-ratio", "preserve"),
        goal("target-open-cell-ratio", "increase")
      ])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("cancel"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消绿化目标"
    }));
    const green = v2.goals.find((goal) => goal.groundedGoal?.metricId === "green-ratio")!;
    const open = v2.goals.find((goal) => goal.groundedGoal?.metricId === "target-open-cell-ratio")!;
    expect(green.status).toBe("cancelled");
    expect(open.status).toBe("active");
  });

  it("cancels all goals for a whole-goalset cancel", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "初始目标",
      validatedIntent: intent([
        goal("green-ratio", "preserve"),
        goal("target-open-cell-ratio", "increase")
      ])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("cancel"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消全部目标"
    }));
    expect(v2.goals.every((goal) => goal.status === "cancelled")).toBe(true);
  });

  it("rejects cancel when no active GoalSet exists", async () => {
    const { manager } = setup();
    const result = await manager.applyTransition({
      proposal: proposal("cancel"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消"
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("no_active_goal_set");
  });
});

describe("GoalManager grounding and feasibility", () => {
  it("rejects and does not commit when grounding fails", async () => {
    const { manager } = setup();
    const result = await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "未知指标",
      validatedIntent: intent([goal("nonexistent-metric", "increase")])
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("grounding_failed");
    expect(manager.getCurrent()).toBeUndefined();
  });

  it("keeps a drives-planning goal active and does not falsely mark satisfied without a target", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化西侧",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const active = activeGoals(v1);
    expect(active[0].status).toBe("active");
    expect(active[0].groundedGoal?.target).toBeUndefined();
  });

  it("marks an evaluation-only goal infeasible", async () => {
    const analysisOnly = {
      metricId: "heritage-quality",
      businessName: { zh: "文化品质", en: "Heritage quality" },
      aliases: ["文化品质"],
      metricKind: "indicator" as const,
      valueBasis: "raw" as const,
      objectiveKind: "toward-target" as const,
      unit: "ratio",
      dependencies: [],
      planningSupport: "analyze-only" as const,
      operationSensitivity: {},
      current: { score: 50, rawValue: 0.5 }
    };
    const catalog = [...decisionMetricCatalogFixture, analysisOnly];
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context({ metricCatalog: catalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "提高文化品质",
      validatedIntent: intent([goal("heritage-quality", "increase")])
    }));
    expect(v1.goals[0].status).toBe("infeasible");
  });

  it("preserves suspended and cancelled statuses after system_revalidate", async () => {
    const opennessCatalog = decisionMetricCatalogFixture.map((entry) =>
      entry.metricId === "target-open-cell-ratio" ? { ...entry, aliases: [...entry.aliases, "开放度"] } : entry
    );
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "建立绿化目标",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("cancel"),
      expectedCurrentVersionId: v1.versionId,
      context: context({ metricCatalog: opennessCatalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消"
    }));
    expect(v2.goals[0].status).toBe("cancelled");
    const v3 = committed(await manager.applyTransition({
      proposal: proposal("system_revalidate", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v2.versionId,
      context: context({ metricCatalog: opennessCatalog, workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "重新校验"
    }));
    expect(v3.goals[0].status).toBe("cancelled");
  });
});

describe("GoalManager version", () => {
  it("allocates a unique immutable versionId and previousVersionId per commit", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化不要下降",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    }));
    expect(v2.versionId).not.toBe(v1.versionId);
    expect(v2.previousVersionId).toBe(v1.versionId);
    expect(v2.goalSetId).toBe(v1.goalSetId);
  });

  it("uses a fresh goalSetId for an explicit new GoalSet after an existing one", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const v2 = committed(await manager.applyTransition({
      proposal: proposal("new", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "新目标",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    }));
    expect(v2.goalSetId).not.toBe(v1.goalSetId);
    expect(v2.version).toBe(1);
  });
});

describe("GoalManager atomicity and copy protection", () => {
  it("does not mutate state on rejected or clarification outcomes", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    await manager.applyTransition({
      proposal: proposal("refine", { baselineFingerprint: "fp-wrong" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "绿化",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    });
    expect(manager.getCurrent()?.versionId).toBe(v1.versionId);
    expect(manager.getCurrent()?.version).toBe(1);
  });

  it("returns safe copies that cannot mutate internal state", async () => {
    const { manager } = setup();
    committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    const current = manager.getCurrent()!;
    current.goals[0].priority = "secondary";
    current.goals[0].status = "cancelled";
    expect(manager.getCurrent()?.goals[0].priority).toBe("primary");
    expect(manager.getCurrent()?.goals[0].status).toBe("active");
  });
});

describe("GoalManager constraint omission and targeted release", () => {
  function constraintsIntent(): DecisionIntent {
    return intent(
      [goal("target-open-cell-ratio", "increase", "primary", "west")],
      { protectedDisplayCodes: ["A3", "A4"], forbiddenOperations: ["remove"], maxOverallScoreDecrease: 3 }
    );
  }

  function activeConstraintKinds(version: AgentGoalSetVersion) {
    return version.constraints.filter((constraint) => constraint.status === "active");
  }

  it("preserves all existing constraints when a refine omits them", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "初始目标与约束",
      validatedIntent: constraintsIntent()
    }));
    expect(activeConstraintKinds(v1)).toHaveLength(4);

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "但是绿化不要下降。",
      validatedIntent: intent([goal("green-ratio", "preserve")])
    }));
    expect(activeConstraintKinds(v2)).toHaveLength(4);
    expect(v2.constraints.find((constraint) => constraint.kind === "protected_object" && constraint.constraintId.includes("A3"))?.status).toBe("active");
    expect(v2.constraints.find((constraint) => constraint.kind === "protected_object" && constraint.constraintId.includes("A4"))?.status).toBe("active");
    expect(v2.constraints.find((constraint) => constraint.kind === "forbidden_operation")?.status).toBe("active");
    expect(v2.constraints.find((constraint) => constraint.kind === "score_bound")?.status).toBe("active");
  });

  it("releases only A3 while A4, forbid, and score bound remain active", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "初始目标与约束",
      validatedIntent: constraintsIntent()
    }));

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "那A3可以动。",
      validatedIntent: intent([])
    }));
    expect(v2.constraints.find((constraint) => constraint.kind === "protected_object" && constraint.constraintId.includes("A3"))?.status).toBe("cancelled");
    expect(v2.constraints.find((constraint) => constraint.kind === "protected_object" && constraint.constraintId.includes("A4"))?.status).toBe("active");
    expect(v2.constraints.find((constraint) => constraint.kind === "forbidden_operation")?.status).toBe("active");
    expect(v2.constraints.find((constraint) => constraint.kind === "score_bound")?.status).toBe("active");
  });
});

describe("GoalManager semantic replacement ambiguity", () => {
  const multiRegionContext = context({
    targetRegions: [
      { id: "west", name: { zh: "西侧", en: "west" }, aliases: ["西侧", "西"], source: "template", cells: [] },
      { id: "east", name: { zh: "东侧", en: "east" }, aliases: ["东侧", "东"], source: "template", cells: [] },
      { id: "south", name: { zh: "南侧", en: "south" }, aliases: ["南侧", "南"], source: "template", cells: [] }
    ]
  });

  function seedWestEast(manager: GoalManager) {
    return manager.applyTransition({
      proposal: proposal("new"),
      context: multiRegionContext,
      contextFingerprint: "fp-1",
      sourceRequirement: "建立东西两侧开敞度目标",
      validatedIntent: intent([
        goal("target-open-cell-ratio", "increase", "primary", "west"),
        goal("target-open-cell-ratio", "increase", "primary", "east")
      ])
    });
  }

  it("requires clarification when the correction does not identify the old target", async () => {
    const { manager } = setup();
    const v1 = committed(await seedWestEast(manager));
    const result = await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: multiRegionContext,
      contextFingerprint: "fp-1",
      sourceRequirement: "改成南侧。",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "south")])
    });
    expect(result.status).toBe("clarification_required");
    expect((result as { code: string }).code).toBe("ambiguous_refinement");
    expect(manager.getCurrent()?.versionId).toBe(v1.versionId);
  });

  it("supersedes only the explicitly named west target while keeping east unchanged", async () => {
    const { manager } = setup();
    const v1 = committed(await seedWestEast(manager));
    const west = v1.goals.find((goal) => goal.coverage?.regionId === "west")!;
    const east = v1.goals.find((goal) => goal.coverage?.regionId === "east")!;

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: multiRegionContext,
      contextFingerprint: "fp-1",
      sourceRequirement: "不是西侧，我说的是南侧。",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "south")])
    }));

    const westAfter = v2.goals.find((goal) => goal.agentGoalId === west.agentGoalId)!;
    const eastAfter = v2.goals.find((goal) => goal.agentGoalId === east.agentGoalId)!;
    const south = v2.goals.find((goal) => goal.coverage?.regionId === "south")!;

    expect(westAfter.status).toBe("superseded");
    expect(eastAfter.status).toBe("active");
    expect(south.agentGoalId).not.toBe(west.agentGoalId);
    expect(south.supersedes?.previousAgentGoalId).toBe(west.agentGoalId);
  });
});

describe("GoalManager composite goal grounding boundary", () => {
  it("keeps the Agent semantic metric as the composite metric across revalidate and continue", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "提高空间效率",
      validatedIntent: intent([goal("spatial-efficiency", "increase", "primary")])
    }));
    expect(v1.goals[0].coverage?.metricId).toBe("spatial-efficiency");
    expect(v1.goals[0].groundedGoal?.metricId).toBe("space-efficiency");
    expect(parseAgentSemanticKey(v1.goals[0].semanticKey)?.metricId).toBe("spatial-efficiency");

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("system_revalidate", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "重新校验"
    }));
    expect(v2.goals[0].coverage?.metricId).toBe("spatial-efficiency");
    expect(v2.goals[0].groundedGoal?.metricId).toBe("space-efficiency");
    expect(parseAgentSemanticKey(v2.goals[0].semanticKey)?.metricId).toBe("spatial-efficiency");

    const v3 = committed(await manager.applyTransition({
      proposal: proposal("continue", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v2.versionId,
      context: context({ workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "继续"
    }));
    expect(v3.goals[0].coverage?.metricId).toBe("spatial-efficiency");
    expect(v3.goals[0].groundedGoal?.metricId).toBe("space-efficiency");
    expect(parseAgentSemanticKey(v3.goals[0].semanticKey)?.metricId).toBe("spatial-efficiency");
  });
});

describe("GoalManager createdInVersion provenance", () => {
  it("records the exact committed versionId on every newly allocated AgentGoal", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化西侧",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    expect(v1.goals[0].provenance.createdInVersion).toBe(v1.versionId);

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "不是西侧，我说的是南侧。",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "south")])
    }));
    const west = v2.goals.find((goal) => goal.coverage?.regionId === "west")!;
    const south = v2.goals.find((goal) => goal.coverage?.regionId === "south")!;
    expect(west.provenance.createdInVersion).toBe(v1.versionId);
    expect(south.provenance.createdInVersion).toBe(v2.versionId);
  });
});

describe("GoalManager identity eligibility", () => {
  it("preserves the same agentGoalId when refining an infeasible goal with the same semantic key", async () => {
    const analysisOnly = {
      metricId: "heritage-quality",
      businessName: { zh: "文化品质", en: "Heritage quality" },
      aliases: ["文化品质"],
      metricKind: "indicator" as const,
      valueBasis: "raw" as const,
      objectiveKind: "toward-target" as const,
      unit: "ratio",
      dependencies: [],
      planningSupport: "analyze-only" as const,
      operationSensitivity: {},
      current: { score: 50, rawValue: 0.5 }
    };
    const catalog = [...decisionMetricCatalogFixture, analysisOnly];
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context({ metricCatalog: catalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "提高文化品质",
      validatedIntent: intent([goal("heritage-quality", "increase")])
    }));
    const id = v1.goals[0].agentGoalId;
    expect(v1.goals[0].status).toBe("infeasible");

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("refine", { sourceTurnId: "turn-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ metricCatalog: catalog }),
      contextFingerprint: "fp-1",
      sourceRequirement: "继续提高文化品质",
      validatedIntent: intent([goal("heritage-quality", "increase")])
    }));
    expect(v2.goals[0].agentGoalId).toBe(id);
  });
});

describe("parseAgentSemanticKey", () => {
  it("decodes a valid global key with exact four fields", () => {
    const key = semanticKey({ metricId: "m", direction: "increase", scope: "global", regionId: null });
    expect(parseAgentSemanticKey(key)).toEqual({ metricId: "m", direction: "increase", scope: "global", regionId: null });
  });

  it("decodes a valid region key", () => {
    const key = semanticKey({ metricId: "m", direction: "preserve", scope: "region", regionId: "west" });
    expect(parseAgentSemanticKey(key)).toEqual({ metricId: "m", direction: "preserve", scope: "region", regionId: "west" });
  });

  it("rejects malformed JSON, missing, extra, or wrong-typed fields", () => {
    expect(parseAgentSemanticKey("{broken")).toBeUndefined();
    expect(parseAgentSemanticKey("{}")).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "m", direction: "increase", scope: "global", regionId: null, extra: "x" }))).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "m", direction: "increase", scope: "global" }))).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: 1, direction: "increase", scope: "global", regionId: null }))).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "m", direction: "sideways", scope: "global", regionId: null }))).toBeUndefined();
  });

  it("rejects inconsistent scope/regionId combinations and blank strings", () => {
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "m", direction: "increase", scope: "global", regionId: "west" }))).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "m", direction: "increase", scope: "region", regionId: null }))).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "   ", direction: "increase", scope: "global", regionId: null }))).toBeUndefined();
    expect(parseAgentSemanticKey(JSON.stringify({ metricId: "m", direction: "increase", scope: "region", regionId: "   " }))).toBeUndefined();
  });
});

describe("GoalManager direction authority from semanticKey", () => {
  const analyzeOnlyContext = context({
    metricCatalog: [
      ...context().metricCatalog,
      {
        metricId: "test-analysis-only",
        businessName: { zh: "仅分析指标", en: "Analysis-only metric" },
        aliases: ["仅分析指标"],
        metricKind: "indicator" as const,
        valueBasis: "score" as const,
        objectiveKind: "maximize" as const,
        unit: "score",
        dependencies: [],
        planningSupport: "analyze-only" as const,
        operationSensitivity: {},
        current: { score: 50 }
      }
    ]
  });

  it("keeps semantic direction increase while grounded projection is assess", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: analyzeOnlyContext,
      contextFingerprint: "fp-1",
      sourceRequirement: "提高仅分析指标",
      validatedIntent: intent([goal("test-analysis-only", "increase", "primary")])
    }));
    expect(parseAgentSemanticKey(v1.goals[0].semanticKey)?.direction).toBe("increase");
    expect(v1.goals[0].groundedGoal?.direction).toBe("assess");

    const v2 = committed(await manager.applyTransition({
      proposal: proposal("system_revalidate", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v1.versionId,
      context: context({ metricCatalog: analyzeOnlyContext.metricCatalog, workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "重新校验"
    }));
    expect(parseAgentSemanticKey(v2.goals[0].semanticKey)?.direction).toBe("increase");
    expect(v2.goals[0].groundedGoal?.direction).toBe("assess");

    const v3 = committed(await manager.applyTransition({
      proposal: proposal("continue", { baselineRevisionId: "revision-2", baselineFingerprint: "fp-2" }),
      expectedCurrentVersionId: v2.versionId,
      context: context({ metricCatalog: analyzeOnlyContext.metricCatalog, workingRevisionId: "revision-2" }),
      contextFingerprint: "fp-2",
      sourceRequirement: "继续"
    }));
    expect(parseAgentSemanticKey(v3.goals[0].semanticKey)?.direction).toBe("increase");
    expect(v3.goals[0].groundedGoal?.direction).toBe("assess");
  });
});

describe("parseConstraintIdentity", () => {
  const sessionId = "session-1";
  const prefix = `${sessionId}:constraint:`;

  function constraint(kind: AgentConstraint["kind"], constraintId: string): AgentConstraint {
    return { constraintId, kind, sourceMeaning: "test", status: "active", provenance: { createdInTurnId: "turn" } };
  }

  it("parses all three supported kinds strictly", () => {
    expect(parseConstraintIdentity(sessionId, constraint("protected_object", prefix + JSON.stringify({ kind: "protected_object", displayCode: "A3" }))))
      .toEqual({ kind: "protected_object", displayCode: "A3" });
    expect(parseConstraintIdentity(sessionId, constraint("forbidden_operation", prefix + JSON.stringify({ kind: "forbidden_operation", operation: "remove" }))))
      .toEqual({ kind: "forbidden_operation", operation: "remove" });
    expect(parseConstraintIdentity(sessionId, constraint("score_bound", prefix + JSON.stringify({ kind: "score_bound", maxOverallScoreDecrease: 3 }))))
      .toEqual({ kind: "score_bound", maxOverallScoreDecrease: 3 });
  });

  it("rejects kind mismatch, extra keys, invalid operations, and out-of-range scores", () => {
    expect(parseConstraintIdentity(sessionId, constraint("protected_object", prefix + JSON.stringify({ kind: "forbidden_operation", operation: "remove" })))).toBeUndefined();
    expect(parseConstraintIdentity(sessionId, constraint("protected_object", prefix + JSON.stringify({ kind: "protected_object", displayCode: "A3", extra: true })))).toBeUndefined();
    expect(parseConstraintIdentity(sessionId, constraint("forbidden_operation", prefix + JSON.stringify({ kind: "forbidden_operation", operation: "fly" })))).toBeUndefined();
    expect(parseConstraintIdentity(sessionId, constraint("score_bound", prefix + JSON.stringify({ kind: "score_bound", maxOverallScoreDecrease: NaN })))).toBeUndefined();
    expect(parseConstraintIdentity(sessionId, constraint("score_bound", prefix + JSON.stringify({ kind: "score_bound", maxOverallScoreDecrease: -1 })))).toBeUndefined();
    expect(parseConstraintIdentity(sessionId, constraint("score_bound", prefix + JSON.stringify({ kind: "score_bound", maxOverallScoreDecrease: 101 })))).toBeUndefined();
    expect(parseConstraintIdentity(sessionId, constraint("protected_object", "session-1:constraint:broken"))).toBeUndefined();
  });
});

describe("GoalManager fail-closed failure injection", () => {
  function corruptCurrent(manager: GoalManager): AgentGoalSetVersion {
    return (manager as unknown as { current: AgentGoalSetVersion }).current;
  }

  it("rejects continue when a non-terminal AgentGoal semanticKey is malformed", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化西侧",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")])
    }));
    corruptCurrent(manager).goals[0].semanticKey = "{broken";
    const result = await manager.applyTransition({
      proposal: proposal("continue"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "继续"
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("invalid_transition");
    expect(corruptCurrent(manager).versionId).toBe(v1.versionId);
  });

  it("rejects continue when an active supported constraint identity is malformed", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化西侧并保护A3",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")], { protectedDisplayCodes: ["A3"] })
    }));
    const internal = corruptCurrent(manager);
    const protection = internal.constraints.find((constraint) => constraint.kind === "protected_object")!;
    protection.constraintId = "session-1:constraint:broken";
    const result = await manager.applyTransition({
      proposal: proposal("continue"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "继续"
    });
    expect(result.status).toBe("rejected");
    expect((result as { code: string }).code).toBe("invalid_transition");
    expect(corruptCurrent(manager).versionId).toBe(v1.versionId);
  });

  it("whole GoalSet cancel recovers even with a malformed semanticKey", async () => {
    const { manager } = setup();
    const v1 = committed(await manager.applyTransition({
      proposal: proposal("new"),
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "优化西侧并保护A3",
      validatedIntent: intent([goal("target-open-cell-ratio", "increase", "primary", "west")], { protectedDisplayCodes: ["A3"] })
    }));
    corruptCurrent(manager).goals[0].semanticKey = "{broken";
    const result = await manager.applyTransition({
      proposal: proposal("cancel"),
      expectedCurrentVersionId: v1.versionId,
      context: context(),
      contextFingerprint: "fp-1",
      sourceRequirement: "取消全部目标"
    });
    expect(result.status).toBe("committed");
    const v2 = (result as { version: AgentGoalSetVersion }).version;
    expect(v2.goals.every((goal) => goal.status === "cancelled")).toBe(true);
    expect(v2.constraints.every((constraint) => constraint.status !== "active")).toBe(true);
  });
});
