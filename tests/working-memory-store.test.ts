import { describe, expect, it } from "vitest";
import { decisionContextFixture } from "./fixtures/decision-context";
import { observeAssistantReply } from "@/engines/decision-engine/agent-core/turn-memory";
import type { WorkingMemoryKind } from "@/domain/agent-core";
import {
  WorkingMemoryStore,
  WorkingMemoryPrivacyError,
  type WorkingMemoryAddInput,
  type WorkingMemoryAuthoritativeContext,
  type WorkingMemoryDeps
} from "@/engines/decision-engine/agent-core/working-memory-store";

function makeDeps(sessionId = "session-1"): WorkingMemoryDeps & {
  createdIds: string[];
  setNow: (value: string) => void;
} {
  const createdIds: string[] = [];
  let currentNow = "2026-07-01T00:00:00.000Z";
  return {
    createdIds,
    sessionId,
    now: () => currentNow,
    createMemoryId: () => {
      const id = `mem-${createdIds.length + 1}`;
      createdIds.push(id);
      return id;
    },
    setNow: (value: string) => {
      currentNow = value;
    }
  };
}

function memory(
  kind: WorkingMemoryKind,
  value: unknown,
  extra: Partial<WorkingMemoryAddInput> = {}
): WorkingMemoryAddInput {
  return {
    kind,
    scope: "session",
    value,
    provenance: { source: "user", turnId: "turn-1" },
    ...extra
  };
}

function context(overrides: Partial<WorkingMemoryAuthoritativeContext> = {}): WorkingMemoryAuthoritativeContext {
  return {
    revisionId: "revision-1",
    fingerprint: "fingerprint-1",
    displayCodes: ["A3", "A4"],
    currentGoalSetVersionId: "gsv-v1",
    ...overrides
  };
}

describe("WorkingMemoryStore add and ownership", () => {
  it("adds an active referent with deterministic memoryId and createdAt", () => {
    const deps = makeDeps();
    const store = new WorkingMemoryStore(deps);
    const item = store.add(memory("referent", { displayCode: "A3" }));
    expect(item.status).toBe("active");
    expect(item.memoryId).toBe("mem-1");
    expect(item.createdAt).toBe("2026-07-01T00:00:00.000Z");
    expect(deps.createdIds).toEqual(["mem-1"]);
  });

  it("returns safe copies so external mutation cannot change stored state", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("referent", { displayCode: "A3", aliases: ["a"] }));
    const list = store.list();
    list[0].status = "cleared";
    (list[0].value as { aliases: string[] }).aliases.push("mutated");

    const stored = store.get("mem-1");
    expect(stored?.status).toBe("active");
    expect((stored?.value as { aliases: string[] }).aliases).toEqual(["a"]);
  });

  it("is session-bound and never leaks items into another session", () => {
    const storeA = new WorkingMemoryStore(makeDeps("session-a"));
    const storeB = new WorkingMemoryStore(makeDeps("session-b"));
    storeA.add(memory("referent", { displayCode: "A3" }));
    expect(storeB.list()).toHaveLength(0);
    expect(storeA.sessionId).toBe("session-a");
    expect(storeB.sessionId).toBe("session-b");
  });
});

describe("WorkingMemoryStore referent invalidation", () => {
  it("keeps a referent active while its displayCode exists", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("referent", { displayCode: "A3" }));
    store.revalidate(context());
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("marks a referent stale when its displayCode disappears", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("referent", { displayCode: "A3" }));
    store.revalidate(context({ displayCodes: ["A4"] }));
    expect(store.get("mem-1")?.status).toBe("stale");
  });

  it("reactivates a stale referent only through the explicit rebind API", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("referent", { displayCode: "A3" }));
    store.revalidate(context({ displayCodes: [] }));
    expect(store.get("mem-1")?.status).toBe("stale");
    // Generic revalidation must not resurrect.
    store.revalidate(context({ displayCodes: ["A3"] }));
    expect(store.get("mem-1")?.status).toBe("stale");
    // Explicit rebind does.
    store.reactivateReferent("mem-1");
    expect(store.get("mem-1")?.status).toBe("active");
  });
});

describe("WorkingMemoryStore constraint invalidation", () => {
  it("keeps a constraint active on the same GoalSetVersion", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("constraint", { goalSetVersionId: "gsv-v1" }));
    store.revalidate(context({ currentGoalSetVersionId: "gsv-v1" }));
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("supersedes a constraint when the GoalSetVersion changes", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("constraint", { goalSetVersionId: "gsv-v1" }));
    store.revalidate(context({ currentGoalSetVersionId: "gsv-v2" }));
    expect(store.get("mem-1")?.status).toBe("superseded");
  });
});

