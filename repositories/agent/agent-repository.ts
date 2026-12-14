import type {
  AgentConstraint,
  AgentGoalStatus,
  AgentSession,
  AgentTransitionKind,
  WorkingMemorySource,
  WorkingMemoryStatus
} from "@/domain/agent-core";

// ============================================================================
// Repository-local bounded record types. These are NOT domain contracts; the
// domain stays in domain/agent-core.ts. Only Agent-owned identity/metadata and
// references to formal business objects may cross this boundary.
// ============================================================================

export type AgentRepositoryScope = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
};

export type AgentGoalRepositoryRecord = {
  agentGoalId: string;
  semanticKey: string;
  priority: "primary" | "secondary";
  status: AgentGoalStatus;
  parentAgentGoalId?: string;
  dependsOnAgentGoalIds: string[];
  provenance: {
    createdInTurnId: string;
    createdInVersion: string;
  };
  supersedes?: {
    previousAgentGoalId: string;
    reasonCode: "semantic_replacement";
    sourceTurnId: string;
  };
};

export type AgentConstraintRepositoryRecord = {
  constraintId: string;
  kind: AgentConstraint["kind"];
  status: "active" | "superseded" | "cancelled";
  provenance: {
    createdInTurnId: string;
  };
};

export type AgentGoalSetRepositoryRecord = {
  versionId: string;
  goalSetId: string;
  version: number;
  previousVersionId?: string;
  transition: AgentTransitionKind;
  goals: AgentGoalRepositoryRecord[];
  constraints: AgentConstraintRepositoryRecord[];
  sourceTurnId: string;
  baselineRevisionId: string;
  baselineFingerprint: string;
  createdAt: string;
};

export type AgentMemoryRepositoryValue =
  | { kind: "referent"; value: { referenceKind: "placement" | "space_unit_type"; stableId: string; displayCode?: string } }
  | { kind: "constraint"; value: { goalSetVersionId: string } }
  | { kind: "goal_reference"; value: { goalSetVersionId: string } }
  | { kind: "planning_outcome"; value: { feasible: boolean } }
  | { kind: "candidate_reference"; value: { candidateId: string; generatedAgainstGoalSetVersionId?: string } }
  | { kind: "pending_clarification"; value: { missingField: string } };

export type AgentMemoryRepositoryRecord = {
  memoryId: string;
  scope: "turn" | "session";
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
} & AgentMemoryRepositoryValue;

export interface AgentRepositoryPort {
  saveSession(scope: AgentRepositoryScope, session: AgentSession): void;
  loadSession(scope: AgentRepositoryScope): AgentSession | undefined;
  saveGoalSet(scope: AgentRepositoryScope, record: AgentGoalSetRepositoryRecord): void;
  loadGoalSet(scope: AgentRepositoryScope): AgentGoalSetRepositoryRecord | undefined;
  saveMemory(scope: AgentRepositoryScope, records: AgentMemoryRepositoryRecord[]): void;
  loadMemory(scope: AgentRepositoryScope): AgentMemoryRepositoryRecord[] | undefined;
}

// ============================================================================
// Runtime exact-shape validation. TypeScript types are not the privacy
// boundary; every save fails closed on an invalid shape and performs no write.
// ============================================================================

export class AgentRepositoryValidationError extends Error {
  readonly code = "AGENT_REPOSITORY_VALIDATION" as const;

  constructor(readonly path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "AgentRepositoryValidationError";
  }
}

const GOAL_STATUSES: readonly AgentGoalStatus[] = ["active", "satisfied", "infeasible", "suspended", "cancelled", "superseded"];
const TRANSITION_KINDS: readonly AgentTransitionKind[] = ["new", "refine", "continue", "cancel", "system_revalidate"];
const CONSTRAINT_KINDS: readonly AgentConstraint["kind"][] = ["protected_object", "forbidden_operation", "score_bound", "explicit"];
const CONSTRAINT_STATUSES = ["active", "superseded", "cancelled"] as const;
const MEMORY_SOURCES: readonly WorkingMemorySource[] = ["user", "provider_interpretation", "local_engine", "repository"];
const MEMORY_STATUSES: readonly WorkingMemoryStatus[] = ["active", "stale", "superseded", "cleared"];
const SESSION_STATUSES = ["active", "closed"] as const;
const SESSION_CLOSED_REASONS = ["scope_change", "explicit", "refresh"] as const;
const MEMORY_KINDS = ["referent", "constraint", "goal_reference", "planning_outcome", "candidate_reference", "pending_clarification"] as const;
const REFERENCE_KINDS = ["placement", "space_unit_type"] as const;
const PRIORITIES = ["primary", "secondary"] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

