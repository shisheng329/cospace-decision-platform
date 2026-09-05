import { describe, expect, it } from "vitest";
import {
  AgentSessionManager,
  sameSessionScope,
  type AgentSessionDeps
} from "@/engines/decision-engine/agent-core/agent-session";

function makeDeps(): AgentSessionDeps & { createdIds: string[] } {
  const createdIds: string[] = [];
  let clock = 0;
  return {
    createdIds,
    now: () => `t${++clock}`,
    createSessionId: () => {
      const id = `session-${createdIds.length + 1}`;
      createdIds.push(id);
      return id;
    }
  };
}

const scopeA = { actorId: "actor-1", projectId: "project-1", designId: "design-1" };

describe("AgentSessionManager", () => {
  it("reuses the active session for the same actor/project/design scope", () => {
    const deps = makeDeps();
    const manager = new AgentSessionManager(deps);
    const first = manager.ensureSession(scopeA);
    const second = manager.ensureSession(scopeA);
    expect(second.sessionId).toBe(first.sessionId);
    expect(deps.createdIds).toHaveLength(1);
  });

  it("closes the previous session with scope_change and creates a fresh session when design changes", () => {
    const deps = makeDeps();
    const manager = new AgentSessionManager(deps);
    const first = manager.ensureSession(scopeA);
    const second = manager.ensureSession({ ...scopeA, designId: "design-2" });
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(first.status).toBe("closed");
    expect(first.closedReason).toBe("scope_change");
    expect(second.status).toBe("active");
    expect(deps.createdIds).toHaveLength(2);
  });

  it("closes the previous session with scope_change when project changes", () => {
    const deps = makeDeps();
    const manager = new AgentSessionManager(deps);
    const first = manager.ensureSession(scopeA);
    const second = manager.ensureSession({ ...scopeA, projectId: "project-2" });
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(first.closedReason).toBe("scope_change");
  });

  it("closes the previous session with scope_change when actor changes", () => {
    const deps = makeDeps();
    const manager = new AgentSessionManager(deps);
    const first = manager.ensureSession(scopeA);
    const second = manager.ensureSession({ ...scopeA, actorId: "actor-2" });
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(first.closedReason).toBe("scope_change");
  });

  it("closes the current session explicitly", () => {
    const deps = makeDeps();
    const manager = new AgentSessionManager(deps);
    const session = manager.ensureSession(scopeA);
    const closed = manager.close("explicit");
    expect(closed?.sessionId).toBe(session.sessionId);
    expect(closed?.status).toBe("closed");
    expect(closed?.closedReason).toBe("explicit");
  });

  it("closes on refresh and creates a fresh session id for the same scope", () => {
    const deps = makeDeps();
    const manager = new AgentSessionManager(deps);
    const first = manager.ensureSession(scopeA);
    const closed = manager.close("refresh");
    expect(closed?.sessionId).toBe(first.sessionId);
    expect(closed?.closedReason).toBe("refresh");

    const resumed = manager.ensureSession(scopeA);
    expect(resumed.sessionId).not.toBe(first.sessionId);
    expect(deps.createdIds).toHaveLength(2);
  });

  it("treats missing designId as a distinct scope from an explicit designId", () => {
    expect(sameSessionScope({ actorId: "a", projectId: "p" }, { actorId: "a", projectId: "p", designId: "d" })).toBe(false);
    expect(sameSessionScope({ actorId: "a", projectId: "p" }, { actorId: "a", projectId: "p" })).toBe(true);
  });
});
