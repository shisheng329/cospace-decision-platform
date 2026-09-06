import { z } from "zod";
import type { AgentToolPort } from "@/domain/agent-core";
import type { CandidateLayout } from "@/domain/design";
import type {
  DecisionContext,
  DecisionContextBundle,
  DecisionProposal,
  DecisionRequestEnvelope
} from "@/domain/decision";
import type { DecisionIntent } from "@/domain/decision-assistant";
import type { GroundedPlanningPreparation } from "../generalized-planner";
import {
  analyzeDecisionFeasibility,
  groundDecisionIntent,
  type DecisionFeasibility
} from "../goal-grounder";
import { metricCatalogEntry } from "../metric-catalog";
import type { DeterministicDecisionPlanner } from "../local-provider";

export type AgentProjectScope = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
};

export type AgentProjectSnapshot = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
  workingRevisionId: string;
  contextFingerprint: string;
  context: DecisionContext;
};

/**
 * The narrow runtime boundary Agent Core depends on. Agent Core must not know
 * LocalStorage, upload format, or arbitrary Repository APIs; the host adapter
 * supplies this contract.
 */
export type AgentProjectContextSource = {
  getCurrentSnapshot(scope: AgentProjectScope, signal: AbortSignal): Promise<AgentProjectSnapshot>;
};

export type CapabilitySupport = "supported" | "unsupported" | "unknown";

export type CapabilitySource =
  | "metric_catalog"
  | "project_context"
  | "space_unit_capability"
  | "analysis_result";

export type CapabilityProjection = {
  operations: Array<{ operation: "add" | "move" | "rotate" | "remove"; status: CapabilitySupport }>;
  metrics: Array<{
    metricId: string;
    planning: CapabilitySupport;
    analysis: CapabilitySupport;
    source: CapabilitySource;
  }>;
};

export type ToolLookup<T> =
  | { status: "resolved"; value: T }
  | { status: "not_found" }
  | { status: "ambiguous"; matches: string[] };

export type ResolvedReference = {
  kind: "placement" | "space_unit_type";
  id: string;
  displayCode?: string;
};

export type AgentToolRuntime = {
  contextSource: AgentProjectContextSource;
  planner: DeterministicDecisionPlanner;
  candidateSource?: (candidateId: string, scope: AgentProjectScope) => Promise<CandidateLayout | undefined>;
};

export type AgentToolHandler<I, O> = AgentToolPort<I, O> & {
  execute(input: I, runtime: AgentToolRuntime, signal: AbortSignal): Promise<O>;
};

export function snapshotFromBundle(scope: AgentProjectScope, bundle: DecisionContextBundle): AgentProjectSnapshot {
  return {
    sessionId: scope.sessionId,
    actorId: scope.actorId,
    projectId: scope.projectId,
    designId: scope.designId,
    workingRevisionId: bundle.context.workingRevisionId,
    contextFingerprint: bundle.contextFingerprint,
    context: bundle.context
  };
}

/**
 * Derives tri-state capability projection strictly from the supplied snapshot.
 * Missing data is "unknown", never "unsupported".
 */
export function deriveCapabilities(context: DecisionContext): CapabilityProjection {
  const operationKinds = ["add", "move", "rotate", "remove"] as const;
  const allowed = new Set(context.allowedOperations);
  const operations = operationKinds.map((operation) => ({
    operation,
    status: (allowed.has(operation) ? "supported" : "unsupported") as CapabilitySupport
  }));

  const metrics = context.metricCatalog.map((metric) => {
    const planning: CapabilitySupport =
      metric.planningSupport === "actionable" || metric.planningSupport === "composite" ? "supported"
        : metric.planningSupport === "analyze-only" ? "unsupported"
          : "unknown";
    const analysis: CapabilitySupport =
      context.analysisResults.length > 0 || context.evaluation ? "supported" : "unknown";
    return { metricId: metric.metricId, planning, analysis, source: "metric_catalog" as const };
  });
  return { operations, metrics };
}