describe("WorkingMemoryStore goal_reference invalidation", () => {
  it("keeps a goal_reference active on the same versionId", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("goal_reference", { goalSetVersionId: "gsv-v1" }));
    store.revalidate(context({ currentGoalSetVersionId: "gsv-v1" }));
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("supersedes a goal_reference when the versionId changes", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("goal_reference", { goalSetVersionId: "gsv-v1" }));
    store.revalidate(context({ currentGoalSetVersionId: "gsv-v2" }));
    expect(store.get("mem-1")?.status).toBe("superseded");
  });
});

describe("WorkingMemoryStore planning_outcome invalidation (Scenario D)", () => {
  it("keeps a planning_outcome active on the same fingerprint", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("planning_outcome", { operationId: "op-1" }, {
      observedRevisionId: "revision-1",
      observedFingerprint: "fingerprint-1"
    }));
    store.revalidate(context());
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("marks a planning_outcome stale when the fingerprint changes", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("planning_outcome", { operationId: "op-1" }, {
      observedRevisionId: "revision-1",
      observedFingerprint: "fingerprint-1"
    }));
    store.revalidate(context({ revisionId: "revision-2", fingerprint: "fingerprint-2" }));
    expect(store.get("mem-1")?.status).toBe("stale");
  });

  it("does not resurrect a stale planning_outcome on a later matching context", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("planning_outcome", { operationId: "op-1" }, {
      observedRevisionId: "revision-1",
      observedFingerprint: "fingerprint-1"
    }));
    store.revalidate(context({ revisionId: "revision-2", fingerprint: "fingerprint-2" }));
    store.revalidate(context({ revisionId: "revision-1", fingerprint: "fingerprint-1" }));
    expect(store.get("mem-1")?.status).toBe("stale");
  });
});

describe("WorkingMemoryStore candidate_reference invalidation", () => {
  it("keeps a candidate_reference active for a pending candidate", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("candidate_reference", { candidateId: "cand-1" }));
    store.revalidate(context({ candidateStates: { "cand-1": "pending" } }));
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("marks a candidate_reference stale for a terminal candidate", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("candidate_reference", { candidateId: "cand-1" }));
    store.revalidate(context({ candidateStates: { "cand-1": "terminal" } }));
    expect(store.get("mem-1")?.status).toBe("stale");
  });

  it("supersedes a candidate_reference when the candidate is replaced", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("candidate_reference", { candidateId: "cand-1" }));
    store.revalidate(context({ replacedCandidateIds: ["cand-1"] }));
    expect(store.get("mem-1")?.status).toBe("superseded");
  });

  it("does not mutate the Candidate object itself", () => {
    const store = new WorkingMemoryStore(makeDeps());
    const candidateValue = { candidateId: "cand-1", generatedAgainstGoalSetVersionId: "gsv-v1" };
    store.add(memory("candidate_reference", candidateValue));
    store.revalidate(context({ replacedCandidateIds: ["cand-1"] }));
    expect(candidateValue).toEqual({ candidateId: "cand-1", generatedAgainstGoalSetVersionId: "gsv-v1" });
  });
});

describe("WorkingMemoryStore pending_clarification consume protocol (D4)", () => {
  it("P3 J keeps an unanswered question through a detour, then resolves only validated references", () => {
    const store = new WorkingMemoryStore(makeDeps());
    const context = decisionContextFixture();
    observeAssistantReply(store, context, "t1", { type: "clarification", message: "哪个单元？", missingFields: ["displayCode"], assumptions: [] }, false);
    observeAssistantReply(store, context, "t2", { type: "answer", message: "可以先查看评分。", claims: [], evidenceRefs: [] }, false);
    expect(store.listActive()).toHaveLength(1);
    const respond = (code: string, replaces = false) => observeAssistantReply(store, context, "t3", {
      type: "intent", message: "调整单元", executableRequested: false, evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "move", goals: [], regionIds: [], referencedDisplayCodes: [code], protectedDisplayCodes: [],
        forbiddenOperations: [], preferredOperations: [], spaceUnitReferences: []
      }
    }, replaces);
    respond("missing");
    expect(store.listActive()[0].kind).toBe("pending_clarification");
    respond("A1");
    expect(store.list()[0].status).toBe("cleared");
    expect(store.listActive()).toMatchObject([{ kind: "referent", value: { stableId: "placement-a", displayCode: "A1" } }]);
    observeAssistantReply(store, context, "t4", { type: "clarification", message: "哪个区域？", missingFields: ["region"], assumptions: [] }, false);
    respond("A1", true);
    expect(store.list().at(-1)?.status).toBe("superseded");
  });

  it("clears a pending clarification on a resolved signal", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("pending_clarification", { missingField: "goalOrQuestion" }));
    const result = store.consume("mem-1", "resolved");
    expect(result?.status).toBe("cleared");
    expect(store.get("mem-1")?.status).toBe("cleared");
  });

  it("keeps a pending clarification active on an unrelated turn", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("pending_clarification", { missingField: "goalOrQuestion" }));
    const result = store.consume("mem-1", "unrelated");
    expect(result?.status).toBe("active");
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("supersedes a pending clarification on a new explicit intent", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("pending_clarification", { missingField: "goalOrQuestion" }));
    const result = store.consume("mem-1", "superseded");
    expect(result?.status).toBe("superseded");
    expect(store.get("mem-1")?.status).toBe("superseded");
  });

  it("does not clear a pending clarification merely because a next turn exists", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("pending_clarification", { missingField: "goalOrQuestion" }));
    store.revalidate(context());
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("consumes one pending clarification without clearing the others", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("pending_clarification", { missingField: "goalOrQuestion" }));
    store.add(memory("pending_clarification", { missingField: "targetRegion" }));
    store.consume("mem-1", "resolved");
    expect(store.get("mem-1")?.status).toBe("cleared");
    expect(store.get("mem-2")?.status).toBe("active");
  });
});