function isDataField(value: object, key: PropertyKey) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor?.enumerable && "value" in descriptor;
}

function assertDenseArray(value: unknown, path: string): asserts value is unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype
    || Reflect.ownKeys(value).length !== value.length + 1) {
    throw new AgentRepositoryValidationError(path, "expected a dense array without extra fields");
  }
  for (let index = 0; index < value.length; index++) {
    if (!isDataField(value, index)) throw new AgentRepositoryValidationError(path, "missing or invalid array element");
  }
}

function assertRecord(value: unknown, path: string): asserts value is Record<string, unknown> {
  if (!isPlainRecord(value)) throw new AgentRepositoryValidationError(path, "expected a plain object");
}

function assertExactKeys(value: Record<string, unknown>, path: string, required: readonly string[], optional: readonly string[] = []): void {
  const allowed = new Set([...required, ...optional]);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !isDataField(value, key)) throw new AgentRepositoryValidationError(path, "expected own data fields");
    if (!allowed.has(key)) throw new AgentRepositoryValidationError(path, `unexpected key "${key}"`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) throw new AgentRepositoryValidationError(path, `missing required key "${key}"`);
  }
}

function reqString(value: Record<string, unknown>, key: string, path: string): string {
  const field = value[key];
  if (typeof field !== "string" || field.length === 0) throw new AgentRepositoryValidationError(path, `"${key}" must be a non-empty string`);
  return field;
}

function optString(value: Record<string, unknown>, key: string, path: string): string | undefined {
  if (!(key in value)) return undefined;
  const field = value[key];
  if (field === undefined) return undefined;
  if (typeof field !== "string" || field.length === 0) throw new AgentRepositoryValidationError(path, `"${key}" must be a non-empty string when present`);
  return field;
}

function reqEnum<T extends string>(value: Record<string, unknown>, key: string, path: string, allowed: readonly T[]): T {
  const field = value[key];
  if (!allowed.includes(field as T)) throw new AgentRepositoryValidationError(path, `"${key}" is not a valid value`);
  return field as T;
}

function optEnum<T extends string>(value: Record<string, unknown>, key: string, path: string, allowed: readonly T[]): T | undefined {
  if (!(key in value) || value[key] === undefined) return undefined;
  const field = value[key];
  if (!allowed.includes(field as T)) throw new AgentRepositoryValidationError(path, `"${key}" is not a valid value`);
  return field as T;
}

function reqBoolean(value: Record<string, unknown>, key: string, path: string): boolean {
  const field = value[key];
  if (typeof field !== "boolean") throw new AgentRepositoryValidationError(path, `"${key}" must be a boolean`);
  return field;
}

function reqInteger(value: Record<string, unknown>, key: string, path: string): number {
  const field = value[key];
  if (typeof field !== "number" || !Number.isInteger(field)) throw new AgentRepositoryValidationError(path, `"${key}" must be an integer`);
  return field;
}

function reqStringArray(value: Record<string, unknown>, key: string, path: string): string[] {
  const field = value[key];
  assertDenseArray(field, `${path}.${key}`);
  if (field.some((item) => typeof item !== "string" || item.length === 0)) {
    throw new AgentRepositoryValidationError(path, `"${key}" must be an array of non-empty strings`);
  }
  return [...field] as string[];
}

function assertScope(value: unknown, path: string): asserts value is AgentRepositoryScope {
  assertRecord(value, path);
  assertExactKeys(value, path, ["sessionId", "actorId", "projectId"], ["designId"]);
  reqString(value, "sessionId", path);
  reqString(value, "actorId", path);
  reqString(value, "projectId", path);
  optString(value, "designId", path);
}

function scopeKey(scope: AgentRepositoryScope): string {
  return JSON.stringify([scope.sessionId, scope.actorId, scope.projectId, scope.designId ?? null]);
}

function validateSession(value: unknown, path: string): asserts value is AgentSession {
  assertRecord(value, path);
  assertExactKeys(value, path, ["sessionId", "actorId", "projectId", "status", "createdAt"], ["designId", "closedReason", "lastTurnId", "closedAt"]);
  reqString(value, "sessionId", path);
  reqString(value, "actorId", path);
  reqString(value, "projectId", path);
  optString(value, "designId", path);
  reqEnum(value, "status", path, SESSION_STATUSES);
  optEnum(value, "closedReason", path, SESSION_CLOSED_REASONS);
  optString(value, "lastTurnId", path);
  reqString(value, "createdAt", path);
  optString(value, "closedAt", path);
}