export function resolveReference(context: DecisionContext, reference: string): ToolLookup<ResolvedReference> {
  const normalized = reference.trim();
  const placements = context.placements.filter((placement) =>
    placement.displayCode === normalized || placement.id === normalized
  );
  const units = context.availableSpaceUnits.filter((unit) =>
    unit.displayCode === normalized || unit.id === normalized
  );
  const matches: ResolvedReference[] = [
    ...placements.map((placement) => ({ kind: "placement" as const, id: placement.id, displayCode: placement.displayCode })),
    ...units.map((unit) => ({ kind: "space_unit_type" as const, id: unit.id, displayCode: unit.displayCode }))
  ];
  const unique = [...new Map(matches.map((match) => [`${match.kind}:${match.id}`, match])).values()];
  if (unique.length === 0) return { status: "not_found" };
  if (unique.length === 1) return { status: "resolved", value: unique[0] };
  return { status: "ambiguous", matches: unique.map((match) => match.id) };
}

export function boundedSchemeSummary(context: DecisionContext) {
  return {
    workingRevisionId: context.workingRevisionId,
    placementCount: context.placements.length,
    metricIds: context.metricCatalog.map((metric) => metric.metricId),
    regionIds: (context.targetRegions ?? []).map((region) => region.id),
    allowedOperations: [...context.allowedOperations],
    overallScore: context.evaluation?.overallScore ?? null
  };
}

export function boundedCurrentAnalysis(context: DecisionContext) {
  return {
    workingRevisionId: context.workingRevisionId,
    overallScore: context.evaluation?.overallScore ?? null,
    dimensions: (context.evaluation?.dimensions ?? []).map((dimension) => ({
      dimensionId: dimension.dimensionId,
      score: dimension.score
    })),
    analysisResults: context.analysisResults.map((result) => ({
      layerId: result.layerId,
      status: result.status,
      aggregate: result.aggregate?.value ?? null
    }))
  };
}

const scopeSchema = z.object({
  sessionId: z.string().min(1),
  actorId: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().min(1).optional()
});

const snapshotSchema = z.object({
  sessionId: z.string().min(1),
  actorId: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().min(1).optional(),
  workingRevisionId: z.string().min(1),
  contextFingerprint: z.string().min(1),
  context: z.unknown()
});

const lookupSchema = <T extends z.ZodType>(value: T) => z.discriminatedUnion("status", [
  z.object({ status: z.literal("resolved"), value }),
  z.object({ status: z.literal("not_found") }),
  z.object({ status: z.literal("ambiguous"), matches: z.array(z.string()) })
]);

const candidateSchema = z.object({ id: z.string().min(1) }).passthrough() as unknown as z.ZodType<CandidateLayout>;

const intentSchema: z.ZodType<DecisionIntent> = z.object({
  mode: z.enum(["analyze", "optimize", "add", "move", "rotate", "remove"]),
  goals: z.array(z.object({
    metricId: z.string().min(1),
    direction: z.enum(["increase", "decrease", "preserve", "assess"]),
    priority: z.enum(["primary", "secondary"]),
    regionId: z.string().min(1).optional()
  })),
  regionIds: z.array(z.string()),
  referencedDisplayCodes: z.array(z.string()),
  protectedDisplayCodes: z.array(z.string()),
  forbiddenOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  preferredOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  maxOverallScoreDecrease: z.number().finite().min(0).max(100).optional(),
  spaceUnitReferences: z.array(z.object({
    projectCode: z.string().optional(),
    name: z.string().optional()
  }))
});

const requestEnvelopeSchema = z.object({
  requestId: z.string().min(1),
  requestedAt: z.string().min(1),
  signal: z.unknown(),
  input: z.object({ context: z.unknown(), normalizedRequirement: z.string() })
}).passthrough() as unknown as z.ZodType<DecisionRequestEnvelope>;

const proposalSchema = z.object({ proposalId: z.string().min(1) }).passthrough() as unknown as z.ZodType<DecisionProposal>;

const metricSchema = lookupSchema(z.object({
  metricId: z.string().min(1),
  businessName: z.object({ zh: z.string(), en: z.string() }),
  aliases: z.array(z.string()),
  planningSupport: z.enum(["actionable", "composite", "analyze-only"])
}));

