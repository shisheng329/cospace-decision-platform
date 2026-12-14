import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentSession } from "@/domain/agent-core";
import {
  AgentRepositoryValidationError,
  InMemoryAgentRepository,
  type AgentConstraintRepositoryRecord,
  type AgentGoalRepositoryRecord,
  type AgentGoalSetRepositoryRecord,
  type AgentMemoryRepositoryRecord,
  type AgentRepositoryScope
} from "@/repositories/agent/agent-repository";

function scope(overrides: Partial<AgentRepositoryScope> = {}): AgentRepositoryScope {
  return { sessionId: "s1", actorId: "a1", projectId: "p1", designId: "d1", ...overrides };
}

function session(overrides: Partial<AgentSession> = {}): AgentSession {
  return { sessionId: "s1", actorId: "a1", projectId: "p1", designId: "d1", status: "active", createdAt: "t0", ...overrides };
}

function goalRecord(overrides: Partial<AgentGoalRepositoryRecord> = {}): AgentGoalRepositoryRecord {
  return {
    agentGoalId: "g1",
    semanticKey: "metric:m:increase:global",
    priority: "primary",
    status: "active",
    dependsOnAgentGoalIds: [],
    provenance: { createdInTurnId: "turn-1", createdInVersion: "v1" },
    ...overrides
  };
}

function constraintRecord(overrides: Partial<AgentConstraintRepositoryRecord> = {}): AgentConstraintRepositoryRecord {
  return {
    constraintId: "c1",
    kind: "protected_object",
    status: "active",
    provenance: { createdInTurnId: "turn-1" },
    ...overrides
  };
}

function goalSetRecord(overrides: Partial<AgentGoalSetRepositoryRecord> = {}): AgentGoalSetRepositoryRecord {
  return {
    versionId: "v1",
    goalSetId: "gs1",
    version: 1,
    transition: "new",
    goals: [goalRecord()],
    constraints: [constraintRecord()],
    sourceTurnId: "turn-1",
    baselineRevisionId: "rev-1",
    baselineFingerprint: "fp-1",
    createdAt: "t0",
    ...overrides
  };
}

function memoryBase(overrides: Partial<Omit<AgentMemoryRepositoryRecord, "kind" | "value">> = {}) {
  return {
    memoryId: "m1",
    scope: "session" as const,
    provenance: { source: "local_engine" as const },
    status: "active" as const,
    invalidationRule: "rule",
    createdAt: "t0",
    ...overrides
  };
}

const referentMemory = () => ({ ...memoryBase(), kind: "referent" as const, value: { referenceKind: "placement" as const, stableId: "p1" } });
const constraintMemory = () => ({ ...memoryBase(), kind: "constraint" as const, value: { goalSetVersionId: "v1" } });
const goalReferenceMemory = () => ({ ...memoryBase(), kind: "goal_reference" as const, value: { goalSetVersionId: "v1" } });
const planningMemory = () => ({ ...memoryBase(), kind: "planning_outcome" as const, value: { feasible: true } });
const candidateMemory = () => ({ ...memoryBase(), kind: "candidate_reference" as const, value: { candidateId: "cand-1" } });
const clarificationMemory = () => ({ ...memoryBase(), kind: "pending_clarification" as const, value: { missingField: "region" } });

function referentStableId(record: AgentMemoryRepositoryRecord): string {
  if (record.kind !== "referent") throw new Error("expected referent memory");
  return record.value.stableId;
}