function validateGoal(value: unknown, path: string): asserts value is AgentGoalRepositoryRecord {
  assertRecord(value, path);
  assertExactKeys(value, path, ["agentGoalId", "semanticKey", "priority", "status", "dependsOnAgentGoalIds", "provenance"], ["parentAgentGoalId", "supersedes"]);
  reqString(value, "agentGoalId", path);
  reqString(value, "semanticKey", path);
  reqEnum(value, "priority", path, PRIORITIES);
  reqEnum(value, "status", path, GOAL_STATUSES);
  optString(value, "parentAgentGoalId", path);
  reqStringArray(value, "dependsOnAgentGoalIds", path);

  const provenance = value.provenance;
  assertRecord(provenance, `${path}.provenance`);
  assertExactKeys(provenance, `${path}.provenance`, ["createdInTurnId", "createdInVersion"]);
  reqString(provenance, "createdInTurnId", `${path}.provenance`);
  reqString(provenance, "createdInVersion", `${path}.provenance`);

  if ("supersedes" in value && value.supersedes !== undefined) {
    const supersedes = value.supersedes;
    assertRecord(supersedes, `${path}.supersedes`);
    assertExactKeys(supersedes, `${path}.supersedes`, ["previousAgentGoalId", "reasonCode", "sourceTurnId"]);
    reqString(supersedes, "previousAgentGoalId", `${path}.supersedes`);
    reqEnum(supersedes, "reasonCode", `${path}.supersedes`, ["semantic_replacement"]);
    reqString(supersedes, "sourceTurnId", `${path}.supersedes`);
  }
}

function validateConstraint(value: unknown, path: string): asserts value is AgentConstraintRepositoryRecord {
  assertRecord(value, path);
  assertExactKeys(value, path, ["constraintId", "kind", "status", "provenance"]);
  reqString(value, "constraintId", path);
  reqEnum(value, "kind", path, CONSTRAINT_KINDS);
  reqEnum(value, "status", path, CONSTRAINT_STATUSES);

  const provenance = value.provenance;
  assertRecord(provenance, `${path}.provenance`);
  assertExactKeys(provenance, `${path}.provenance`, ["createdInTurnId"]);
  reqString(provenance, "createdInTurnId", `${path}.provenance`);
}

function validateGoalSet(value: unknown, path: string): asserts value is AgentGoalSetRepositoryRecord {
  assertRecord(value, path);
  assertExactKeys(value, path, ["versionId", "goalSetId", "version", "transition", "goals", "constraints", "sourceTurnId", "baselineRevisionId", "baselineFingerprint", "createdAt"], ["previousVersionId"]);
  reqString(value, "versionId", path);
  reqString(value, "goalSetId", path);
  reqInteger(value, "version", path);
  reqEnum(value, "transition", path, TRANSITION_KINDS);
  reqString(value, "sourceTurnId", path);
  reqString(value, "baselineRevisionId", path);
  reqString(value, "baselineFingerprint", path);
  reqString(value, "createdAt", path);
  optString(value, "previousVersionId", path);

  const goals = value.goals;
  assertDenseArray(goals, `${path}.goals`);
  goals.forEach((goal, index) => validateGoal(goal, `${path}.goals[${index}]`));

  const constraints = value.constraints;
  assertDenseArray(constraints, `${path}.constraints`);
  constraints.forEach((constraint, index) => validateConstraint(constraint, `${path}.constraints[${index}]`));
}

