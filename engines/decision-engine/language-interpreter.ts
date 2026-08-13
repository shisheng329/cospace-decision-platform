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

const API_FAILURE_MAPPING: Record<DecisionAssistantApiFailure["error"]["code"], {
  stage: "request_validation" | "transport" | "response_decode" | "provider_schema" | "semantic_validation" | "unknown";
  recoverability: "none" | "retry" | "retry_with_local_fallback";
}> = {
  invalid_request: { stage: "request_validation", recoverability: "none" },
  missing_configuration: { stage: "transport", recoverability: "retry_with_local_fallback" },
  authentication: { stage: "transport", recoverability: "retry_with_local_fallback" },
  rate_limited: { stage: "transport", recoverability: "retry_with_local_fallback" },
  timeout: { stage: "transport", recoverability: "retry_with_local_fallback" },
  network: { stage: "transport", recoverability: "retry_with_local_fallback" },
  service: { stage: "transport", recoverability: "retry_with_local_fallback" },
  invalid_json: { stage: "response_decode", recoverability: "retry_with_local_fallback" },
  empty_content: { stage: "response_decode", recoverability: "retry_with_local_fallback" },
  schema_invalid: { stage: "provider_schema", recoverability: "retry_with_local_fallback" },
  repair_failed: { stage: "provider_schema", recoverability: "retry_with_local_fallback" },
  semantic_invalid: { stage: "semantic_validation", recoverability: "retry_with_local_fallback" },
  invalid_response: { stage: "provider_schema", recoverability: "retry_with_local_fallback" },
  unavailable: { stage: "unknown", recoverability: "retry" }
};

function isApiFailure(value: unknown): value is DecisionAssistantApiFailure {
  if (!value || typeof value !== "object" || !("error" in value)) return false;
  const error = (value as { error?: unknown }).error;
  return Boolean(error && typeof error === "object"
    && typeof (error as { code?: unknown }).code === "string"
    && typeof (error as { message?: unknown }).message === "string"
    && (error as { code: string }).code in API_FAILURE_MAPPING);
}

function isApiSuccess(value: unknown): value is DecisionAssistantApiSuccess {
  return Boolean(value && typeof value === "object" && "requestId" in value && "promptVersion" in value && "response" in value);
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
      throw runtimeError("transport", "network", identity, { cause: error, safeMessage: "\u81ea\u7136\u8bed\u8a00\u670d\u52a1\u6682\u65f6\u672a\u54cd\u5e94\uff0c\u8bf7\u91cd\u8bd5\u3002" });
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      throw runtimeError("response_decode", "invalid_json", identity, {
        cause: error,
        safeMessage: "\u81ea\u7136\u8bed\u8a00\u54cd\u5e94\u672a\u80fd\u8bfb\u53d6\uff0c\u8bf7\u91cd\u8bd5\u3002",
        httpStatus: response.status
      });
    }

    if (isApiFailure(payload)) {
      const mapping = API_FAILURE_MAPPING[payload.error.code];
      throw runtimeError(mapping.stage, payload.error.code, identity, {
        safeMessage: payload.error.message,
        recoverability: mapping.recoverability,
        httpStatus: response.status,
        rateLimitSource: payload.error.rateLimitSource,
        retryAfterMs: payload.error.retryAfterMs
      });
    }
    if (!response.ok || !isApiSuccess(payload)) {
      throw runtimeError("response_contract", "invalid_response", identity, {
        safeMessage: "\u81ea\u7136\u8bed\u8a00\u54cd\u5e94\u4e0d\u5b8c\u6574\uff0c\u8bf7\u91cd\u8bd5\u3002",
        httpStatus: response.status
      });
    }
    if (payload.requestId !== request.requestId || payload.promptVersion !== DECISION_INTENT_PROMPT_VERSION) {
      throw runtimeError("response_contract", "invalid_response", identity, {
        safeMessage: "\u81ea\u7136\u8bed\u8a00\u54cd\u5e94\u4e0d\u5b8c\u6574\uff0c\u8bf7\u91cd\u8bd5\u3002",
        httpStatus: response.status
      });
    }

    let parsed: AssistantDecisionResponse;
    try {
      parsed = parseAssistantDecisionResponse(payload.response);
    } catch (error) {
      throw runtimeError("provider_schema", "schema_invalid", identity, { cause: error, safeMessage: "\u81ea\u7136\u8bed\u8a00\u54cd\u5e94\u683c\u5f0f\u65e0\u6548\uff0c\u8bf7\u91cd\u8bd5\u3002" });
    }
    try {
      return validateAssistantDecisionSemantics(applyMinimalClarificationPolicy(parsed, request), request);
    } catch (error) {
      throw runtimeError("semantic_validation", "semantic_invalid", identity, { cause: error, safeMessage: "\u81ea\u7136\u8bed\u8a00\u7ed3\u679c\u672a\u901a\u8fc7\u8bed\u4e49\u6821\u9a8c\uff0c\u8bf7\u91cd\u8bd5\u3002" });
    }
  }
}
