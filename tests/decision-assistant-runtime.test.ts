import { describe, expect, it, vi } from "vitest";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import { RemoteDecisionLanguageInterpreter } from "@/engines/decision-engine/language-interpreter";
import { DecisionAssistantRuntimeError, classifyRuntimeError, projectFailureKind, runtimeError } from "@/engines/decision-engine/runtime-error";
import { assistantRequestFixture } from "./fixtures/decision-assistant";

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
    expect(envelope).toMatchObject({ stage: "provider_schema", code: "invalid_response" });

    const semantic = await rejectedStage(vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      requestId: assistantRequest.requestId,
      promptVersion: DECISION_INTENT_PROMPT_VERSION,
      response: { type: "answer", message: "invented evidence", evidenceRefs: ["missing"], claims: [] }
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    expect(semantic).toMatchObject({ stage: "semantic_validation", code: "invalid_response" });

    const unknown = classifyRuntimeError(new TypeError("boom"), assistantRequest, "unknown");
    expect(unknown).toMatchObject({ stage: "unknown", safeMessage: "这次请求没有成功，请重试。" });
    expect(projectFailureKind(unknown)).toBe("runtime_error");
  });

  it("derives recovery from stage and never offers local parsing for local pipeline failures", () => {
    for (const stage of ["context_build", "fingerprint", "grounding", "feasibility", "planning", "candidate_materialization", "candidate_persistence", "unknown"] as const) {
      expect(runtimeError(stage, "test", assistantRequest).recoverability).toBe("retry");
    }
    expect(runtimeError("stale", "stale_context", assistantRequest).recoverability).toBe("regenerate_current");
  });
});
