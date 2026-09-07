import { describe, expect, it } from "vitest";
import type { AgentGoal, AgentGoalSetVersion } from "@/domain/agent-core";
import {
  projectCandidateProvenance,
  projectCurrentGoalSummary,
  projectVisibleTransitions
} from "@/engines/decision-engine/agent-core/agent-ui-projection";
import { semanticKey, type AgentSemanticDescriptor } from "@/engines/decision-engine/agent-core/goal-manager";
import { AgentEventLog } from "@/engines/decision-engine/agent-core/agent-event-log";
import type { AgentActionScope } from "@/engines/decision-engine/agent-core/agent-action-policy";

const scope: AgentActionScope = {
  sessionId: "session-1",
  actorId: "actor-1",
  projectId: "project-1",
  designId: "design-1"
};

function goal(descriptor: AgentSemanticDescriptor, priority: AgentGoal["priority"], status: AgentGoal["status"] = "active", id = descriptor.metricId): AgentGoal {
  return {
    agentGoalId: id,
    semanticKey: semanticKey(descriptor),
    sourceMeaning: "raw text",
    priority,
    status,
    dependsOnAgentGoalIds: [],
    provenance: { createdInTurnId: "turn-1", createdInVersion: "v-1" }
  };
}

function version(goals: AgentGoal[], transition: AgentGoalSetVersion["transition"] = "new"): AgentGoalSetVersion {
  return {
    versionId: "v-1",
    goalSetId: "gs-1",
    version: 1,
    transition,
    goals,
    constraints: [],
    sourceTurnId: "turn-1",
    baselineRevisionId: "revision-1",
    baselineFingerprint: "fp-1",
    createdAt: "2026-01-01T00:00:00.000Z"
  };
}

const labels = {
  metricLabel: (metricId: string) => {
    const map: Record<string, string> = {
      "green-ratio": "绿化率",
      "target-open-cell-ratio": "开敞度"
    };
    return map[metricId];
  },
  regionLabel: (regionId: string) => {
    const map: Record<string, string> = { west: "西侧", south: "南侧" };
    return map[regionId];
  }
};

describe("projectCurrentGoalSummary", () => {
  it("returns undefined without a committed version", () => {
    expect(projectCurrentGoalSummary(undefined, labels)).toBeUndefined();
  });

  it("returns undefined when only terminal goals remain", () => {
    const v = version([
      goal({ metricId: "green-ratio", direction: "increase", scope: "global", regionId: null }, "primary", "cancelled")
    ]);
    expect(projectCurrentGoalSummary(v, labels)).toBeUndefined();
  });

  it("orders primary before secondary and resolves generic labels", () => {
    const v = version([
      goal({ metricId: "target-open-cell-ratio", direction: "increase", scope: "global", regionId: null }, "secondary"),
      goal({ metricId: "green-ratio", direction: "increase", scope: "global", regionId: null }, "primary")
    ]);
    expect(projectCurrentGoalSummary(v, labels)).toEqual({
      versionId: "v-1",
      labels: ["绿化率", "开敞度"],
      overflowCount: 0
    });
  });

  it("combines region and metric labels for region-scoped goals", () => {
    const v = version([
      goal({ metricId: "green-ratio", direction: "increase", scope: "region", regionId: "west" }, "primary")
    ]);
    expect(projectCurrentGoalSummary(v, labels)?.labels).toEqual(["西侧绿化率"]);
  });

  it("bounds to first maxLabels with overflow count", () => {
    const goals = [
      goal({ metricId: "green-ratio", direction: "increase", scope: "global", regionId: null }, "primary", "active", "g1"),
      goal({ metricId: "target-open-cell-ratio", direction: "increase", scope: "global", regionId: null }, "primary", "active", "g2"),
      goal({ metricId: "green-ratio", direction: "increase", scope: "region", regionId: "west" }, "primary", "active", "g3"),
      goal({ metricId: "green-ratio", direction: "increase", scope: "region", regionId: "south" }, "primary", "active", "g4")
    ];
    const summary = projectCurrentGoalSummary(version(goals), labels, { maxLabels: 2 });
    expect(summary?.labels).toHaveLength(2);
    expect(summary?.overflowCount).toBe(2);
  });

  it("falls back to the metricId when a metric label cannot be resolved", () => {
    const v = version([
      goal({ metricId: "unknown-metric", direction: "increase", scope: "global", regionId: null }, "primary")
    ]);
    expect(projectCurrentGoalSummary(v, labels)?.labels).toEqual(["unknown-metric"]);
  });
});

describe("projectVisibleTransitions", () => {
  it("surfaces new/refine/cancel and hides continue/system_revalidate", () => {
    const log = new AgentEventLog({ scope, now: () => "t" });
    log.recordTransitionValidated(scope, version([], "new"));
    log.recordTransitionValidated(scope, version([], "continue"));
    log.recordTransitionValidated(scope, version([], "refine"));
    log.recordTransitionValidated(scope, version([], "system_revalidate"));
    log.recordTransitionValidated(scope, version([], "cancel"));
    expect(projectVisibleTransitions(log.list()).map((item) => item.transition)).toEqual(["new", "refine", "cancel"]);
  });
});

describe("projectCandidateProvenance", () => {
  it("resolves the four canonical states", () => {
    expect(projectCandidateProvenance(undefined, undefined)).toBe("unknown");
    expect(projectCandidateProvenance("v-1", undefined)).toBe("unresolved");
    expect(projectCandidateProvenance("v-1", "v-1")).toBe("aligned");
    expect(projectCandidateProvenance("v-1", "v-2")).toBe("different");
  });
});
