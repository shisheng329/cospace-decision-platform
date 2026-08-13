import { describe, expect, it, vi } from "vitest";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import { RemoteDecisionLanguageInterpreter } from "@/engines/decision-engine/language-interpreter";
import { DecisionAssistantRuntimeError, classifyRuntimeError, projectFailureKind, runtimeError } from "@/engines/decision-engine/runtime-error";
import { assistantRequestFixture } from "./fixtures/decision-assistant";
import { recordRuntimeFailure, useRuntimeFailureStore } from "@/features/studio/runtime-failure-store";

const assistantRequest = assistantRequestFixture();

const signal = new AbortController().signal;

async function rejectedStage(fetchImpl: typeof fetch) {
  const interpreter = new RemoteDecisionLanguageInterpreter(fetchImpl);
  try {
    await interpreter.interpret(assistantRequest, signal);
    throw new Error("Expected runtime failure");
  } catch (error) {
    expect(error).toBeInstanceOf(DecisionAssistantRuntimeError);
    return error as DecisionAssistantRuntimeError;
  }
}

describe("Decision Assistant runtime authority", () => {
  it("classifies fetch, decode, provider schema, and semantic failures without projecting unknown as unavailable", async () => {
    const transport = await rejectedStage(vi.fn<typeof fetch>(async () => { throw new TypeError("offline"); }));
    expect(transport).toMatchObject({ stage: "transport", code: "network", recoverability: "retry_with_local_fallback" });

    const decode = await rejectedStage(vi.fn<typeof fetch>(async () => new Response("not-json", { status: 200 })));
    expect(decode).toMatchObject({ stage: "response_decode", code: "invalid_json", recoverability: "retry_with_local_fallback" });

    const envelope = await rejectedStage(vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      requestId: "different-request",
      promptVersion: DECISION_INTENT_PROMPT_VERSION,
      response: { type: "answer", message: "ok", evidenceRefs: [], claims: [] }
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    expect(envelope).toMatchObject({ stage: "response_contract", code: "invalid_response" });

    const semantic = await rejectedStage(vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      requestId: assistantRequest.requestId,
      promptVersion: DECISION_INTENT_PROMPT_VERSION,
      response: { type: "answer", message: "invented evidence", evidenceRefs: ["missing"], claims: [] }
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    expect(semantic).toMatchObject({ stage: "semantic_validation", code: "semantic_invalid" });

    const unknown = classifyRuntimeError(new TypeError("boom"), assistantRequest, "unknown");
    expect(unknown).toMatchObject({ stage: "unknown", safeMessage: "这次请求没有成功，请重试。" });
    expect(projectFailureKind(unknown)).toBe("runtime_error");
  });

  it("derives recovery from stage and never offers local parsing for local pipeline failures", () => {
    for (const stage of ["context_build", "request_validation", "fingerprint", "grounding", "feasibility", "planning", "candidate_materialization", "candidate_persistence", "unknown"] as const) {
      expect(runtimeError(stage, "test", assistantRequest).recoverability).toBe("retry");
    }
    expect(runtimeError("stale", "stale_context", assistantRequest).recoverability).toBe("regenerate_current");
  });

  it("retains every declared stage as the diagnostic source of truth", () => {
    const stages = ["context_build", "request_validation", "fingerprint", "transport", "response_decode", "response_contract", "provider_schema", "semantic_validation", "grounding", "feasibility", "planning", "candidate_materialization", "candidate_persistence", "stale", "unknown"] as const;
    for (const stage of stages) {
      const failure = runtimeError(stage, `injected_${stage}`, assistantRequest);
      expect(failure.snapshot()).toMatchObject({ stage, code: `injected_${stage}`, requestId: assistantRequest.requestId, turnId: assistantRequest.turnId });
      expect(projectFailureKind(failure)).toBe(stage === "stale" ? "stale_context" : "runtime_error");
    }
  });

  it("keeps Assistant and Candidate refresh failures as separate authoritative records", () => {
    useRuntimeFailureStore.getState().clearAll();
    const assistant = recordRuntimeFailure("assistant_turn", "turn-a", runtimeError("transport", "timeout", { requestId: "request-a", turnId: "turn-a" }));
    const refresh = recordRuntimeFailure("candidate_refresh", "candidate-a", runtimeError("candidate_persistence", "candidate_refresh_failed", { requestId: "candidate-a", turnId: "candidate-a" }));
    expect(useRuntimeFailureStore.getState().failures[assistant.failureKey]?.error.stage).toBe("transport");
    expect(useRuntimeFailureStore.getState().failures[refresh.failureKey]?.error.stage).toBe("candidate_persistence");
    useRuntimeFailureStore.getState().clear("candidate_refresh", "candidate-a");
    expect(useRuntimeFailureStore.getState().failures[assistant.failureKey]).toBeDefined();
  });
});
