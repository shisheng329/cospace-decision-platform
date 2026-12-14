import type {
  AgentConstraint,
  AgentGoal,
  AgentGoalSetVersion,
  AgentTransitionKind,
  AgentTransitionProposal
} from "@/domain/agent-core";
import type {
  DecisionIntent,
  DecisionIntentGoal,
  DecisionGoalDirection
} from "@/domain/decision-assistant";
import type {
  DecisionContext,
  GroundedDecisionGoal,
  GroundedGoalSet
} from "@/domain/decision";
import { canonicalSerialize } from "../fingerprint";
import {
  analyzeDecisionFeasibility,
  DecisionGoalGroundingError,
  groundDecisionIntent
} from "../goal-grounder";
import { metricCatalogEntry } from "../metric-catalog";

export type AgentSemanticDescriptor = {
  metricId: string;
  direction: DecisionGoalDirection;
  scope: "global" | "region";
  regionId: string | null;
};

export function semanticKey(descriptor: AgentSemanticDescriptor): string {
  return canonicalSerialize({
    metricId: descriptor.metricId,
    direction: descriptor.direction,
    scope: descriptor.scope,
    regionId: descriptor.regionId
  });
}

const DIRECTION_VALUES: readonly DecisionGoalDirection[] = ["increase", "decrease", "preserve", "assess"];

/**
 * Strictly decodes an AgentGoal.semanticKey back into an AgentSemanticDescriptor.
 * The semantic key is the ONLY authoritative source of Agent semantic identity;
 * groundedGoal/coverage projections are never used as fallback.
 */
export function parseAgentSemanticKey(value: string): AgentSemanticDescriptor | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).sort().join(",") !== "direction,metricId,regionId,scope") return undefined;
  const { metricId, direction, scope, regionId } = record;
  if (typeof metricId !== "string" || metricId.trim().length === 0) return undefined;
  if (!DIRECTION_VALUES.includes(direction as DecisionGoalDirection)) return undefined;
  if (scope !== "global" && scope !== "region") return undefined;
  if (scope === "global") {
    if (regionId !== null) return undefined;
  } else if (typeof regionId !== "string" || regionId.trim().length === 0) {
    return undefined;
  }
  return {
    metricId,
    direction: direction as DecisionGoalDirection,
    scope,
    regionId: regionId as string | null
  };
}

function descriptorFromIntentGoal(goal: DecisionIntentGoal): AgentSemanticDescriptor {
  return {
    metricId: goal.metricId,
    direction: goal.direction,
    scope: goal.regionId ? "region" : "global",
    regionId: goal.regionId ?? null
  };
}

export type GoalManagerDeps = {
  sessionId: string;
  now: () => string;
  createGoalSetId: () => string;
  createGoalSetVersionId: () => string;
};

export type GoalManagerRejectionCode =
  | "cas_mismatch"
  | "baseline_mismatch"
  | "invalid_transition"
  | "missing_intent"
  | "no_active_goal_set"
  | "revalidate_required"
  | "grounding_failed";

export type GoalManagerResult =
  | { status: "committed"; version: AgentGoalSetVersion }
  | { status: "rejected"; code: GoalManagerRejectionCode; message: string; issues?: string[] }
  | { status: "clarification_required"; code: "ambiguous_cancel" | "ambiguous_refinement"; message: string };

export type GoalManagerTransitionInput = {
  proposal: AgentTransitionProposal;
  expectedCurrentVersionId?: string;
  isCurrent?: () => boolean;
  context: DecisionContext;
  contextFingerprint: string;
  sourceRequirement: string;
  validatedIntent?: DecisionIntent;
};

type GoalEntry = {
  goal: AgentGoal;
  descriptor?: AgentSemanticDescriptor;
  isNew: boolean;
};

type ConstraintFacts = {
  protectedDisplayCodes: string[];
  forbiddenOperations: DecisionIntent["forbiddenOperations"];
  maxOverallScoreDecrease?: number;
};

export type ConstraintIdentity =
  | { kind: "protected_object"; displayCode: string }
  | { kind: "forbidden_operation"; operation: "add" | "move" | "rotate" | "remove" }
  | { kind: "score_bound"; maxOverallScoreDecrease: number };

