import {
  DECISION_INTENT_PROMPT_VERSION,
  type AssistantDecisionResponse,
  type DecisionAssistantApiFailure,
  type DecisionAssistantApiSuccess
} from "../domain/decision-assistant";

export function createDecisionAssistantSuccessEnvelope(
  request: { requestId: string },
  response: AssistantDecisionResponse
): DecisionAssistantApiSuccess {
  return {
    requestId: request.requestId,
    promptVersion: DECISION_INTENT_PROMPT_VERSION,
    response
  };
}

export function createDecisionAssistantFailureEnvelope(
  code: DecisionAssistantApiFailure["error"]["code"],
  message = "自然语言助手暂时不可用。",
  metadata?: Pick<DecisionAssistantApiFailure["error"], "rateLimitSource" | "retryAfterMs">
): DecisionAssistantApiFailure {
  return {
    error: {
      code,
      message,
      ...metadata
    }
  };
}
