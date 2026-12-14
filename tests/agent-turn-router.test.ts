import { describe, expect, it } from "vitest";
import type { AgentGoalSetVersion, AgentSession } from "@/domain/agent-core";
import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope,
  DecisionIntentMode
} from "@/domain/decision-assistant";
import {
  AgentTurnRouter,
  AgentTurnStaleError,
  type AgentTurnRouteIdentity,
  deriveAgentTransitionProposal
} from "@/engines/decision-engine/agent-core/agent-turn-router";
import type { DecisionLanguageInterpreter } from "@/engines/decision-engine/language-interpreter";
import { assistantRequestFixture } from "./fixtures/decision-assistant";

function intentResponse(mode: DecisionIntentMode): AssistantDecisionResponse {
  return {
    type: "intent",
    message: "understood",
    executableRequested: false,
    evidenceRefs: [],
    claims: [],
    assumptions: [],
    intent: {
      mode,
      goals: [],
      regionIds: [],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: [],
      preferredOperations: [],
      spaceUnitReferences: []
    }
  };
}

function answerResponse(): AssistantDecisionResponse {
  return { type: "answer", message: "ok", evidenceRefs: [], claims: [] };
}

function clarificationResponse(): AssistantDecisionResponse {
  return { type: "clarification", message: "please clarify", missingFields: ["goalOrQuestion"], assumptions: [] };
}

function makeSession(overrides: Partial<AgentSession> = {}): AgentSession {
  return {
    sessionId: "session-1",
    actorId: "actor-1",
    projectId: "project-private-id",
    designId: "design-private-id",
    status: "active",
    createdAt: "t1",
    ...overrides
  };
}

function makeGoalSetVersion(): AgentGoalSetVersion {
  return {
    versionId: "gsv-v1",
    goalSetId: "goalset-1",
    version: 1,
    transition: "new",
    goals: [],
    constraints: [],
    sourceTurnId: "turn-0",
    baselineRevisionId: "revision-private-id",
    baselineFingerprint: "a".repeat(64),
    createdAt: "t0"
  };
}

function currentIdentity(session: AgentSession, request: DecisionAssistantRequestEnvelope): AgentTurnRouteIdentity {
  return {
    sessionId: session.sessionId,
    actorId: session.actorId,
    projectId: request.projectId,
    designId: request.designId,
    turnId: request.turnId,
    requestId: request.requestId,
    workingRevisionId: request.workingRevisionId,
    contextFingerprint: request.contextFingerprint
  };
}

function buildInput(input: {
  message?: string;
  session?: AgentSession;
  request?: Partial<DecisionAssistantRequestEnvelope>;
  currentGoalSetVersion?: AgentGoalSetVersion;
  getCurrentIdentity?: () => AgentTurnRouteIdentity | undefined;
} = {}) {
  const assistantRequest = assistantRequestFixture({ message: input.message, ...input.request });
  const session = input.session ?? makeSession();
  return {
    session,
    assistantRequest,
    signal: new AbortController().signal,
    currentGoalSetVersion: input.currentGoalSetVersion,
    getCurrentIdentity: input.getCurrentIdentity ?? (() => currentIdentity(session, assistantRequest))
  };
}

function spyInterpreter(response: AssistantDecisionResponse) {
  let called = 0;
  const interpreter: DecisionLanguageInterpreter = {
    interpret: async () => {
      called += 1;
      return response;
    }
  };
  return { interpreter, called: () => called };
}