type ConstraintSpec = {
  kind: AgentConstraint["kind"];
  sourceMeaning: string;
  identity: ConstraintIdentity;
};

function isTerminal(goal: AgentGoal): boolean {
  return goal.status === "cancelled" || goal.status === "superseded";
}

function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => clone(item)) as unknown as T;
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) result[key] = clone(child);
    return result as T;
  }
  return value;
}

function rejected(code: GoalManagerRejectionCode, message: string, issues?: string[]): GoalManagerResult {
  return { status: "rejected", code, message, ...(issues ? { issues } : {}) };
}

function constraintId(sessionId: string, identity: ConstraintIdentity): string {
  return `${sessionId}:constraint:${canonicalSerialize(identity)}`;
}

function constraintSpecsFromIntent(intent: DecisionIntent): ConstraintSpec[] {
  const specs: ConstraintSpec[] = [];
  for (const code of intent.protectedDisplayCodes) {
    specs.push({
      kind: "protected_object",
      sourceMeaning: `保护 ${code}`,
      identity: { kind: "protected_object", displayCode: code }
    });
  }
  for (const operation of intent.forbiddenOperations) {
    specs.push({
      kind: "forbidden_operation",
      sourceMeaning: `禁止 ${operation}`,
      identity: { kind: "forbidden_operation", operation }
    });
  }
  if (intent.maxOverallScoreDecrease !== undefined) {
    specs.push({
      kind: "score_bound",
      sourceMeaning: `综合评分降幅 ≤ ${intent.maxOverallScoreDecrease}`,
      identity: { kind: "score_bound", maxOverallScoreDecrease: intent.maxOverallScoreDecrease }
    });
  }
  return specs;
}

/**
 * Strictly decodes a constraintId back into a typed ConstraintIdentity,
 * validating exact keys and value ranges per kind. Malformed identities
 * fail closed (return undefined) and are never inferred from sourceMeaning.
 */
export function parseConstraintIdentity(sessionId: string, constraint: AgentConstraint): ConstraintIdentity | undefined {
  const prefix = `${sessionId}:constraint:`;
  if (!constraint.constraintId.startsWith(prefix)) return undefined;
  const json = constraint.constraintId.slice(prefix.length);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const record = parsed as Record<string, unknown>;

  if (constraint.kind === "protected_object") {
    if (Object.keys(record).sort().join(",") !== "displayCode,kind") return undefined;
    if (record.kind !== "protected_object") return undefined;
    if (typeof record.displayCode !== "string" || record.displayCode.trim().length === 0) return undefined;
    return { kind: "protected_object", displayCode: record.displayCode };
  }
  if (constraint.kind === "forbidden_operation") {
    if (Object.keys(record).sort().join(",") !== "kind,operation") return undefined;
    if (record.kind !== "forbidden_operation") return undefined;
    const operation = record.operation;
    if (operation !== "add" && operation !== "move" && operation !== "rotate" && operation !== "remove") return undefined;
    return { kind: "forbidden_operation", operation };
  }
  if (constraint.kind === "score_bound") {
    if (Object.keys(record).sort().join(",") !== "kind,maxOverallScoreDecrease") return undefined;
    if (record.kind !== "score_bound") return undefined;
    const value = record.maxOverallScoreDecrease;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return undefined;
    return { kind: "score_bound", maxOverallScoreDecrease: value };
  }
  return undefined;
}

/**
 * Derives authoritative constraint facts from the current constraints. A
 * malformed ACTIVE supported constraint is a hard fail-closed condition, not
 * a silent skip: it must reject the transition rather than drop a safety
 * constraint from grounding.
 */
