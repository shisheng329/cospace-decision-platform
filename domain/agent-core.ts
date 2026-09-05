import type { ZodType } from "zod";
import type { DecisionPlanningCoverage, GroundedDecisionGoal, GroundedGoalSet } from "@/domain/decision";

// P3 T1: Agent Core domain contracts are type-only. No runtime logic, no zod
// runtime import, no allocation/resolver/validation implementation (T2+).

export type AgentToolSchema<T = unknown> = ZodType<T>;

export type AgentToolPort<TInput = unknown, TOutput = unknown> = {
  name: string;
  description: string;
  inputSchema: AgentToolSchema<TInput>;
  outputSchema: AgentToolSchema<TOutput>;
};

export type AgentGoalStatus =
  | "active"
  | "satisfied"
  | "infeasible"
  | "suspended"
  | "cancelled"
  | "superseded";

// agentGoalId and semanticKey are independent: identity is stable across
// priority/status/coverage/feasibility changes; semanticKey is comparison-only.
export type AgentGoal = {
  agentGoalId: string;
  semanticKey: string;
  sourceMeaning: string;
  priority: "primary" | "secondary";
  status: AgentGoalStatus;
  parentAgentGoalId?: string;
  dependsOnAgentGoalIds: string[];
  provenance: { createdInTurnId: string; createdInVersion: string };
  supersedes?: { previousAgentGoalId: string; reason: string; sourceTurnId: string };
  groundedGoal?: GroundedDecisionGoal;
  coverage?: DecisionPlanningCoverage;
};

export type AgentConstraint = {
  constraintId: string;
  kind: "protected_object" | "forbidden_operation" | "score_bound" | "explicit";
  sourceMeaning: string;
  status: "active" | "superseded" | "cancelled";
  provenance: { createdInTurnId: string };
};

export type AgentTransitionKind =
  | "new"
  | "refine"
  | "continue"
  | "cancel"
  | "system_revalidate";

// versionId is the single canonical identity for Candidate provenance and event
// logs. Callers must not reconstruct identity from goalSetId + version.
export type AgentGoalSetVersion = {
  versionId: string;
  goalSetId: string;
  version: number;
  previousVersionId?: string;
  transition: AgentTransitionKind;
  goals: AgentGoal[];
  constraints: AgentConstraint[];
  sourceTurnId: string;
  baselineRevisionId: string;
  baselineFingerprint: string;
  groundedGoalSet?: GroundedGoalSet;
  createdAt: string;
};

export type AgentTransitionProposal = {
  transition: AgentTransitionKind;
  sourceTurnId: string;
  baselineRevisionId: string;
  baselineFingerprint: string;
};

// Derived-state only; not persisted on CandidateLayout, no resolver in T1.
export type CandidateGoalProvenanceState =
  | "aligned"
  | "unresolved"
  | "unknown"
  | "different";

export type WorkingMemoryKind =
  | "referent"
  | "constraint"
  | "goal_reference"
  | "planning_outcome"
  | "candidate_reference"
  | "pending_clarification";

export type WorkingMemorySource =
  | "user"
  | "provider_interpretation"
  | "local_engine"
  | "repository";

export type WorkingMemoryStatus =
  | "active"
  | "stale"
  | "superseded"
  | "cleared";

// Type-only memory contract. WorkingMemoryStore and invalidation/consume
// behavior remain T3; no runtime implementation is introduced in T2.
export type WorkingMemoryItem = {
  memoryId: string;
  kind: WorkingMemoryKind;
  scope: "turn" | "session";
  value: unknown;
  provenance: {
    source: WorkingMemorySource;
    turnId?: string;
    operationId?: string;
  };
  observedRevisionId?: string;
  observedFingerprint?: string;
  status: WorkingMemoryStatus;
  invalidationRule: string;
  createdAt: string;
  expiresAt?: string;
};

export type AgentSession = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
  status: "active" | "closed";
  closedReason?: "scope_change" | "explicit" | "refresh";
  lastTurnId?: string;
  createdAt: string;
  closedAt?: string;
};

export type AgentOperation = {
  operationId: string;
  turnId: string;
  toolName: string;
  toolInputDigest: string;
  outcome: "domain_outcome" | "runtime_failure";
  runtimeFailureKey?: string;
  startedAt: string;
  finishedAt: string;
};

export type AgentTurn = {
  turnId: string;
  sessionId: string;
  userMessage: string;
  observedRevisionId: string;
  observedFingerprint: string;
  transition?: AgentTransitionProposal;
  goalSetVersionBefore?: string;
  goalSetVersionAfter?: string;
  operations: AgentOperation[];
  outcome: "answer" | "clarification" | "proposal" | "candidate" | "failure";
};
