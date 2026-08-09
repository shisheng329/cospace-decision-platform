import {
  DECISION_INTENT_PROMPT_VERSION,
  type AssistantDecisionResponse,
  type DecisionAssistantRequestEnvelope
} from "@/domain/decision-assistant";
import { buildDecisionInterpreterMessages } from "@/engines/decision-engine/decision-interpreter-prompt";
import {
  DecisionAssistantValidationError,
  parseAssistantDecisionResponse,
  validateAssistantDecisionSemantics
} from "@/engines/decision-engine/assistant-schema";
import { applyMinimalClarificationPolicy } from "@/engines/decision-engine/semantic-policy";

const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_MODEL = "deepseek-v4-flash";

type FetchLike = typeof fetch;
type InterpreterOptions = {
  apiKey: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  totalBudgetMs?: number;
  firstAttemptMaxMs?: number;
  now?: () => number;
};

type DeepSeekPayload = {
  choices?: Array<{ message?: { content?: string | null } }>;
};

export class DecisionAssistantServiceError extends Error {
  constructor(
    readonly code: "unavailable" | "rate_limited" | "timeout" | "invalid_response",
    readonly stage: "request" | "response" | "validation",
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "DecisionAssistantServiceError";
  }
}

function createAttemptSignal(parent: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason);
  if (parent?.aborted) abort();
  else parent?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeout);
      parent?.removeEventListener("abort", abort);
    }
  };
}

function retryAfterMs(response: Response) {
  const value = response.headers.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

async function waitForRetry(delayMs: number, signal?: AbortSignal) {
  if (delayMs <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(resolve, delayMs);
    const abort = () => {
      clearTimeout(timeout);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function compactRepairIssues(error: unknown) {
  if (error instanceof DecisionAssistantValidationError) return error.issues;
  if (error instanceof SyntaxError) return ["invalid JSON object"];
  return ["empty content"];
}

function modelRequestBody(request: DecisionAssistantRequestEnvelope, repairIssues: string[]) {
  return {
    model: DEEPSEEK_MODEL,
    messages: buildDecisionInterpreterMessages(request, repairIssues),
    response_format: { type: "json_object" },
    thinking: { type: "disabled" },
    stream: false,
    temperature: 0,
    max_tokens: 1200
  };
}

export async function interpretDecisionRequest(request: DecisionAssistantRequestEnvelope, options: InterpreterOptions): Promise<AssistantDecisionResponse> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const totalBudgetMs = options.totalBudgetMs ?? 25_000;
  const firstAttemptMaxMs = options.firstAttemptMaxMs ?? 15_000;
  const startedAt = now();
  let repairIssues: string[] = [];
  let lastValidationError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (options.signal?.aborted) throw options.signal.reason ?? new DOMException("Aborted", "AbortError");
    const remaining = totalBudgetMs - (now() - startedAt);
    if (remaining <= 0) throw new DecisionAssistantServiceError("timeout", "request", "Decision assistant request exceeded its total budget");
    const attemptBudget = Math.max(1, attempt === 0 ? Math.min(firstAttemptMaxMs, remaining) : remaining);
    const attemptSignal = createAttemptSignal(options.signal, attemptBudget);
    try {
      const response = await fetchImpl(DEEPSEEK_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(modelRequestBody(request, repairIssues)),
        signal: attemptSignal.signal
      });
      if (!response.ok) {
        if (response.status === 429) {
          const delay = retryAfterMs(response);
          const retryRemaining = totalBudgetMs - (now() - startedAt);
          if (attempt === 0 && delay !== undefined && delay < retryRemaining) {
            await waitForRetry(delay, options.signal);
            repairIssues = ["the prior request was rate limited; return the complete JSON object"];
            continue;
          }
          throw new DecisionAssistantServiceError("rate_limited", "request", "Decision assistant rate limit exceeded", response.status);
        }
        throw new DecisionAssistantServiceError("unavailable", "request", "Decision assistant service request failed", response.status);
      }
      const payload = await response.json() as DeepSeekPayload;
      const content = payload.choices?.[0]?.message?.content?.trim();
      if (!content) throw new DecisionAssistantValidationError("DeepSeek returned empty content", ["empty content"]);
      try {
        const parsed = parseAssistantDecisionResponse(JSON.parse(content));
        return validateAssistantDecisionSemantics(applyMinimalClarificationPolicy(parsed, request), request);
      } catch (error) {
        if (!(error instanceof DecisionAssistantValidationError) && !(error instanceof SyntaxError)) throw error;
        lastValidationError = error;
        repairIssues = compactRepairIssues(error);
      }
    } catch (error) {
      if (attemptSignal.signal.aborted) {
        if (options.signal?.aborted) throw options.signal.reason ?? new DOMException("Aborted", "AbortError");
        throw new DecisionAssistantServiceError("timeout", "request", "Decision assistant attempt timed out");
      }
      if (error instanceof DecisionAssistantServiceError) throw error;
      if (error instanceof DecisionAssistantValidationError || error instanceof SyntaxError) {
        lastValidationError = error;
        repairIssues = compactRepairIssues(error);
      } else {
        throw new DecisionAssistantServiceError("unavailable", "request", "Decision assistant service is unavailable");
      }
    } finally {
      attemptSignal.cleanup();
    }
  }
  throw new DecisionAssistantServiceError(
    "invalid_response",
    "validation",
    lastValidationError instanceof Error ? lastValidationError.message : "Decision assistant returned an invalid response"
  );
}

export const decisionInterpreterRuntime = {
  endpoint: DEEPSEEK_ENDPOINT,
  model: DEEPSEEK_MODEL,
  promptVersion: DECISION_INTENT_PROMPT_VERSION
} as const;
