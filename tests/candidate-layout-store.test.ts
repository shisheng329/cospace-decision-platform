import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { candidateOperationStatus } from "@/engines/candidate-layout-engine";
import { useStudioStore } from "@/features/studio/studio-store";

function createStorage() {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => store.set(key, value)
  } satisfies Storage;
}

describe("candidate layout store", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    vi.stubGlobal("window", { localStorage: createStorage() });
    useStudioStore.getState().setInitialLayout(project, []);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps previews separate and accepts all operations as one undo transaction", () => {
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    expect(useStudioStore.getState().candidate?.operations).toHaveLength(2);
    expect(useStudioStore.getState().placedUnits).toEqual([]);

    expect(useStudioStore.getState().acceptAllCandidateOperations(project)).toBe("valid");
    expect(useStudioStore.getState().placedUnits).toHaveLength(2);
    expect(useStudioStore.getState().historyDepth).toBe(1);
    useStudioStore.getState().undo(project);
    expect(useStudioStore.getState().placedUnits).toEqual([]);
  });

  it("accepts one operation and revalidates the remainder against a new revision", () => {
    useStudioStore.getState().createDemoCandidate(project);
    const first = useStudioStore.getState().candidate?.operations[0];
    expect(first).toBeDefined();
    expect(useStudioStore.getState().acceptCandidateOperation(project, first!.operation.id)).toBe("valid");

    const candidate = useStudioStore.getState().candidate;
    expect(candidate?.status).toBe("partially_accepted");
    expect(candidate && candidateOperationStatus(candidate, candidate.operations[0].operation.id)).toBe("accepted");
    expect(candidate && candidateOperationStatus(candidate, candidate.operations[1].operation.id)).toBe("pending");
    expect(candidate?.operations[1]).toMatchObject({ validationStatus: "valid" });
    expect(candidate?.baseRevisionId).toBe(useStudioStore.getState().workingRevisionId);
  });

  it("rejects one candidate operation without writing layout history and revalidates the remainder", () => {
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const first = useStudioStore.getState().candidate!.operations[0];
    expect(useStudioStore.getState().rejectCandidateOperation(project, first.operation.id)).toBe("valid");
    expect(useStudioStore.getState().placedUnits).toEqual([]);
    expect(useStudioStore.getState().historyDepth).toBe(0);
    { const current = useStudioStore.getState().candidate; expect(current && candidateOperationStatus(current, current.operations[0].operation.id)).toBe("rejected"); }
    { const current = useStudioStore.getState().candidate; expect(current && candidateOperationStatus(current, current.operations[1].operation.id)).toBe("pending"); expect(current?.operations[1]).toMatchObject({ validationStatus: "valid" }); }
  });

  it("rejects and marks stale candidates without changing the working layout", () => {
    useStudioStore.getState().createDemoCandidate(project);
    useStudioStore.getState().rejectCandidate();
    expect(useStudioStore.getState().placedUnits).toEqual([]);
    expect(useStudioStore.getState().candidate?.status).toBe("rejected");

    useStudioStore.getState().createDemoCandidate(project);
    const operationId = useStudioStore.getState().candidate!.operations[0].operation.id;
    useStudioStore.setState({ workingRevisionId: "different-revision" });
    expect(useStudioStore.getState().acceptCandidateOperation(project, operationId)).toBe("stale_operation");
    expect(useStudioStore.getState().candidate?.status).toBe("stale");
    expect(useStudioStore.getState().placedUnits).toEqual([]);
  });
});