const regionSchema = lookupSchema(z.object({
  id: z.string().min(1),
  name: z.object({ zh: z.string(), en: z.string() }),
  aliases: z.array(z.string())
}));

const referenceSchema = lookupSchema(z.object({
  kind: z.enum(["placement", "space_unit_type"]),
  id: z.string().min(1),
  displayCode: z.string().optional()
}));

const capabilitySchema = z.object({
  operations: z.array(z.object({
    operation: z.enum(["add", "move", "rotate", "remove"]),
    status: z.enum(["supported", "unsupported", "unknown"])
  })),
  metrics: z.array(z.object({
    metricId: z.string(),
    planning: z.enum(["supported", "unsupported", "unknown"]),
    analysis: z.enum(["supported", "unsupported", "unknown"]),
    source: z.enum(["metric_catalog", "project_context", "space_unit_capability", "analysis_result"])
  }))
});

const summarySchema = z.object({
  workingRevisionId: z.string(),
  placementCount: z.number(),
  metricIds: z.array(z.string()),
  regionIds: z.array(z.string()),
  allowedOperations: z.array(z.string()),
  overallScore: z.number().nullable()
});

const analysisSchema = z.object({
  workingRevisionId: z.string(),
  overallScore: z.number().nullable(),
  dimensions: z.array(z.object({ dimensionId: z.string(), score: z.number().nullable() })),
  analysisResults: z.array(z.object({ layerId: z.string(), status: z.string(), aggregate: z.number().nullable() }))
});

const feasibilitySchema = z.object({
  feasible: z.boolean(),
  issues: z.array(z.string()),
  groundedGoalSet: z.unknown()
});

const candidateStateSchema = z.object({
  candidateId: z.string().min(1),
  status: z.string(),
  generatedAgainstGoalSetVersionId: z.string().optional()
});

const candidateExplanationSchema = z.object({
  candidateId: z.string().min(1),
  title: z.string(),
  status: z.string()
});

type ToolDef = AgentToolHandler<any, any>;