function constraintFactsFromConstraints(sessionId: string, constraints: AgentConstraint[]): ConstraintFacts | undefined {
  const protectedDisplayCodes: string[] = [];
  const forbiddenOperations = new Set<"add" | "move" | "rotate" | "remove">();
  let maxOverallScoreDecrease: number | undefined;
  for (const constraint of constraints) {
    if (constraint.status !== "active") continue;
    const identity = parseConstraintIdentity(sessionId, constraint);
    if (!identity) {
      if (constraint.kind === "protected_object" || constraint.kind === "forbidden_operation" || constraint.kind === "score_bound") {
        return undefined;
      }
      continue;
    }
    if (identity.kind === "protected_object") protectedDisplayCodes.push(identity.displayCode);
    else if (identity.kind === "forbidden_operation") forbiddenOperations.add(identity.operation);
    else maxOverallScoreDecrease = identity.maxOverallScoreDecrease;
  }
  return {
    protectedDisplayCodes: [...new Set(protectedDisplayCodes)],
    forbiddenOperations: [...forbiddenOperations],
    maxOverallScoreDecrease
  };
}

function detectConstraintReleases(
  source: string,
  sessionId: string,
  constraints: AgentConstraint[]
): string[] {
  const ids: string[] = [];
  const pushIdentity = (identity: ConstraintIdentity) => {
    const id = constraintId(sessionId, identity);
    if (constraints.some((constraint) => constraint.constraintId === id && constraint.status === "active")) {
      ids.push(id);
    }
  };

  const protectRelease = /([A-Z]\d+)\s*(?:可以|能|允许)\s*(?:动|移动|调整|改)/g;
  let match: RegExpExecArray | null;
  while ((match = protectRelease.exec(source)) !== null) {
    pushIdentity({ kind: "protected_object", displayCode: match[1] });
  }

  const operationRelease: Array<[RegExp, "add" | "move" | "rotate" | "remove"]> = [
    [/(?:可以|允许|不再禁止)\s*(?:remove|删除|移除)/i, "remove"],
    [/(?:可以|允许|不再禁止)\s*(?:move|移动|挪)/i, "move"],
    [/(?:可以|允许|不再禁止)\s*(?:rotate|旋转)/i, "rotate"],
    [/(?:可以|允许|不再禁止)\s*(?:add|新增|添加|放置)/i, "add"]
  ];
  const permissions = source.replace(/(?:不(?:再)?|未|禁止)\s*(?:可以|允许)/g, "");
  for (const [pattern, operation] of operationRelease) {
    if (pattern.test(permissions)) pushIdentity({ kind: "forbidden_operation", operation });
  }

  if (/(?:取消|解除|不用|无需|不再)\s*(?:综合)?评分\s*(?:限制|下降|约束)/.test(source)
    || /(?:综合)?评分\s*(?:不用|无需|不再)\s*(?:限制|下降|约束)/.test(source)) {
    const activeScore = constraints.find((constraint) => constraint.kind === "score_bound" && constraint.status === "active");
    if (activeScore) ids.push(activeScore.constraintId);
  }

  return ids;
}

function regionMentionedInSource(regionId: string, source: string, context: DecisionContext): boolean {
  if (source.toLocaleLowerCase().includes(regionId.toLocaleLowerCase())) return true;
  const region = context.targetRegions?.find((item) => item.id === regionId);
  if (!region) return false;
  return [region.name.zh, region.name.en, ...region.aliases]
    .some((alias) => alias.length >= 1 && source.includes(alias));
}

function materializeIntent(nonTerminal: GoalEntry[], facts: ConstraintFacts): DecisionIntent {
  return {
    mode: "optimize",
    goals: nonTerminal.map((entry) => {
      const descriptor = entry.descriptor!;
      return {
        metricId: descriptor.metricId,
        direction: descriptor.direction,
        priority: entry.goal.priority,
        ...(descriptor.regionId ? { regionId: descriptor.regionId } : {})
      };
    }),
    regionIds: [...new Set(nonTerminal.map((entry) => entry.descriptor?.regionId).filter((regionId): regionId is string => Boolean(regionId)))],
    referencedDisplayCodes: [],
    protectedDisplayCodes: facts.protectedDisplayCodes,
    forbiddenOperations: facts.forbiddenOperations,
    preferredOperations: [],
    maxOverallScoreDecrease: facts.maxOverallScoreDecrease,
    spaceUnitReferences: []
  };
}

const suspendPhrases = ["先不用管", "暂时不用管", "先放一放", "暂时不考虑"];
const priorityPhrases = ["优先", "重点", "主要"];