describe("AgentTurnRouter local fast path", () => {
  it("answers a capability question locally without calling the interpreter", async () => {
    const spy = spyInterpreter(answerResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "你能帮我做什么" }));
    expect(result.responseSource).toBe("local_deterministic");
    expect(result.transitionProposal).toBeUndefined();
    expect(spy.called()).toBe(0);
  });

  it("answers a definition question locally without calling the interpreter", async () => {
    const spy = spyInterpreter(answerResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "什么是空间效率" }));
    expect(result.responseSource).toBe("local_deterministic");
    expect(result.transitionProposal).toBeUndefined();
    expect(spy.called()).toBe(0);
  });

  it("proposes cancel for an exact cancel with an active GoalSet", async () => {
    const spy = spyInterpreter(answerResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "取消", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.responseSource).toBe("local_deterministic");
    expect(result.transitionProposal?.transition).toBe("cancel");
    expect(spy.called()).toBe(0);
  });

  it("does not invent a GoalSet transition when cancelling without an active GoalSet", async () => {
    const spy = spyInterpreter(answerResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "取消" }));
    expect(result.transitionProposal).toBeUndefined();
    expect(spy.called()).toBe(0);
  });

  it("proposes cancel for a metric-specific cancellation without generic lifecycle markers", async () => {
    const spy = spyInterpreter(clarificationResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const base = assistantRequestFixture();
    const request = assistantRequestFixture({
      message: "取消 evacuation-index",
      semanticContext: {
        ...base.semanticContext,
        metricCatalog: [
          ...base.semanticContext.metricCatalog,
          {
            metricId: "evacuation-index",
            label: "疏散效率",
            aliases: ["疏散效率", "evacuation-index"],
            valueBasis: "raw",
            objectiveKind: "maximize",
            planningSupport: "actionable",
            verifiedDefinition: "疏散效率。",
            verifiedCalculationBasis: "按疏散路径计算。",
            precisionBoundary: "确定性估计。",
            definitionEvidenceId: "ev_def_evac"
          }
        ]
      }
    });
    const result = await router.route({
      session: makeSession(),
      assistantRequest: request,
      signal: new AbortController().signal,
      currentGoalSetVersion: makeGoalSetVersion(),
      getCurrentIdentity: () => currentIdentity(makeSession(), request)
    });
    expect(result.transitionProposal?.transition).toBe("cancel");
  });

  it("does not fabricate a metric-specific cancel for an unknown metric", async () => {
    const spy = spyInterpreter(clarificationResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const request = assistantRequestFixture({ message: "取消 totally-unknown-metric" });
    const result = await router.route({
      session: makeSession(),
      assistantRequest: request,
      signal: new AbortController().signal,
      currentGoalSetVersion: makeGoalSetVersion(),
      getCurrentIdentity: () => currentIdentity(makeSession(), request)
    });
    expect(result.transitionProposal).toBeUndefined();
  });
});

describe("AgentTurnRouter transition derivation", () => {
  it("proposes new for an initial optimize intent with no active GoalSet", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "西侧有点挤，帮我优化。" }));
    expect(result.responseSource).toBe("provider");
    expect(result.transitionProposal?.transition).toBe("new");
  });

  it("proposes refine for a non-analysis intent while a GoalSet is active", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "但是绿化不要下降。", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).toBe("refine");
  });

  it("proposes refine for a target adjustment while a GoalSet is active", async () => {
    const spy = spyInterpreter(intentResponse("move"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "那A3可以动。", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).toBe("refine");
  });

  it("proposes refine for a region correction without superseding any goal", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "不是西侧，我说的是南侧。", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).toBe("refine");
    expect(result.transitionProposal).not.toHaveProperty("supersedes");
  });

  it("proposes refine for a priority adjustment without mutating priority", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "绿化先不用管了，开放度优先。", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).toBe("refine");
    expect(result.transitionProposal).not.toHaveProperty("priority");
  });

  it("proposes continue for a continue phrase with an active GoalSet", async () => {
    const spy = spyInterpreter(clarificationResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "那继续刚才的调整。", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).toBe("continue");
  });

  it("keeps appended restrictions and questions out of the bare continue shortcut", async () => {
    const prior = intentResponse("optimize");
    if (prior.type !== "intent") throw new Error("Expected intent");
    const next = intentResponse("optimize");
    if (next.type !== "intent") throw new Error("Expected intent");
    next.intent.protectedDisplayCodes = ["A10"];
    const spy = spyInterpreter(next);
    const currentGoalSetVersion = makeGoalSetVersion();
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route({
      ...buildInput({ message: "继续刚才的调整，但不要动 A10", currentGoalSetVersion }),
      continuationIntent: prior.intent
    });
    expect(spy.called()).toBe(1);
    expect(result.transitionProposal?.transition).toBe("refine");
    expect(result.response).toMatchObject({ intent: { protectedDisplayCodes: ["A10"] } });
    const question = await new AgentTurnRouter(spyInterpreter(answerResponse()).interpreter).route({
      ...buildInput({ message: "继续刚才的方案会怎样？", currentGoalSetVersion }),
      continuationIntent: prior.intent
    });
    expect(question.response.type).toBe("answer");
    expect(question.transitionProposal).toBeUndefined();
  });

  it("does not fabricate new when a continue phrase has no active GoalSet", async () => {
    const spy = spyInterpreter(clarificationResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "继续刚才的调整" }));
    expect(result.transitionProposal).toBeUndefined();
  });

  it("does not transition for an answer", async () => {
    const spy = spyInterpreter(answerResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "先别改，告诉我现在最大的问题。" }));
    expect(result.transitionProposal).toBeUndefined();
  });

  it("does not transition for an analyze intent", async () => {
    const spy = spyInterpreter(intentResponse("analyze"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "先别改，告诉我现在最大的问题。" }));
    expect(result.transitionProposal).toBeUndefined();
  });

  it("does not transition for a provider clarification", async () => {
    const spy = spyInterpreter(clarificationResponse());
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "帮我优化" }));
    expect(result.transitionProposal).toBeUndefined();
  });

  it("proposes new for an explicit new-goal phrase while a GoalSet is active", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "新目标：提高绿化", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).toBe("new");
  });

  it("never derives system_revalidate from ordinary user language", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    const result = await router.route(buildInput({ message: "帮我优化一下布局", currentGoalSetVersion: makeGoalSetVersion() }));
    expect(result.transitionProposal?.transition).not.toBe("system_revalidate");
  });
});

