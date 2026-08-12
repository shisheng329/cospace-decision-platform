import type {
  AssistantDecisionResponse,
  DecisionAssistantApiFailure,
  DecisionAssistantApiSuccess,
  DecisionAssistantRequestEnvelope
} from "@/domain/decision-assistant";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import { parseAssistantDecisionResponse, validateAssistantDecisionSemantics } from "./assistant-schema";
import { applyMinimalClarificationPolicy } from "./semantic-policy";
import { runtimeError } from "./runtime-error";

export interface DecisionLanguageInterpreter {
  interpret(request: DecisionAssistantRequestEnvelope, signal: AbortSignal): Promise<AssistantDecisionResponse>;
}

export class DecisionLanguageInterpreterError extends Error {
  constructor(
    readonly code: DecisionAssistantApiFailure["error"]["code"],
    message: string,
    readonly rateLimitSource?: "local" | "provider",
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "DecisionLanguageInterpreterError";
  }
}

export class RemoteDecisionLanguageInterpreter implements DecisionLanguageInterpreter {
  constructor(private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {}

  async interpret(request: DecisionAssistantRequestEnvelope, signal: AbortSignal) {
    const identity = { requestId: request.requestId, turnId: request.turnId };
    let response: Response;
    try {
      response = await this.fetchImpl("/api/decision-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw runtimeError("transport", "network", identity, { cause: error, safeMessage: "自然语言服务暂时未响应，请重试。" });
    }
    let payload: DecisionAssistantApiSuccess | DecisionAssistantApiFailure;
    try {
      payload = await response.json() as DecisionAssistantApiSuccess | DecisionAssistantApiFailure;
    } catch (error) {
      throw runtimeError("response_decode", "invalid_json", identity, { cause: error, safeMessage: "自然语言响应未能读取，请重试。" });
    }
    if (!response.ok || "error" in payload) {
      const error = "error" in payload ? payload.error : { code: "unavailable" as const, message: "自然语言助手暂时不可用。" };
      throw runtimeError("transport", error.code, identity, {
        safeMessage: error.message,
        recoverability: error.code === "invalid_request" ? "none" : "retry_with_local_fallback"
      });
    }
    if (payload.requestId !== request.requestId || payload.promptVersion !== DECISION_INTENT_PROMPT_VERSION) {
      throw runtimeError("provider_schema", "invalid_response", identity, { safeMessage: "自然语言响应不完整，请重试。" });
    }
    let parsed: AssistantDecisionResponse;
    try {
      parsed = parseAssistantDecisionResponse(payload.response);
    } catch (error) {
      throw runtimeError("provider_schema", "schema_invalid", identity, { cause: error, safeMessage: "自然语言响应格式无效，请重试。" });
    }
    try {
      return validateAssistantDecisionSemantics(applyMinimalClarificationPolicy(parsed, request), request);
    } catch (error) {
      throw runtimeError("semantic_validation", "invalid_response", identity, { cause: error, safeMessage: "自然语言结果未通过语义校验，请重试。" });
    }
  }
}