function clauses(source: string): string[] {
  return source.split(/[，。！？,.;；!?\n]/).map((part) => part.trim()).filter(Boolean);
}

const wholeCancelPattern = /取消(全部|所有|整个).*目标|结束当前目标|全部取消/;
const correctionPattern = /不是|改成|换成|应该是|not\s+but|correction/i;

function isWholeGoalSetCancel(source: string): boolean {
  return wholeCancelPattern.test(source);
}

type TargetedCancelDecision =
  | { type: "single"; agentGoalId: string }
  | { type: "ambiguous" };

function targetedCancelDecision(
  source: string,
  goalEntries: GoalEntry[],
  catalog: DecisionContext["metricCatalog"]
): TargetedCancelDecision {
  const active = goalEntries.filter((entry) => !isTerminal(entry.goal));
  const matched = active.filter((entry) => {
    if (!entry.descriptor) return false;
    const entryMetric = metricCatalogEntry(catalog, entry.descriptor.metricId);
    return entryMetric ? entryMetric.aliases.some((alias) => alias.length >= 2 && source.includes(alias)) : false;
  });
  if (matched.length === 1) return { type: "single", agentGoalId: matched[0].goal.agentGoalId };
  if (matched.length > 1) return { type: "ambiguous" };
  if (active.length === 1) return { type: "single", agentGoalId: active[0].goal.agentGoalId };
  return { type: "ambiguous" };
}

function currentMetricValue(context: DecisionContext, goal: AgentGoal): number | undefined {
  const grounded = goal.groundedGoal;
  if (!grounded) return undefined;
  const entry = metricCatalogEntry(context.metricCatalog, grounded.metricId);
  if (!entry) return undefined;
  if (grounded.valueBasis === "analysis") return entry.current.analysisValue ?? undefined;
  if (grounded.valueBasis === "raw") return entry.current.rawValue ?? undefined;
  if (grounded.valueBasis === "geometry") return undefined;
  return entry.current.score ?? undefined;
}

function deriveSatisfied(context: DecisionContext, goal: AgentGoal): boolean {
  const grounded = goal.groundedGoal;
  if (!grounded || grounded.target === undefined) return false;
  if (grounded.scope === "region") return false;
  const value = currentMetricValue(context, goal);
  if (value === undefined) return false;
  const tolerance = grounded.tolerance ?? 0;
  if (grounded.direction === "increase") return value >= grounded.target - tolerance;
  if (grounded.direction === "decrease") return value <= grounded.target + tolerance;
  if (grounded.direction === "preserve") return Math.abs(value - grounded.target) <= tolerance;
  return false;
}

/**
 * Session-scoped single authority for AgentGoal identity and GoalSet version
 * advancement. Agent semantics are reconstructed strictly from semanticKey;
 * groundedGoal/coverage are planning projections only.
 */
export class GoalManager {
  private current: AgentGoalSetVersion | undefined;
  private goalSeq = 0;

  constructor(private readonly deps: GoalManagerDeps) {}

  getCurrent(): AgentGoalSetVersion | undefined {
    return this.current ? clone(this.current) : undefined;
  }

  planningIntent(): DecisionIntent | undefined {
    if (!this.current) return undefined;
    const entries = this.reconstructGoalEntries(this.current)?.filter(entry =>
      !isTerminal(entry.goal) && entry.goal.status !== "suspended" && entry.descriptor !== undefined);
    const facts = constraintFactsFromConstraints(this.deps.sessionId, this.current.constraints);
    return entries?.length && facts ? materializeIntent(entries, facts) : undefined;
  }