function validateMemoryRecord(value: unknown, path: string): asserts value is AgentMemoryRepositoryRecord {
  assertRecord(value, path);
  assertExactKeys(value, path, ["memoryId", "scope", "provenance", "status", "invalidationRule", "createdAt", "kind", "value"], ["observedRevisionId", "observedFingerprint", "expiresAt"]);
  reqString(value, "memoryId", path);
  reqEnum(value, "scope", path, ["turn", "session"]);
  reqEnum(value, "status", path, MEMORY_STATUSES);
  reqString(value, "invalidationRule", path);
  reqString(value, "createdAt", path);
  optString(value, "observedRevisionId", path);
  optString(value, "observedFingerprint", path);
  optString(value, "expiresAt", path);

  const provenance = value.provenance;
  assertRecord(provenance, `${path}.provenance`);
  assertExactKeys(provenance, `${path}.provenance`, ["source"], ["turnId", "operationId"]);
  reqEnum(provenance, "source", `${path}.provenance`, MEMORY_SOURCES);
  optString(provenance, "turnId", `${path}.provenance`);
  optString(provenance, "operationId", `${path}.provenance`);

  const kind = reqEnum(value, "kind", path, MEMORY_KINDS);
  const valueField = value.value;
  assertRecord(valueField, `${path}.value`);

  switch (kind) {
    case "referent": {
      assertExactKeys(valueField, `${path}.value`, ["referenceKind", "stableId"], ["displayCode"]);
      reqEnum(valueField, "referenceKind", `${path}.value`, REFERENCE_KINDS);
      reqString(valueField, "stableId", `${path}.value`);
      optString(valueField, "displayCode", `${path}.value`);
      break;
    }
    case "constraint":
    case "goal_reference": {
      assertExactKeys(valueField, `${path}.value`, ["goalSetVersionId"]);
      reqString(valueField, "goalSetVersionId", `${path}.value`);
      break;
    }
    case "planning_outcome": {
      assertExactKeys(valueField, `${path}.value`, ["feasible"]);
      reqBoolean(valueField, "feasible", `${path}.value`);
      break;
    }
    case "candidate_reference": {
      assertExactKeys(valueField, `${path}.value`, ["candidateId"], ["generatedAgainstGoalSetVersionId"]);
      reqString(valueField, "candidateId", `${path}.value`);
      optString(valueField, "generatedAgainstGoalSetVersionId", `${path}.value`);
      break;
    }
    case "pending_clarification": {
      assertExactKeys(valueField, `${path}.value`, ["missingField"]);
      reqString(valueField, "missingField", `${path}.value`);
      break;
    }
  }
}

export function boundedMemoryRecord(value: unknown): AgentMemoryRepositoryRecord {
  validateMemoryRecord(value, "memory");
  return value;
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

// ============================================================================
// Session-only in-memory adapter.
// ============================================================================

export class InMemoryAgentRepository implements AgentRepositoryPort {
  private readonly sessions = new Map<string, AgentSession>();
  private readonly goalSets = new Map<string, AgentGoalSetRepositoryRecord>();
  private readonly memory = new Map<string, AgentMemoryRepositoryRecord[]>();

  saveSession(scope: AgentRepositoryScope, session: AgentSession): void {
    assertScope(scope, "scope");
    validateSession(session, "session");
    if (
      session.sessionId !== scope.sessionId
      || session.actorId !== scope.actorId
      || session.projectId !== scope.projectId
      || session.designId !== scope.designId
    ) {
      throw new AgentRepositoryValidationError("session", "session identity does not match scope");
    }
    this.sessions.set(scopeKey(scope), deepClone(session));
  }

  loadSession(scope: AgentRepositoryScope): AgentSession | undefined {
    assertScope(scope, "scope");
    const stored = this.sessions.get(scopeKey(scope));
    return stored ? deepClone(stored) : undefined;
  }

  saveGoalSet(scope: AgentRepositoryScope, record: AgentGoalSetRepositoryRecord): void {
    assertScope(scope, "scope");
    validateGoalSet(record, "goalSet");
    this.goalSets.set(scopeKey(scope), deepClone(record));
  }

  loadGoalSet(scope: AgentRepositoryScope): AgentGoalSetRepositoryRecord | undefined {
    assertScope(scope, "scope");
    const stored = this.goalSets.get(scopeKey(scope));
    return stored ? deepClone(stored) : undefined;
  }

  saveMemory(scope: AgentRepositoryScope, records: AgentMemoryRepositoryRecord[]): void {
    assertScope(scope, "scope");
    assertDenseArray(records, "memory");
    // Validate the ENTIRE array before mutating state: a single invalid record
    // rejects the whole save with no partial write.
    records.forEach((record, index) => validateMemoryRecord(record, `memory[${index}]`));
    this.memory.set(scopeKey(scope), deepClone(records));
  }

  loadMemory(scope: AgentRepositoryScope): AgentMemoryRepositoryRecord[] | undefined {
    assertScope(scope, "scope");
    const stored = this.memory.get(scopeKey(scope));
    return stored ? deepClone(stored) : undefined;
  }
}