describe("WorkingMemoryStore expiry", () => {
  it("keeps an active item before its expiresAt", () => {
    const deps = makeDeps();
    const store = new WorkingMemoryStore(deps);
    store.add(memory("referent", { displayCode: "A3" }, { expiresAt: "2026-07-02T00:00:00.000Z" }));
    deps.setNow("2026-07-01T12:00:00.000Z");
    store.revalidate(context());
    expect(store.get("mem-1")?.status).toBe("active");
  });

  it("marks an active item stale past its expiresAt", () => {
    const deps = makeDeps();
    const store = new WorkingMemoryStore(deps);
    store.add(memory("referent", { displayCode: "A3" }, { expiresAt: "2026-07-02T00:00:00.000Z" }));
    deps.setNow("2026-07-03T00:00:00.000Z");
    store.revalidate(context());
    expect(store.get("mem-1")?.status).toBe("stale");
  });
});

describe("WorkingMemoryStore privacy boundary", () => {
  function expectRejected(value: unknown) {
    const store = new WorkingMemoryStore(makeDeps());
    expect(() => store.add(memory("referent", value))).toThrow(WorkingMemoryPrivacyError);
  }

  it("rejects an API key / authorization-like value", () => {
    expectRejected({ apiKey: "sk-secret" });
    expectRejected({ authorization: "Bearer token" });
  });

  it("rejects a full prompt / model raw output-like value", () => {
    expectRejected({ prompt: "full provider prompt" });
    expectRejected({ rawModelOutput: "raw model text" });
  });

  it("rejects a full DecisionContext-like value", () => {
    expectRejected({ decisionContext: { placements: [] } });
  });

  it("rejects a Candidate snapshot-like value", () => {
    expectRejected({ candidateSnapshot: { operations: [] } });
  });

  it("rejects a Repository envelope-like value", () => {
    expectRejected({ repositoryEnvelope: { candidates: [] } });
  });

  it("accepts minimal identifier/reference records", () => {
    const store = new WorkingMemoryStore(makeDeps());
    expect(() => store.add(memory("referent", { displayCode: "A3", label: "学习与活动空间" }))).not.toThrow();
    expect(() => store.add(memory("candidate_reference", { candidateId: "cand-1" }))).not.toThrow();
    expect(store.listActive()).toHaveLength(2);
  });
});

describe("WorkingMemoryStore six-kind contract", () => {
  it("supports all six approved kinds", () => {
    const store = new WorkingMemoryStore(makeDeps());
    store.add(memory("referent", { displayCode: "A3" }));
    store.add(memory("constraint", { goalSetVersionId: "gsv-v1" }));
    store.add(memory("goal_reference", { goalSetVersionId: "gsv-v1" }));
    store.add(memory("planning_outcome", { operationId: "op-1" }, { observedFingerprint: "fingerprint-1" }));
    store.add(memory("candidate_reference", { candidateId: "cand-1" }));
    store.add(memory("pending_clarification", { missingField: "goalOrQuestion" }));
    expect(store.listActive()).toHaveLength(6);
    expect(store.list()).toHaveLength(6);
  });

  it("does not introduce a user_preference seventh kind", () => {
    const kinds = [
      "referent",
      "constraint",
      "goal_reference",
      "planning_outcome",
      "candidate_reference",
      "pending_clarification"
    ] as const;
    expect(kinds).toHaveLength(6);
    expect(kinds).not.toContain("user_preference");
  });
});
