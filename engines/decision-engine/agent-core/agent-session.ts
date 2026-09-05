import type { AgentSession } from "@/domain/agent-core";

export type AgentSessionScope = {
  actorId: string;
  projectId: string;
  designId?: string;
};

export type AgentSessionDeps = {
  now: () => string;
  createSessionId: () => string;
};

export function defaultAgentSessionDeps(): AgentSessionDeps {
  return {
    now: () => new Date().toISOString(),
    createSessionId: () =>
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  };
}

export function sameSessionScope(left: AgentSessionScope, right: AgentSessionScope): boolean {
  return left.actorId === right.actorId
    && left.projectId === right.projectId
    && left.designId === right.designId;
}

/**
 * Session-only AgentSession lifecycle. The actorId is supplied by the caller;
 * this module performs no persistence, repository, or store access.
 */
export class AgentSessionManager {
  private current: AgentSession | undefined;

  constructor(private readonly deps: AgentSessionDeps = defaultAgentSessionDeps()) {}

  getCurrent(): AgentSession | undefined {
    return this.current;
  }

  ensureSession(scope: AgentSessionScope): AgentSession {
    if (this.current?.status === "active" && sameSessionScope(this.current, scope)) {
      return this.current;
    }
    if (this.current?.status === "active") {
      this.current.status = "closed";
      this.current.closedReason = "scope_change";
      this.current.closedAt = this.deps.now();
    }
    const session: AgentSession = {
      sessionId: this.deps.createSessionId(),
      actorId: scope.actorId,
      projectId: scope.projectId,
      designId: scope.designId,
      status: "active",
      createdAt: this.deps.now()
    };
    this.current = session;
    return session;
  }

  close(reason: "explicit" | "refresh"): AgentSession | undefined {
    if (!this.current || this.current.status !== "active") return this.current;
    this.current.status = "closed";
    this.current.closedReason = reason;
    this.current.closedAt = this.deps.now();
    return this.current;
  }
}