  async applyTransition(input: GoalManagerTransitionInput): Promise<GoalManagerResult> {
    if (input.expectedCurrentVersionId !== this.current?.versionId) {
      return rejected("cas_mismatch", "GoalSet version changed; the expected version does not match the current version.");
    }
    if (input.proposal.baselineRevisionId !== input.context.workingRevisionId) {
      return rejected("baseline_mismatch", "Authoritative working revision changed.");
    }
    if (input.proposal.baselineFingerprint !== input.contextFingerprint) {
      return rejected("baseline_mismatch", "Authoritative context fingerprint changed.");
    }

    switch (input.proposal.transition) {
      case "new":
        return this.applyNew(input);
      default:
        if (!this.current) return rejected("no_active_goal_set", "No active GoalSet exists.");
        switch (input.proposal.transition) {
          case "refine":
            return this.applyRefine(input);
          case "continue":
            return this.applyContinue(input);
          case "cancel":
            return this.applyCancel(input);
          case "system_revalidate":
            return this.applyRevalidate(input);
          default:
            return rejected("invalid_transition", "Unknown transition.");
        }
    }
  }

  private allocateAgentGoal(
    descriptor: AgentSemanticDescriptor,
    priority: AgentGoal["priority"],
    sourceMeaning: string,
    sourceTurnId: string
  ): GoalEntry {
    return {
      goal: {
        agentGoalId: `${this.deps.sessionId}:goal:${++this.goalSeq}`,
        semanticKey: semanticKey(descriptor),
        sourceMeaning,
        priority,
        status: "active",
        dependsOnAgentGoalIds: [],
        provenance: { createdInTurnId: sourceTurnId, createdInVersion: "" }
      },
      descriptor,
      isNew: true
    };
  }

  /**
   * Reconstructs existing goals strictly from semanticKey. Terminal goals are
   * preserved as history; a malformed semanticKey on any non-terminal goal is
   * fail-closed (undefined).
   */
  private reconstructGoalEntries(current: AgentGoalSetVersion): GoalEntry[] | undefined {
    const entries: GoalEntry[] = [];
    for (const goal of current.goals) {
      if (isTerminal(goal)) {
        entries.push({ goal: clone(goal), descriptor: undefined, isNew: false });
        continue;
      }
      const descriptor = parseAgentSemanticKey(goal.semanticKey);
      if (!descriptor) return undefined;
      entries.push({ goal: clone(goal), descriptor, isNew: false });
    }
    return entries;
  }

  private applyNew(input: GoalManagerTransitionInput): Promise<GoalManagerResult> {
    if (!input.validatedIntent || input.validatedIntent.goals.length === 0) {
      return Promise.resolve(rejected("missing_intent", "A new GoalSet requires a validated goal-bearing intent."));
    }
    const goalEntries: GoalEntry[] = [];
    const seen = new Set<string>();
    for (const intentGoal of input.validatedIntent.goals) {
      const descriptor = descriptorFromIntentGoal(intentGoal);
      const key = semanticKey(descriptor);
      if (seen.has(key)) continue;
      seen.add(key);
      goalEntries.push(this.allocateAgentGoal(descriptor, intentGoal.priority, input.sourceRequirement, input.proposal.sourceTurnId));
    }
    const constraints = this.mergeConstraints([], input.validatedIntent, input.sourceRequirement, input.proposal.sourceTurnId);
    return this.commit({
      goalSetId: this.deps.createGoalSetId(),
      version: 1,
      previousVersionId: undefined,
      transition: "new",
      goalEntries,
      constraints,
      constraintFacts: constraintFactsFromConstraints(this.deps.sessionId, constraints),
      input
    });
  }

