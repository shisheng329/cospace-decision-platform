import type {
  WorkingMemoryItem,
  WorkingMemoryKind,
  WorkingMemorySource,
  WorkingMemoryStatus
} from "@/domain/agent-core";

export type WorkingMemoryDeps = {
  sessionId: string;
  now: () => string;
  createMemoryId: () => string;
};

export type WorkingMemoryAddInput = {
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
  invalidationRule?: string;
  expiresAt?: string;
};

export type WorkingMemoryAuthoritativeContext = {
  revisionId: string;
  fingerprint: string;
  displayCodes: readonly string[];
  currentGoalSetVersionId?: string;
  candidateStates?: Readonly<Record<string, "pending" | "terminal">>;
  replacedCandidateIds?: readonly string[];
};

export type ClarificationConsumeOutcome = "resolved" | "unrelated" | "superseded";

export type ClarificationConsumeResult = {
  memoryId: string;
  outcome: ClarificationConsumeOutcome;
  status: WorkingMemoryStatus;
};

export class WorkingMemoryPrivacyError extends Error {
  readonly code = "WORKING_MEMORY_PRIVACY" as const;

  constructor() {
    super("WorkingMemory value contains forbidden full-object or secret fields.");
    this.name = "WorkingMemoryPrivacyError";
  }
}

export function defaultWorkingMemoryDeps(sessionId: string): WorkingMemoryDeps {
  return {
    sessionId,
    now: () => new Date().toISOString(),
    createMemoryId: () =>
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  };
}

const DEFAULT_INVALIDATION_RULE: Record<WorkingMemoryKind, string> = {
  referent: "stale when the displayCode no longer exists in the authoritative context",
  constraint: "superseded when the owning GoalSetVersion changes",
  goal_reference: "superseded when the referenced GoalSetVersion changes",
  planning_outcome: "stale when the authoritative layout/context fingerprint changes",
  candidate_reference: "stale when the candidate is terminal; superseded when replaced",
  pending_clarification: "D4 consume protocol"
};

// Key-based structural guard. Values must stay minimal task-owned records or
// references; any known secret/full-object key at any nesting depth is rejected.
const FORBIDDEN_VALUE_KEYS = new Set([
  "apikey",
  "authorization",
  "prompt",
  "rawmodeloutput",
  "decisioncontext",
  "candidatesnapshot",
  "repositoryenvelope",
  "secret",
  "token",
  "password"
]);

function containsForbiddenKeys(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(containsForbiddenKeys);
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_VALUE_KEYS.has(key.toLowerCase())) return true;
    if (containsForbiddenKeys(child)) return true;
  }
  return false;
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) result[key] = cloneValue(child);
    return result;
  }
  return value;
}

function copyItem(item: WorkingMemoryItem): WorkingMemoryItem {
  return {
    ...item,
    value: cloneValue(item.value),
    provenance: { ...item.provenance }
  };
}

function readStringField(value: unknown, key: string): string | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const field = (value as Record<string, unknown>)[key];
    return typeof field === "string" ? field : undefined;
  }
  return undefined;
}

function deriveKindInvalidation(
  item: WorkingMemoryItem,
  context: WorkingMemoryAuthoritativeContext
): "stale" | "superseded" | undefined {
  switch (item.kind) {
    case "referent": {
      const displayCode = readStringField(item.value, "displayCode");
      if (displayCode !== undefined && !context.displayCodes.includes(displayCode)) return "stale";
      return undefined;
    }
    case "constraint":
    case "goal_reference": {
      const versionId = readStringField(item.value, "goalSetVersionId");
      if (versionId !== undefined && context.currentGoalSetVersionId !== undefined
        && versionId !== context.currentGoalSetVersionId) {
        return "superseded";
      }
      return undefined;
    }
    case "planning_outcome": {
      const fingerprintChanged = item.observedFingerprint !== undefined
        && item.observedFingerprint !== context.fingerprint;
      const revisionChanged = item.observedRevisionId !== undefined
        && item.observedRevisionId !== context.revisionId;
      if (fingerprintChanged || revisionChanged) return "stale";
      return undefined;
    }
    case "candidate_reference": {
      const candidateId = readStringField(item.value, "candidateId");
      if (candidateId === undefined) return undefined;
      if (context.replacedCandidateIds?.includes(candidateId)) return "superseded";
      if (context.candidateStates?.[candidateId] === "terminal") return "stale";
      return undefined;
    }
    case "pending_clarification":
      return undefined;
  }
}