function defineTools(): ToolDef[] {
  return [
    {
      name: "getCurrentProjectContext",
      description: "Read the authoritative current Project/Design Context snapshot.",
      inputSchema: z.object({ scope: scopeSchema }),
      outputSchema: snapshotSchema,
      execute: async (input: { scope: AgentProjectScope }, runtime: AgentToolRuntime, signal: AbortSignal) =>
        runtime.contextSource.getCurrentSnapshot(input.scope, signal)
    },
    {
      name: "getProjectCapabilities",
      description: "Derive tri-state technical capabilities from the current snapshot.",
      inputSchema: z.object({ snapshot: snapshotSchema }),
      outputSchema: capabilitySchema,
      execute: async (input: { snapshot: AgentProjectSnapshot }) => deriveCapabilities(input.snapshot.context)
    },
    {
      name: "getCurrentSchemeSummary",
      description: "Return a bounded semantic summary of the current scheme.",
      inputSchema: z.object({ snapshot: snapshotSchema }),
      outputSchema: summarySchema,
      execute: async (input: { snapshot: AgentProjectSnapshot }) => boundedSchemeSummary(input.snapshot.context)
    },
    {
      name: "queryMetric",
      description: "Query a metric from the current project metric catalog.",
      inputSchema: z.object({ snapshot: snapshotSchema, metricId: z.string().min(1) }),
      outputSchema: metricSchema,
      execute: async (input: { snapshot: AgentProjectSnapshot; metricId: string }) => {
        const entry = metricCatalogEntry(input.snapshot.context.metricCatalog, input.metricId);
        if (!entry) return { status: "not_found" };
        return {
          status: "resolved",
          value: {
            metricId: entry.metricId,
            businessName: entry.businessName,
            aliases: entry.aliases,
            planningSupport: entry.planningSupport
          }
        };
      }
    },
    {
      name: "queryRegion",
      description: "Query a region from the current project region registry.",
      inputSchema: z.object({ snapshot: snapshotSchema, regionId: z.string().min(1) }),
      outputSchema: regionSchema,
      execute: async (input: { snapshot: AgentProjectSnapshot; regionId: string }) => {
        const region = (input.snapshot.context.targetRegions ?? []).find((item) => item.id === input.regionId);
        if (!region) return { status: "not_found" };
        return { status: "resolved", value: { id: region.id, name: region.name, aliases: region.aliases } };
      }
    },
    {
      name: "resolveReference",
      description: "Resolve a user reference against current formal objects, preserving kind.",
      inputSchema: z.object({ snapshot: snapshotSchema, reference: z.string().min(1) }),
      outputSchema: referenceSchema,
      execute: async (input: { snapshot: AgentProjectSnapshot; reference: string }) =>
        resolveReference(input.snapshot.context, input.reference)
    },
    {
      name: "analyzeCurrentScheme",
      description: "Return bounded deterministic analysis of the current scheme.",
      inputSchema: z.object({ snapshot: snapshotSchema }),
      outputSchema: analysisSchema,
      execute: async (input: { snapshot: AgentProjectSnapshot }) => boundedCurrentAnalysis(input.snapshot.context)
    },
    {
      name: "checkPlanningFeasibility",
      description: "Ground and check feasibility for a validated intent.",
      inputSchema: z.object({ snapshot: snapshotSchema, intent: intentSchema, sourceRequirement: z.string() }),
      outputSchema: feasibilitySchema,
      execute: async (input: { snapshot: AgentProjectSnapshot; intent: DecisionIntent; sourceRequirement: string }) => {
        const grounded = await groundDecisionIntent({
          intent: input.intent,
          context: input.snapshot.context,
          sourceRequirement: input.sourceRequirement
        });
        const feasibility: DecisionFeasibility = analyzeDecisionFeasibility(input.snapshot.context, grounded);
        return { feasible: feasibility.feasible, issues: feasibility.issues, groundedGoalSet: grounded };
      }
    },
    {
      name: "requestCandidatePlan",
      description: "Produce a deterministic decision proposal through the existing planner.",
      inputSchema: z.object({ request: requestEnvelopeSchema, intent: intentSchema, sourceRequirement: z.string() }),
      outputSchema: proposalSchema,
      execute: async (
        input: { request: DecisionRequestEnvelope; intent: DecisionIntent; sourceRequirement: string; preparation?: GroundedPlanningPreparation },
        runtime: AgentToolRuntime
      ) => runtime.planner.generate(input.request, input.intent, input.sourceRequirement, input.preparation)
    },
    {
      name: "getCandidateState",
      description: "Read-only candidate state and provenance.",
      inputSchema: z.object({ candidate: candidateSchema }),
      outputSchema: candidateStateSchema,
      execute: async (input: { candidate: CandidateLayout }) => ({
        candidateId: input.candidate.id,
        status: input.candidate.status,
        generatedAgainstGoalSetVersionId: input.candidate.generatedAgainstGoalSetVersionId
      })
    },
    {
      name: "explainCandidate",
      description: "Read-only bounded candidate explanation.",
      inputSchema: z.object({ candidate: candidateSchema }),
      outputSchema: candidateExplanationSchema,
      execute: async (input: { candidate: CandidateLayout }) => ({
        candidateId: input.candidate.id,
        title: input.candidate.title,
        status: input.candidate.status
      })
    }
  ];
}

export const AGENT_TOOL_NAMES = [
  "getProjectCapabilities",
  "getCurrentProjectContext",
  "getCurrentSchemeSummary",
  "queryMetric",
  "queryRegion",
  "resolveReference",
  "analyzeCurrentScheme",
  "checkPlanningFeasibility",
  "requestCandidatePlan",
  "explainCandidate",
  "getCandidateState"
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

export class AgentToolRegistry {
  private readonly tools: Map<AgentToolName, AgentToolHandler<any, any>>;

  constructor() {
    this.tools = new Map(defineTools().map((tool) => [tool.name as AgentToolName, tool]));
  }

  get names(): readonly AgentToolName[] {
    return [...this.tools.keys()];
  }

  has(name: string): boolean {
    return this.tools.has(name as AgentToolName);
  }

  resolve(name: string): AgentToolHandler<any, any> | undefined {
    return this.tools.get(name as AgentToolName);
  }
}