describe("AgentTurnRouter stale identity guard", () => {
  function staleAfterAwait(mutate: (identity: AgentTurnRouteIdentity) => AgentTurnRouteIdentity) {
    const assistantRequest = assistantRequestFixture({ message: "帮我优化" });
    const session = makeSession();
    let identity = currentIdentity(session, assistantRequest);
    const interpreter: DecisionLanguageInterpreter = {
      interpret: async () => {
        identity = mutate(identity);
        return intentResponse("optimize");
      }
    };
    const router = new AgentTurnRouter(interpreter);
    return router.route({
      session,
      assistantRequest,
      signal: new AbortController().signal,
      getCurrentIdentity: () => identity
    });
  }

  it("fails before the interpreter when session and request scopes disagree", async () => {
    const spy = spyInterpreter(intentResponse("optimize"));
    const router = new AgentTurnRouter(spy.interpreter);
    await expect(router.route(buildInput({
      session: makeSession({ projectId: "different-project" })
    }))).rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "scope" });
    expect(spy.called()).toBe(0);
  });

  it("fails after await when sessionId changes", async () => {
    await expect(staleAfterAwait((identity) => ({ ...identity, sessionId: "session-2" })))
      .rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "identity" });
  });

  it("fails after await when actorId changes", async () => {
    await expect(staleAfterAwait((identity) => ({ ...identity, actorId: "actor-2" })))
      .rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "identity" });
  });

  it("fails after await when turnId changes", async () => {
    await expect(staleAfterAwait((identity) => ({ ...identity, turnId: "turn-2" })))
      .rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "identity" });
  });

  it("fails after await when requestId changes", async () => {
    await expect(staleAfterAwait((identity) => ({ ...identity, requestId: "request-2" })))
      .rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "identity" });
  });

  it("fails after await when workingRevisionId changes", async () => {
    await expect(staleAfterAwait((identity) => ({ ...identity, workingRevisionId: "revision-changed" })))
      .rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "identity" });
  });

  it("fails after await when contextFingerprint changes", async () => {
    await expect(staleAfterAwait((identity) => ({ ...identity, contextFingerprint: "b".repeat(64) })))
      .rejects.toMatchObject({ code: "AGENT_TURN_STALE", reason: "identity" });
  });
});

describe("deriveAgentTransitionProposal", () => {
  it("keeps answer/clarification turns transition-free", () => {
    const base = {
      sourceTurnId: "turn-1",
      baselineRevisionId: "revision-1",
      baselineFingerprint: "fp",
      hasActiveGoalSet: true
    };
    expect(deriveAgentTransitionProposal({ ...base, message: "x", response: answerResponse() })).toBeUndefined();
    expect(deriveAgentTransitionProposal({ ...base, message: "x", response: clarificationResponse() })).toBeUndefined();
  });
});
