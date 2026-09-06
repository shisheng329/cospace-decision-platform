import { describe, expect, it } from "vitest";
import type { CandidateLayout } from "@/domain/design";
import type { DecisionContext } from "@/domain/decision";
import {
  AgentToolRegistry,
  AGENT_TOOL_NAMES,
  deriveCapabilities,
  resolveReference,
  boundedSchemeSummary,
  boundedCurrentAnalysis,
  snapshotFromBundle,
  type AgentProjectScope,
  type AgentProjectSnapshot
} from "@/engines/decision-engine/agent-core/agent-tools";
import { decisionContextFixture, decisionMetricCatalogFixture } from "./fixtures/decision-context";

const scope: AgentProjectScope = {
  sessionId: "session-1",
  actorId: "actor-1",
  projectId: "project-1",
  designId: "design-1"
};

function snapshot(context: DecisionContext): AgentProjectSnapshot {
  return snapshotFromBundle(scope, { context, contextFingerprint: "fp-1" });
}

function syntheticContext(): DecisionContext {
  return decisionContextFixture({
    metricCatalog: [
      {
        metricId: "evacuation-index",
        businessName: { zh: "疏散效率", en: "Evacuation index" },
        aliases: ["疏散效率"],
        metricKind: "indicator",
        valueBasis: "raw",
        objectiveKind: "maximize",
        unit: "ratio",
        domain: [0, 1],
        dependencies: [],
        planningSupport: "actionable",
        operationSensitivity: { move: "direct" },
        current: { rawValue: 0.5 }
      },
      {
        metricId: "acoustic-comfort",
        businessName: { zh: "声学舒适度", en: "Acoustic comfort" },
        aliases: ["声学舒适度"],
        metricKind: "indicator",
        valueBasis: "raw",
        objectiveKind: "toward-target",
        unit: "score",
        target: 60,
        dependencies: [],
        planningSupport: "actionable",
        operationSensitivity: { move: "direct" },
        current: { rawValue: 55 }
      }
    ],
    targetRegions: [
      { id: "zone-blue", name: { zh: "蓝区", en: "Zone blue" }, aliases: ["蓝区"], source: "template", cells: [] },
      { id: "entrance-court", name: { zh: "入口庭院", en: "Entrance court" }, aliases: ["入口庭院"], source: "template", cells: [] }
    ],
    placements: [
      { id: "x12", spaceUnitId: "u1", row: 0, col: 0, rotationDeg: 0, locked: false, displayCode: "X12", footprint: [{ row: 0, col: 0 }] },
      { id: "p07", spaceUnitId: "u2", row: 1, col: 1, rotationDeg: 0, locked: false, displayCode: "P07", footprint: [{ row: 1, col: 1 }] }
    ],
    availableSpaceUnits: [
      { id: "u1", displayCode: "X", name: { zh: "疏散单元", en: "Evacuation unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 2, rotatable: true, metrics: {}, supportedSimulationLayers: [] },
      { id: "u2", displayCode: "P", name: { zh: "声学单元", en: "Acoustic unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 2, rotatable: true, metrics: {}, supportedSimulationLayers: [] }
    ],
    evaluation: {
      overallScore: 62,
      dimensions: [
        {
          dimensionId: "acoustic-comfort",
          score: 60,
          indicators: [{ indicatorId: "acoustic-comfort", score: 60, rawValue: 55, rawUnit: "score", status: "complete" }]
        }
      ]
    },
    analysisResults: [
      {
        layerId: "evacuation-index",
        status: "complete",
        formulaVersion: "v1",
        inputFingerprint: "synthetic-input",
        summary: { min: 0, max: 1, cellCount: 4, overallScore: 0.5, unit: "ratio" },
        aggregate: { value: 0.5, unit: "ratio", cellCount: 4 }
      }
    ]
  });
}

describe("AgentToolRegistry", () => {
  it("registers exactly 11 named typed ports with unique names", () => {
    const registry = new AgentToolRegistry();
    expect(registry.names).toHaveLength(11);
    expect(new Set(registry.names).size).toBe(11);
    expect([...registry.names].sort()).toEqual([...AGENT_TOOL_NAMES].sort());
  });

  it("rejects an unknown tool name", () => {
    const registry = new AgentToolRegistry();
    expect(registry.has("queryMetric")).toBe(true);
    expect(registry.has("unknownTool")).toBe(false);
    expect(registry.resolve("unknownTool")).toBeUndefined();
  });

  it("exposes input and output schemas for every tool", () => {
    const registry = new AgentToolRegistry();
    for (const name of registry.names) {
      const tool = registry.resolve(name)!;
      expect(tool.inputSchema).toBeTruthy();
      expect(tool.outputSchema).toBeTruthy();
    }
  });
});

describe("getProjectCapabilities tri-state", () => {
  it("derives supported operations from allowedOperations and metric planning support", () => {
    const capabilities = deriveCapabilities(decisionContextFixture());
    expect(capabilities.operations.find((operation) => operation.operation === "add")?.status).toBe("supported");
    const metric = capabilities.metrics.find((entry) => entry.metricId === "green-ratio");
    expect(metric?.planning).toBe("supported");
  });

  it("does not treat missing analysis data as unsupported", () => {
    const noAnalysis = decisionContextFixture({ analysisResults: [], evaluation: undefined });
    const capabilities = deriveCapabilities(noAnalysis);
    const metric = capabilities.metrics.find((entry) => entry.metricId === "green-ratio");
    expect(metric?.analysis).toBe("unknown");
    expect(metric?.analysis).not.toBe("unsupported");
  });

  it("works with a synthetic non-CoSpace context", () => {
    const capabilities = deriveCapabilities(syntheticContext());
    expect(capabilities.metrics.map((entry) => entry.metricId).sort()).toEqual(["acoustic-comfort", "evacuation-index"]);
    expect(capabilities.metrics.every((entry) => entry.metricId !== "green-ratio")).toBe(true);
  });
});

describe("queryMetric / queryRegion (project-agnostic)", () => {
  it("resolves a CoSpace metric", () => {
    const tool = new AgentToolRegistry().resolve("queryMetric")!;
    const outcome = tool.execute({ snapshot: snapshot(decisionContextFixture()), metricId: "green-ratio" }, undefined as any, undefined as any);
    return Promise.resolve(outcome).then((result) => {
      expect(result.status).toBe("resolved");
      expect((result as { value: { metricId: string } }).value.metricId).toBe("green-ratio");
    });
  });

  it("resolves a synthetic metric without source changes", () => {
    const tool = new AgentToolRegistry().resolve("queryMetric")!;
    const outcome = tool.execute({ snapshot: snapshot(syntheticContext()), metricId: "evacuation-index" }, undefined as any, undefined as any);
    return Promise.resolve(outcome).then((result) => {
      expect(result.status).toBe("resolved");
      expect((result as { value: { metricId: string } }).value.metricId).toBe("evacuation-index");
    });
  });

  it("returns not_found for a metric that is not in the catalog", () => {
    const tool = new AgentToolRegistry().resolve("queryMetric")!;
    const outcome = tool.execute({ snapshot: snapshot(decisionContextFixture()), metricId: "green-ratio" }, undefined as any, undefined as any);
    const missing = tool.execute({ snapshot: snapshot(decisionContextFixture()), metricId: "no-such-metric" }, undefined as any, undefined as any);
    return Promise.resolve(missing).then((result) => expect(result.status).toBe("not_found"));
  });

  it("resolves a synthetic region and rejects an absent one", () => {
    const tool = new AgentToolRegistry().resolve("queryRegion")!;
    const resolved = tool.execute({ snapshot: snapshot(syntheticContext()), regionId: "zone-blue" }, undefined as any, undefined as any);
    const missing = tool.execute({ snapshot: snapshot(syntheticContext()), regionId: "west" }, undefined as any, undefined as any);
    return Promise.all([resolved, missing]).then(([found, absent]) => {
      expect(found.status).toBe("resolved");
      expect(absent.status).toBe("not_found");
    });
  });
});

describe("resolveReference", () => {
  it("returns unresolved for zero matches", () => {
    expect(resolveReference(decisionContextFixture(), "Z9")).toEqual({ status: "not_found" });
  });

  it("returns a single resolved reference with preserved kind", () => {
    const result = resolveReference(decisionContextFixture(), "A1");
    expect(result.status).toBe("resolved");
    expect((result as { value: { kind: string } }).value.kind).toBe("placement");
  });

  it("distinguishes placement from space_unit_type", () => {
    const synthetic = syntheticContext();
    const placement = resolveReference(synthetic, "X12");
    expect((placement as { value: { kind: string } }).value.kind).toBe("placement");
  });

  it("returns ambiguous for more than one match", () => {
    const duplicate = decisionContextFixture({
      placements: [
        { id: "p1", spaceUnitId: "u", row: 0, col: 0, rotationDeg: 0, locked: false, displayCode: "A1", footprint: [] },
        { id: "p2", spaceUnitId: "u", row: 0, col: 1, rotationDeg: 0, locked: false, displayCode: "A1", footprint: [] }
      ]
    });
    const result = resolveReference(duplicate, "A1");
    expect(result.status).toBe("ambiguous");
  });
});

describe("bounded summaries", () => {
  it("keeps scheme summary bounded and project-agnostic", () => {
    const summary = boundedSchemeSummary(syntheticContext());
    expect(summary.metricIds.slice().sort()).toEqual(["acoustic-comfort", "evacuation-index"]);
    expect(summary.regionIds.slice().sort()).toEqual(["entrance-court", "zone-blue"]);
    expect(summary).not.toHaveProperty("context");
    expect(JSON.stringify(summary)).not.toContain("green-ratio");
    expect(JSON.stringify(summary)).not.toContain("spatial-efficiency");
    expect(JSON.stringify(summary)).not.toContain("west");
    expect(JSON.stringify(summary)).not.toContain("south");
    expect(JSON.stringify(summary)).not.toContain("A3");
  });

  it("keeps current analysis bounded", () => {
    const analysis = boundedCurrentAnalysis(decisionContextFixture());
    expect(analysis).toHaveProperty("workingRevisionId");
    expect(analysis).not.toHaveProperty("cells");
  });

  it("derives a bounded Project B analysis without leaking CoSpace semantics", () => {
    const analysis = boundedCurrentAnalysis(syntheticContext());
    expect(analysis.workingRevisionId).toBe("revision-1");
    expect(analysis.overallScore).toBe(62);
    expect(analysis.dimensions.map((dimension) => dimension.dimensionId)).toEqual(["acoustic-comfort"]);
    expect(analysis.analysisResults.map((result) => result.layerId)).toEqual(["evacuation-index"]);
    expect(JSON.stringify(analysis)).not.toContain("green-ratio");
    expect(JSON.stringify(analysis)).not.toContain("spatial-efficiency");
    expect(JSON.stringify(analysis)).not.toContain("cells");
  });
});

describe("candidate read tools", () => {
  const candidate: CandidateLayout = {
    id: "cand-1",
    projectId: "project-1",
    title: "Candidate",
    source: "ai",
    baseRevisionId: "revision-1",
    operations: [],
    status: "pending",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    generatedAgainstGoalSetVersionId: "gsv-v1"
  };

  it("getCandidateState returns read-only provenance without mutating candidate", () => {
    const tool = new AgentToolRegistry().resolve("getCandidateState")!;
    const outcome = tool.execute({ candidate }, undefined as any, undefined as any);
    return Promise.resolve(outcome).then((result) => {
      expect(result).toEqual({
        candidateId: "cand-1",
        status: "pending",
        generatedAgainstGoalSetVersionId: "gsv-v1"
      });
      expect(candidate.status).toBe("pending");
    });
  });

  it("explainCandidate returns a bounded read-only explanation", () => {
    const tool = new AgentToolRegistry().resolve("explainCandidate")!;
    const outcome = tool.execute({ candidate }, undefined as any, undefined as any);
    return Promise.resolve(outcome).then((result) => {
      expect(result).toEqual({ candidateId: "cand-1", title: "Candidate", status: "pending" });
    });
  });
});
