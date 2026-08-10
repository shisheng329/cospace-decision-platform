import type {
  AssistantDecisionResponse,
  DecisionAssistantApiFailure,
  DecisionAssistantApiSuccess,
  DecisionAssistantRequestEnvelope
} from "@/domain/decision-assistant";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import { parseAssistantDecisionResponse, validateAssistantDecisionSemantics } from "./assistant-schema";
import { applyMinimalClarificationPolicy } from "./semantic-policy";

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
    const response = await this.fetchImpl("/api/decision-assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal
    });
    const payload = await response.json() as DecisionAssistantApiSuccess | DecisionAssistantApiFailure;
    if (!response.ok || "error" in payload) {
      const error = "error" in payload ? payload.error : { code: "unavailable" as const, message: "自然语言助手暂时不可用。" };
      throw new DecisionLanguageInterpreterError(error.code, error.message, error.rateLimitSource, error.retryAfterMs);
    }
    if (payload.requestId !== request.requestId || payload.promptVersion !== DECISION_INTENT_PROMPT_VERSION) {
      throw new DecisionLanguageInterpreterError("invalid_response", "方案已更新，请重新生成建议。");
    }
    const parsed = parseAssistantDecisionResponse(payload.response);
    return validateAssistantDecisionSemantics(applyMinimalClarificationPolicy(parsed, request), request);
  }
}