  private async applyRefine(input: GoalManagerTransitionInput): Promise<GoalManagerResult> {
    if (!input.validatedIntent) {
      return rejected("missing_intent", "A refine transition requires a validated intent.");
    }
    const current = this.current!;
    const goalEntries = this.reconstructGoalEntries(current);
    if (!goalEntries) return rejected("invalid_transition", "AgentGoal semanticKey is malformed.");

    for (const intentGoal of input.validatedIntent.goals) {
      const descriptor = descriptorFromIntentGoal(intentGoal);
      const key = semanticKey(descriptor);
      const existing = goalEntries.find((entry) => !isTerminal(entry.goal) && entry.goal.semanticKey === key);
      if (existing) {
        existing.goal.priority = intentGoal.priority;
        existing.goal.sourceMeaning = input.sourceRequirement;
        existing.descriptor = descriptor;
        if (existing.goal.status === "suspended") existing.goal.status = "active";
        continue;
      }
      const correctionTarget = this.findCorrectionTarget(goalEntries, descriptor, input.sourceRequirement, input.context);
      if (correctionTarget === "ambiguous") {
        return {
          status: "clarification_required",
          code: "ambiguous_refinement",
          message: "语义替换目标不明确，请指出要修改的具体目标。"
        };
      }
      if (correctionTarget) {
        correctionTarget.goal.status = "superseded";
        const replacement = this.allocateAgentGoal(descriptor, intentGoal.priority, input.sourceRequirement, input.proposal.sourceTurnId);
        replacement.goal.supersedes = {
          previousAgentGoalId: correctionTarget.goal.agentGoalId,
          reason: "semantic replacement",
          sourceTurnId: input.proposal.sourceTurnId
        };
        goalEntries.push(replacement);
      } else {
        goalEntries.push(this.allocateAgentGoal(descriptor, intentGoal.priority, input.sourceRequirement, input.proposal.sourceTurnId));
      }
    }

    this.applyLocalLifecyclePhrases(goalEntries, input.sourceRequirement, input.context.metricCatalog);
    const constraints = this.mergeConstraints(current.constraints, input.validatedIntent, input.sourceRequirement, input.proposal.sourceTurnId);
    return this.commit({
      goalSetId: current.goalSetId,
      version: current.version + 1,
      previousVersionId: current.versionId,
      transition: "refine",
      goalEntries,
      constraints,
      constraintFacts: constraintFactsFromConstraints(this.deps.sessionId, constraints),
      input
    });
  }

  private applyContinue(input: GoalManagerTransitionInput): Promise<GoalManagerResult> {
    const current = this.current!;
    if (current.baselineRevisionId !== input.context.workingRevisionId || current.baselineFingerprint !== input.contextFingerprint) {
      return Promise.resolve(rejected("revalidate_required", "Layout baseline changed; system_revalidate is required before continue."));
    }
    const goalEntries = this.reconstructGoalEntries(current);
    if (!goalEntries) return Promise.resolve(rejected("invalid_transition", "AgentGoal semanticKey is malformed."));
    const constraints = clone(current.constraints);
    return this.commit({
      goalSetId: current.goalSetId,
      version: current.version + 1,
      previousVersionId: current.versionId,
      transition: "continue",
      goalEntries,
      constraints,
      constraintFacts: constraintFactsFromConstraints(this.deps.sessionId, constraints),
      input
    });
  }

  private applyRevalidate(input: GoalManagerTransitionInput): Promise<GoalManagerResult> {
    const current = this.current!;
    const goalEntries = this.reconstructGoalEntries(current);
    if (!goalEntries) return Promise.resolve(rejected("invalid_transition", "AgentGoal semanticKey is malformed."));
    const constraints = clone(current.constraints);
    return this.commit({
      goalSetId: current.goalSetId,
      version: current.version + 1,
      previousVersionId: current.versionId,
      transition: "system_revalidate",
      goalEntries,
      constraints,
      constraintFacts: constraintFactsFromConstraints(this.deps.sessionId, constraints),
      input
    });
  }