/**
 * Session-only owner of WorkingMemoryItem lifecycle. The store receives
 * authoritative facts from callers and only updates memory status; it never
 * calls the Provider/Planner/GoalManager or mutates Candidates, layout, or the
 * Repository.
 */
export class WorkingMemoryStore {
  readonly sessionId: string;

  private readonly items = new Map<string, WorkingMemoryItem>();

  constructor(private readonly deps: WorkingMemoryDeps) {
    this.sessionId = deps.sessionId;
  }

  add(input: WorkingMemoryAddInput): WorkingMemoryItem {
    if (containsForbiddenKeys(input.value)) throw new WorkingMemoryPrivacyError();
    const item: WorkingMemoryItem = {
      memoryId: this.deps.createMemoryId(),
      kind: input.kind,
      scope: input.scope,
      value: cloneValue(input.value),
      provenance: { ...input.provenance },
      observedRevisionId: input.observedRevisionId,
      observedFingerprint: input.observedFingerprint,
      status: "active",
      invalidationRule: input.invalidationRule ?? DEFAULT_INVALIDATION_RULE[input.kind],
      createdAt: this.deps.now(),
      expiresAt: input.expiresAt
    };
    this.items.set(item.memoryId, item);
    return copyItem(item);
  }

  get(memoryId: string): WorkingMemoryItem | undefined {
    const item = this.items.get(memoryId);
    return item ? copyItem(item) : undefined;
  }

  list(): WorkingMemoryItem[] {
    return [...this.items.values()].map(copyItem);
  }

  listActive(): WorkingMemoryItem[] {
    return [...this.items.values()].filter((item) => item.status === "active").map(copyItem);
  }

  invalidate(memoryId: string, status: "stale" | "superseded" | "cleared"): WorkingMemoryItem | undefined {
    const item = this.items.get(memoryId);
    if (!item) return undefined;
    if (item.status === status) return copyItem(item);
    // Forward-only: terminal states never move, and generic invalidation never
    // resurrects an item back to active.
    if (item.status === "superseded" || item.status === "cleared") return copyItem(item);
    item.status = status;
    return copyItem(item);
  }

  reactivateReferent(memoryId: string): WorkingMemoryItem | undefined {
    const item = this.items.get(memoryId);
    if (!item || item.kind !== "referent" || item.status !== "stale") return item ? copyItem(item) : undefined;
    item.status = "active";
    return copyItem(item);
  }

  consume(memoryId: string, outcome: ClarificationConsumeOutcome): ClarificationConsumeResult | undefined {
    const item = this.items.get(memoryId);
    if (!item || item.kind !== "pending_clarification") return undefined;
    if (outcome === "unrelated") {
      return { memoryId, outcome, status: item.status };
    }
    if (outcome === "resolved") {
      if (item.status === "active") item.status = "cleared";
      return { memoryId, outcome, status: item.status };
    }
    // superseded
    if (item.status === "active") item.status = "superseded";
    return { memoryId, outcome, status: item.status };
  }

  revalidate(context: WorkingMemoryAuthoritativeContext): void {
    for (const item of this.items.values()) {
      if (item.status !== "active") continue;
      if (item.expiresAt !== undefined && this.deps.now() > item.expiresAt) {
        item.status = "stale";
        continue;
      }
      const target = deriveKindInvalidation(item, context);
      if (target) item.status = target;
    }
  }
}