describe("InMemoryAgentRepository", () => {
  it("rejects sparse or decorated arrays without replacing valid state", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveMemory(scope(), [planningMemory()]);
    repo.saveGoalSet(scope(), goalSetRecord());
    for (const records of [new Array<AgentMemoryRepositoryRecord>(1), Object.assign([referentMemory()], { metadata: "unexpected" })]) {
      expect(() => repo.saveMemory(scope(), records)).toThrow(AgentRepositoryValidationError);
    }
    for (const record of [
      goalSetRecord({ goals: new Array<AgentGoalRepositoryRecord>(1) }),
      goalSetRecord({ constraints: Object.assign([], { metadata: "unexpected" }) }),
      goalSetRecord({ goals: [goalRecord({ dependsOnAgentGoalIds: new Array<string>(2) })] })
    ]) {
      expect(() => repo.saveGoalSet(scope(), record)).toThrow(AgentRepositoryValidationError);
    }
    expect(repo.loadMemory(scope())).toEqual([planningMemory()]);
    expect(repo.loadGoalSet(scope())).toEqual(goalSetRecord());
  });

  it("accepts only own data fields on plain records", () => {
    const repo = new InMemoryAgentRepository();
    const accessor = Object.defineProperty(session(), "actorId", { get: () => "a1" });
    const inherited = Object.setPrototypeOf(session(), { privateData: true });
    for (const record of [accessor, inherited, Object.assign(session(), { [Symbol()]: "unexpected" })]) {
      expect(() => repo.saveSession(scope(), record)).toThrow(AgentRepositoryValidationError);
    }
  });

  it("starts empty", () => {
    const repo = new InMemoryAgentRepository();
    expect(repo.loadSession(scope())).toBeUndefined();
    expect(repo.loadGoalSet(scope())).toBeUndefined();
    expect(repo.loadMemory(scope())).toBeUndefined();
  });

  it("round-trips a session", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveSession(scope(), session());
    expect(repo.loadSession(scope())).toEqual(session());
  });

  it.each([
    ["actor", { actorId: "other" }],
    ["session", { sessionId: "other" }],
    ["project", { projectId: "other" }],
    ["design", { designId: "other" }]
  ])("rejects a session whose %s identity mismatches scope", (_label, mismatch) => {
    const repo = new InMemoryAgentRepository();
    expect(() => repo.saveSession(scope(), session(mismatch))).toThrow(AgentRepositoryValidationError);
    expect(repo.loadSession(scope())).toBeUndefined();
  });

  it("rejects an undefined-vs-defined design mismatch", () => {
    const repo = new InMemoryAgentRepository();
    const scoped = scope({ designId: undefined });
    const withDesign = session({ designId: "d1" });
    expect(() => repo.saveSession(scoped, withDesign)).toThrow(AgentRepositoryValidationError);
  });

  it("preserves the previous stored session after a failed save", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveSession(scope(), session());
    expect(() => repo.saveSession(scope(), session({ actorId: "other" }))).toThrow(AgentRepositoryValidationError);
    expect(repo.loadSession(scope())).toEqual(session());
  });

  it("isolates records across every scope dimension", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveSession(scope(), session());

    expect(repo.loadSession(scope({ sessionId: "s2" }))).toBeUndefined();
    expect(repo.loadSession(scope({ actorId: "a2" }))).toBeUndefined();
    expect(repo.loadSession(scope({ projectId: "p2" }))).toBeUndefined();
    expect(repo.loadSession(scope({ designId: "d2" }))).toBeUndefined();

    // A mismatched scope write must not overwrite the original record.
    repo.saveSession(scope({ actorId: "a2" }), session({ actorId: "a2" }));
    expect(repo.loadSession(scope())).toEqual(session());
  });

  it("isolates GoalSet and Memory by the full four-dimensional scope", () => {
    const repo = new InMemoryAgentRepository();
    const scopeA = scope();
    const goalSetA = goalSetRecord({ versionId: "vA", goalSetId: "gsA" });
    const memoryA = [referentMemory()];
    repo.saveGoalSet(scopeA, goalSetA);
    repo.saveMemory(scopeA, memoryA);

    // Different actor: no cross-scope read, and its own write does not clobber A.
    const scopeBActor = scope({ actorId: "a2" });
    expect(repo.loadGoalSet(scopeBActor)).toBeUndefined();
    expect(repo.loadMemory(scopeBActor)).toBeUndefined();
    repo.saveGoalSet(scopeBActor, goalSetRecord({ versionId: "vB", goalSetId: "gsB" }));
    repo.saveMemory(scopeBActor, [constraintMemory()]);
    expect(repo.loadGoalSet(scopeA)).toEqual(goalSetA);
    expect(repo.loadMemory(scopeA)).toEqual(memoryA);

    // Different design: same isolation.
    const scopeBDesign = scope({ designId: "d2" });
    expect(repo.loadGoalSet(scopeBDesign)).toBeUndefined();
    expect(repo.loadMemory(scopeBDesign)).toBeUndefined();
    repo.saveGoalSet(scopeBDesign, goalSetRecord({ versionId: "vC", goalSetId: "gsC" }));
    repo.saveMemory(scopeBDesign, [goalReferenceMemory()]);
    expect(repo.loadGoalSet(scopeA)).toEqual(goalSetA);
    expect(repo.loadMemory(scopeA)).toEqual(memoryA);
  });

  it("round-trips a GoalSet preserving canonical versionId verbatim", () => {
    const repo = new InMemoryAgentRepository();
    const record = goalSetRecord({ versionId: "v-exact", previousVersionId: "v0" });
    repo.saveGoalSet(scope(), record);
    const loaded = repo.loadGoalSet(scope())!;
    expect(loaded.versionId).toBe("v-exact");
    expect(loaded.previousVersionId).toBe("v0");
    expect(loaded.goalSetId).toBe("gs1");
    expect(loaded.baselineRevisionId).toBe("rev-1");
    expect(loaded.baselineFingerprint).toBe("fp-1");
    expect(loaded.goals[0].agentGoalId).toBe("g1");
    expect(loaded.goals[0].dependsOnAgentGoalIds).toEqual([]);
    expect(loaded.constraints[0].constraintId).toBe("c1");
  });

  it("rejects GoalSet runtime-bypass records with prohibited fields", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveGoalSet(scope(), goalSetRecord());

    const bypasses: Array<Record<string, unknown>> = [
      { ...goalSetRecord(), groundedGoalSet: { anything: true } },
      { ...goalSetRecord(), goals: [{ ...goalRecord(), sourceMeaning: "user text" }] },
      { ...goalSetRecord(), goals: [{ ...goalRecord(), groundedGoal: { goalId: "x" } }] },
      { ...goalSetRecord(), goals: [{ ...goalRecord(), coverage: { anything: true } }] },
      { ...goalSetRecord(), constraints: [{ ...constraintRecord(), sourceMeaning: "protect A3" }] },
      { ...goalSetRecord(), goals: [{ ...goalRecord(), supersedes: { previousAgentGoalId: "g0", reason: "semantic replacement", sourceTurnId: "t" } }] },
      { ...goalSetRecord(), payload: { arbitrary: true } },
      { ...goalSetRecord(), goals: [{ ...goalRecord(), prompt: "full prompt" }] },
      { ...goalSetRecord(), goals: [{ ...goalRecord(), status: "not-a-status" }] }
    ];

    for (const bypass of bypasses) {
      expect(() => repo.saveGoalSet(scope(), bypass as unknown as AgentGoalSetRepositoryRecord)).toThrow(AgentRepositoryValidationError);
    }

    // Failed saves must not overwrite the prior valid record.
    expect(repo.loadGoalSet(scope())).toEqual(goalSetRecord());
  });

  it("round-trips all six memory kinds", () => {
    const repo = new InMemoryAgentRepository();
    const records = [
      referentMemory(),
      constraintMemory(),
      goalReferenceMemory(),
      planningMemory(),
      candidateMemory(),
      clarificationMemory()
    ];
    repo.saveMemory(scope(), records);
    expect(repo.loadMemory(scope())).toEqual(records);
  });

  it("accepts planning_outcome with only feasible and rejects the misnamed goalSetVersionId", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveMemory(scope(), [planningMemory()]);
    expect(repo.loadMemory(scope())![0].value).toEqual({ feasible: true });

    const misnamed = { ...memoryBase(), kind: "planning_outcome" as const, value: { feasible: true, goalSetVersionId: "fp-1" } };
    expect(() => repo.saveMemory(scope(), [misnamed as unknown as AgentMemoryRepositoryRecord])).toThrow(AgentRepositoryValidationError);
  });

  it("rejects memory records with extra keys, missing keys, or wrong kind/value pairing", () => {
    const repo = new InMemoryAgentRepository();

    const cases: Array<Record<string, unknown>> = [
      { ...referentMemory(), value: { referenceKind: "placement", stableId: "p1", extra: true } },
      { ...referentMemory(), value: { referenceKind: "placement" } },
      { ...referentMemory(), value: { referenceKind: "building", stableId: "p1" } },
      { ...candidateMemory(), value: { candidateId: "cand-1", candidateSnapshot: { full: true } } },
      { ...memoryBase(), kind: "referent", value: { goalSetVersionId: "v1" } },
      { ...memoryBase(), kind: "planning_outcome", value: { missing: true } }
    ];

    for (const record of cases) {
      expect(() => repo.saveMemory(scope(), [record as unknown as AgentMemoryRepositoryRecord])).toThrow(AgentRepositoryValidationError);
    }
    expect(repo.loadMemory(scope())).toBeUndefined();
  });

  it.each([
    ["decisionContext", { decisionContext: { context: "full" } }],
    ["decisionProposal", { decisionProposal: { proposal: "full" } }],
    ["repositoryEnvelope", { repositoryEnvelope: { envelope: "full" } }],
    ["rawModelOutput", { rawModelOutput: "raw model text" }],
    ["secret", { secret: "sk-token-123" }]
  ])("rejects GoalSet with forbidden %s extra key and preserves the prior value", (_label, extra) => {
    const repo = new InMemoryAgentRepository();
    repo.saveGoalSet(scope(), goalSetRecord());
    const bypass = { ...goalSetRecord(), ...extra };
    expect(() => repo.saveGoalSet(scope(), bypass as unknown as AgentGoalSetRepositoryRecord)).toThrow(AgentRepositoryValidationError);
    expect(repo.loadGoalSet(scope())).toEqual(goalSetRecord());
  });

  it.each([
    ["decisionContext", { decisionContext: { context: "full" } }],
    ["decisionProposal", { decisionProposal: { proposal: "full" } }],
    ["repositoryEnvelope", { repositoryEnvelope: { envelope: "full" } }],
    ["rawModelOutput", { rawModelOutput: "raw model text" }],
    ["secret", { secret: "sk-token-123" }]
  ])("rejects Memory with forbidden %s extra key and preserves the prior value", (_label, extra) => {
    const repo = new InMemoryAgentRepository();
    repo.saveMemory(scope(), [referentMemory()]);
    const bypass = { ...referentMemory(), ...extra };
    expect(() => repo.saveMemory(scope(), [bypass as unknown as AgentMemoryRepositoryRecord])).toThrow(AgentRepositoryValidationError);
    expect(repo.loadMemory(scope())).toEqual([referentMemory()]);
  });

  it("atomically rejects the whole memory array on one invalid record", () => {
    const repo = new InMemoryAgentRepository();
    repo.saveMemory(scope(), [referentMemory(), constraintMemory()]);
    const baseline = repo.loadMemory(scope());

    const invalid = { ...memoryBase(), kind: "planning_outcome" as const, value: { feasible: true, goalSetVersionId: "fp-1" } };
    expect(() => repo.saveMemory(scope(), [referentMemory(), invalid as unknown as AgentMemoryRepositoryRecord, constraintMemory()])).toThrow(AgentRepositoryValidationError);
    expect(repo.loadMemory(scope())).toEqual(baseline);
  });

  it("defensively copies on save (session, GoalSet nested arrays, memory)", () => {
    const repo = new InMemoryAgentRepository();

    const s = session();
    repo.saveSession(scope(), s);
    s.status = "closed";
    expect(repo.loadSession(scope())!.status).toBe("active");

    const gs = goalSetRecord();
    repo.saveGoalSet(scope(), gs);
    gs.goals[0].dependsOnAgentGoalIds.push("mutated");
    gs.goals[0].priority = "secondary";
    expect(repo.loadGoalSet(scope())!.goals[0].dependsOnAgentGoalIds).toEqual([]);
    expect(repo.loadGoalSet(scope())!.goals[0].priority).toBe("primary");

    const mem = referentMemory();
    repo.saveMemory(scope(), [mem]);
    mem.value.stableId = "mutated";
    expect(referentStableId(repo.loadMemory(scope())![0])).toBe("p1");
  });

  it("defensively copies on load", () => {
    const repo = new InMemoryAgentRepository();

    repo.saveSession(scope(), session());
    const loadedSession = repo.loadSession(scope())!;
    loadedSession.status = "closed";
    expect(repo.loadSession(scope())!.status).toBe("active");

    repo.saveGoalSet(scope(), goalSetRecord());
    const loadedGoalSet = repo.loadGoalSet(scope())!;
    loadedGoalSet.goals[0].dependsOnAgentGoalIds.push("mutated");
    expect(repo.loadGoalSet(scope())!.goals[0].dependsOnAgentGoalIds).toEqual([]);

    repo.saveMemory(scope(), [referentMemory()]);
    const loadedMemory = repo.loadMemory(scope())!;
    const loadedReferent = loadedMemory[0];
    if (loadedReferent.kind !== "referent") throw new Error("expected referent");
    loadedReferent.value.stableId = "mutated";
    expect(referentStableId(repo.loadMemory(scope())![0])).toBe("p1");
  });

  it("keeps each adapter instance isolated and fresh", () => {
    const repoA = new InMemoryAgentRepository();
    repoA.saveSession(scope(), session());
    repoA.saveGoalSet(scope(), goalSetRecord());
    repoA.saveMemory(scope(), [referentMemory()]);

    const repoB = new InMemoryAgentRepository();
    expect(repoB.loadSession(scope())).toBeUndefined();
    expect(repoB.loadGoalSet(scope())).toBeUndefined();
    expect(repoB.loadMemory(scope())).toBeUndefined();
  });

  it("does not depend on LocalStorageDesignRepository, web storage, or EventLog persistence", () => {
    const source = readFileSync(resolve("repositories/agent/agent-repository.ts"), "utf8");
    expect(source).not.toContain("LocalStorageDesignRepository");
    expect(source).not.toContain("localStorage");
    expect(source).not.toContain("sessionStorage");
    expect(source).not.toContain("indexedDB");
    expect(source).not.toContain("IndexedDB");
    expect(source).not.toContain("AgentEventLog");
    expect(source).not.toContain("AgentHostRuntime");
    expect(source).not.toContain("hydrate(");
    expect(source).not.toContain("restore(");
    expect(source).not.toContain("resumeFromRepository");
  });

  it("exposes exactly the six-method port with no generic payload APIs", () => {
    const methods = Object.getOwnPropertyNames(InMemoryAgentRepository.prototype);
    for (const name of ["saveSession", "loadSession", "saveGoalSet", "loadGoalSet", "saveMemory", "loadMemory"]) {
      expect(methods).toContain(name);
    }
    for (const name of ["get", "set", "append", "saveSnapshot", "saveEvent", "loadEvent"]) {
      expect(methods).not.toContain(name);
    }
  });
});