  private applyCancel(input: GoalManagerTransitionInput): Promise<GoalManagerResult> {
    const current = this.current!;

    if (isWholeGoalSetCancel(input.sourceRequirement)) {
      // Whole GoalSet cancel is a safe recovery operation and does not require
      // semanticKey reconstruction.
      const goalEntries: GoalEntry[] = current.goals.map((goal) => ({ goal: clone(goal), descriptor: undefined, isNew: false }));
      for (const entry of goalEntries) {
        if (!isTerminal(entry.goal)) entry.goal.status = "cancelled";
      }
      const constraints = current.constraints.map((constraint) =>
        constraint.status === "active" ? { ...clone(constraint), status: "cancelled" as const } : clone(constraint)
      );
      return this.commit({
        goalSetId: current.goalSetId,
        version: current.version + 1,
        previousVersionId: current.versionId,
        transition: "cancel",
        goalEntries,
        constraints,
        constraintFacts: constraintFactsFromConstraints(this.deps.sessionId, constraints),
        groundingSourceRequirement: input.sourceRequirement,
        input
      });
    }

    const goalEntries = this.reconstructGoalEntries(current);
    if (!goalEntries) return Promise.resolve(rejected("invalid_transition", "AgentGoal semanticKey is malformed."));
    const decision = targetedCancelDecision(input.sourceRequirement, goalEntries, input.context.metricCatalog);
    if (decision.type === "ambiguous") {
      return Promise.resolve({
        status: "clarification_required",
        code: "ambiguous_cancel",
        message: "取消目标不明确，请指出要取消的具体目标或是否取消全部目标。"
      });
    }
    const target = goalEntries.find((entry) => entry.goal.agentGoalId === decision.agentGoalId);
    if (target) target.goal.status = "cancelled";
    const constraints = clone(current.constraints);
    return this.commit({
      goalSetId: current.goalSetId,
      version: current.version + 1,
      previousVersionId: current.versionId,
      transition: "cancel",
      goalEntries,
      constraints,
      constraintFacts: constraintFactsFromConstraints(this.deps.sessionId, constraints),
      groundingSourceRequirement: "继续当前目标",
      input
    });
  }

  private applyLocalLifecyclePhrases(
    goalEntries: GoalEntry[],
    source: string,
    catalog: DecisionContext["metricCatalog"]
  ): void {
    const byMetric = new Map<string, AgentGoal>();
    for (const entry of goalEntries) {
      if (isTerminal(entry.goal) || !entry.descriptor) continue;
      if (!byMetric.has(entry.descriptor.metricId)) byMetric.set(entry.descriptor.metricId, entry.goal);
    }
    for (const clause of clauses(source)) {
      const hasSuspend = suspendPhrases.some((phrase) => clause.includes(phrase));
      const hasPriority = priorityPhrases.some((phrase) => clause.includes(phrase));
      if (!hasSuspend && !hasPriority) continue;
      for (const [metricId, goal] of byMetric) {
        const entry = metricCatalogEntry(catalog, metricId);
        const mentioned = entry ? entry.aliases.some((alias) => alias.length >= 2 && clause.includes(alias)) : false;
        if (!mentioned) continue;
        if (hasSuspend) {
          goal.status = "suspended";
          goal.priority = "secondary";
        }
        if (hasPriority) {
          goal.status = "active";
          goal.priority = "primary";
        }
      }
    }
  }

  private findCorrectionTarget(
    goalEntries: GoalEntry[],
    incoming: AgentSemanticDescriptor,
    source: string,
    context: DecisionContext
  ): GoalEntry | "ambiguous" | undefined {
    if (!correctionPattern.test(source)) return undefined;
    const candidates = goalEntries.filter((entry) => {
      if (isTerminal(entry.goal) || !entry.descriptor) return false;
      return entry.descriptor.metricId === incoming.metricId && semanticKey(entry.descriptor) !== semanticKey(incoming);
    });
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];
    const mentioned = candidates.filter((entry) =>
      entry.descriptor?.regionId && regionMentionedInSource(entry.descriptor.regionId, source, context)
    );
    if (mentioned.length === 1) return mentioned[0];
    return "ambiguous";
  }

  private mergeConstraints(
    existing: AgentConstraint[],
    intent: DecisionIntent,
    sourceRequirement: string,
    sourceTurnId: string
  ): AgentConstraint[] {
    const result: AgentConstraint[] = existing.map(clone);
    const specs = constraintSpecsFromIntent(intent);
    for (const spec of specs) {
      const id = constraintId(this.deps.sessionId, spec.identity);
      const prior = result.find((constraint) => constraint.constraintId === id);
      if (prior?.status === "active") continue;
      if (spec.kind === "score_bound") {
        for (const constraint of result) {
          if (constraint.kind === "score_bound" && constraint.status === "active") {
            constraint.status = "superseded";
          }
        }
      }
      if (prior) {
        prior.status = "active";
        continue;
      }
      result.push({
        constraintId: id,
        kind: spec.kind,
        sourceMeaning: spec.sourceMeaning,
        status: "active",
        provenance: { createdInTurnId: sourceTurnId }
      });
    }
    for (const releaseId of detectConstraintReleases(sourceRequirement, this.deps.sessionId, result)) {
      const target = result.find((constraint) => constraint.constraintId === releaseId && constraint.status === "active");
      if (target) target.status = "cancelled";
    }
    return result;
  }

  private project(goalEntries: GoalEntry[], grounded: GroundedGoalSet): void {
    const allGrounded = [...grounded.primaryGoals, ...grounded.secondaryGoals];
    for (const entry of goalEntries) {
      if (isTerminal(entry.goal)) continue;
      const descriptor = entry.descriptor;
      if (!descriptor) continue;
      const coverage = grounded.planningCoverage.find((item) =>
        item.metricId === descriptor.metricId
        && item.scope === descriptor.scope
        && (item.regionId ?? null) === descriptor.regionId
      );
      entry.goal.coverage = coverage;
      entry.goal.groundedGoal = coverage
        ? allGrounded.find((goal) => goal.goalId === coverage.goalId)
        : undefined;
    }
  }

  private deriveStatuses(goalEntries: GoalEntry[], context: DecisionContext): void {
    for (const entry of goalEntries) {
      const goal = entry.goal;
      if (goal.status === "cancelled" || goal.status === "superseded" || goal.status === "suspended") continue;
      if (!goal.coverage) {
        goal.status = "active";
        continue;
      }
      if (goal.coverage.support === "drives-planning") {
        goal.status = deriveSatisfied(context, goal) ? "satisfied" : "active";
      } else {
        goal.status = "infeasible";
      }
    }
  }

  private async commit(args: {
    goalSetId: string;
    version: number;
    previousVersionId: string | undefined;
    transition: AgentTransitionKind;
    goalEntries: GoalEntry[];
    constraints: AgentConstraint[];
    constraintFacts: ConstraintFacts | undefined;
    groundingSourceRequirement?: string;
    input: GoalManagerTransitionInput;
  }): Promise<GoalManagerResult> {
    const { goalEntries, constraints, constraintFacts, input } = args;
    if (constraintFacts === undefined) {
      return rejected("invalid_transition", "Active AgentConstraint identity is malformed.");
    }
    const versionId = this.deps.createGoalSetVersionId();
    for (const entry of goalEntries) {
      if (entry.isNew) entry.goal.provenance.createdInVersion = versionId;
    }

    const nonTerminal = goalEntries.filter((entry) => !isTerminal(entry.goal) && entry.descriptor !== undefined);
    let groundedGoalSet: GroundedGoalSet | undefined;
    if (nonTerminal.length > 0) {
      const intent = materializeIntent(nonTerminal, constraintFacts);
      let grounded: GroundedGoalSet;
      try {
        grounded = await groundDecisionIntent({
          intent,
          context: input.context,
          sourceRequirement: args.groundingSourceRequirement ?? input.sourceRequirement
        });
      } catch (error) {
        if (error instanceof DecisionGoalGroundingError) {
          return rejected("grounding_failed", "Grounding failed.", error.issues);
        }
        throw error;
      }
      groundedGoalSet = grounded;
      analyzeDecisionFeasibility(input.context, grounded);
      this.project(goalEntries, grounded);
    }
    this.deriveStatuses(goalEntries, input.context);

    const version: AgentGoalSetVersion = {
      versionId,
      goalSetId: args.goalSetId,
      version: args.version,
      previousVersionId: args.previousVersionId,
      transition: args.transition,
      goals: goalEntries.map((entry) => entry.goal),
      constraints,
      sourceTurnId: input.proposal.sourceTurnId,
      baselineRevisionId: input.context.workingRevisionId,
      baselineFingerprint: input.contextFingerprint,
      groundedGoalSet,
      createdAt: this.deps.now()
    };
    // Grounding is asynchronous. The entry check alone cannot protect a late completion.
    if (input.isCurrent && !input.isCurrent()) return rejected("baseline_mismatch", "The request is no longer current.");
    if (input.expectedCurrentVersionId !== this.current?.versionId) return rejected("cas_mismatch", "The active goals changed during grounding.");
    this.current = version;
    return { status: "committed", version: clone(version) };
  }
}
