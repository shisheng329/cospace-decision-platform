import {
  DECISION_INTENT_PROMPT_VERSION,
  type AssistantDecisionResponse,
  type DecisionAssistantRequestEnvelope
} from "@/domain/decision-assistant";
import { buildDecisionInterpreterMessages } from "@/engines/decision-engine/decision-interpreter-prompt";
import {
  DecisionAssistantValidationError,
  DecisionAssistantSemanticValidationError,
  type DecisionAssistantValidationDiagnostic,
  parseAssistantDecisionResponse,
  validateAssistantDecisionSemantics
} from "@/engines/decision-engine/assistant-schema";
import { applyMinimalClarificationPolicy } from "@/engines/decision-engine/semantic-policy";
import type { DecisionModelProvider, DecisionModelProviderCapabilities, DecisionModelProviderRequestOptions } from "@/engines/decision-engine/model-provider";

const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_MODEL = "deepseek-v4-flash";

type FetchLike = typeof fetch;
export type DecisionProviderDiagnosticEvent = {
  event: "attempt_start" | "response_received" | "validation_success" | "validation_failed";
  attempt: number;
  durationMs: number;
  status?: number;
  retryAfterMs?: number;
  failureKind?: "empty_content" | "invalid_json" | "schema_invalid" | "semantic_invalid";
  stage?: "response_decode" | "provider_schema" | "semantic_validation";
  code?: "empty_content" | "invalid_json" | "schema_invalid" | "semantic_invalid";
  validationIssueCategories?: string[];
  validationIssueFields?: string[];
  validationIssues?: DecisionAssistantValidationDiagnostic[];
};

type InterpreterOptions = {
  apiKey: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  totalBudgetMs?: number;
  firstAttemptMaxMs?: number;
  now?: () => number;
  onDiagnostic?: (event: DecisionProviderDiagnosticEvent) => void;
};

export type OpenAICompatibleDecisionProviderProfile = {
  providerId: string;
  modelId: string;
  baseUrl: string;
  apiKey: string;
  capabilities: DecisionModelProviderCapabilities;
  fetchImpl?: FetchLike;
  totalBudgetMs?: number;
  firstAttemptMaxMs?: number;
  now?: () => number;
  onDiagnostic?: (event: DecisionProviderDiagnosticEvent) => void;
};

type DeepSeekPayload = {
  choices?: Array<{ message?: { content?: string | null } }>;
};

export class DecisionAssistantServiceError extends Error {
  constructor(
    readonly code: "missing_configuration" | "authentication" | "rate_limited" | "timeout" | "network" | "service" | "invalid_json" | "empty_content" | "schema_invalid" | "repair_failed" | "semantic_invalid" | "invalid_response",
    readonly stage: "request" | "response" | "validation",
    message: string,
    readonly status?: number,
    readonly attempt?: number,
    readonly durationMs?: number,
    readonly rateLimitSource?: "provider",
    readonly retryAfterMs?: number,
    readonly validationIssues?: string[]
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

function validationFailureCode(error: unknown): "invalid_json" | "schema_invalid" | "semantic_invalid" {
  if (error instanceof SyntaxError) return "invalid_json";
  if (error instanceof DecisionAssistantSemanticValidationError) return "semantic_invalid";
  return "schema_invalid";
}

function diagnosticIssueCategories(error: unknown) {
  if (error instanceof SyntaxError) return ["invalid_json"];
  if (!(error instanceof DecisionAssistantValidationError)) return ["empty_content"];
  return [...new Set(error.issues.map((issue) => {
    if (issue.startsWith("unknown field")) return "unknown_field";
    if (issue.startsWith("invalid type")) return "invalid_type";
    if (issue.startsWith("invalid enum")) return "invalid_enum";
    if (issue.startsWith("unknown evidenceId")) return "unknown_evidence";
    if (issue.startsWith("unknown metricId")) return "unknown_metric";
    if (issue.startsWith("unknown regionId")) return "unknown_region";
    if (issue.startsWith("unknown displayCode")) return "unknown_display_code";
    if (issue.startsWith("explicit metric anchor")) return "explicit_metric_anchor_conflict";
    if (issue.startsWith("explicit spatial anchor")) return "explicit_spatial_anchor_conflict";
    if (issue.startsWith("explicitly negated region")) return "explicitly_negated_region";
    if (issue.startsWith("unsupported intent mode")) return "unsupported_intent_mode";
    return "schema_constraint";
  }))].slice(0, 12);
}

function diagnosticIssueFields(error: unknown) {
  if (error instanceof DecisionAssistantValidationError && error.diagnostics.length > 0) {
    return [...new Set(error.diagnostics.map((issue) => issue.path))].slice(0, 12);
  }
  if (!(error instanceof DecisionAssistantValidationError)) return undefined;
  const fields = error.issues.flatMap((issue) => {
    const match = /^unknown field at ([a-zA-Z0-9_.]+): ([a-zA-Z0-9_, -]+)$/.exec(issue);
    if (!match) return [];
    return match[2].split(",").map((field) => `${match[1]}:${field.trim()}`).filter((field) => /^[a-zA-Z0-9_.:-]+$/.test(field));
  });
  return fields.length > 0 ? [...new Set(fields)].slice(0, 12) : undefined;
}

function diagnosticValidationIssues(error: unknown) {
  if (!(error instanceof DecisionAssistantValidationError) || error.diagnostics.length === 0) return undefined;
  return error.diagnostics.slice(0, 12);
}

function validationDiagnosticStage(error: unknown): "response_decode" | "provider_schema" | "semantic_validation" {
  if (error instanceof SyntaxError) return "response_decode";
  if (error instanceof DecisionAssistantSemanticValidationError) return "semantic_validation";
  return "provider_schema";
}

function completionEndpoint(baseUrl: string) {
  const normalized = baseUrl.replace(/\/+$/, "");
  return normalized.endsWith("/chat/completions") ? normalized : `${normalized}/chat/completions`;
}

function modelRequestBody(request: DecisionAssistantRequestEnvelope, repairIssues: string[], profile: Pick<OpenAICompatibleDecisionProviderProfile, "modelId" | "capabilities">) {
  const promptMessages = buildDecisionInterpreterMessages(request, repairIssues);
  const messages = profile.capabilities.supportsSystemPrompt
    ? promptMessages
    : promptMessages.map((message, index) => index === 0 && message.role === "system"
      ? { role: "user" as const, content: `Provider instructions:\n${message.content}` }
      : message);
  return {
    model: profile.modelId,
    messages,
    ...(profile.capabilities.supportsJsonMode ? { response_format: { type: "json_object" } } : {}),
    ...(profile.capabilities.supportsThinkingControl ? { thinking: { type: "disabled" } } : {}),
    stream: false,
    temperature: 0,
    max_tokens: 1200
  };
}

async function interpretWithProfile(request: DecisionAssistantRequestEnvelope, profile: OpenAICompatibleDecisionProviderProfile, signal?: AbortSignal): Promise<AssistantDecisionResponse> {
  const options: InterpreterOptions = {
    apiKey: profile.apiKey,
    signal,
    fetchImpl: profile.fetchImpl,
    totalBudgetMs: profile.totalBudgetMs,
    firstAttemptMaxMs: profile.firstAttemptMaxMs,
    now: profile.now,
    onDiagnostic: profile.onDiagnostic
  };
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const totalBudgetMs = options.totalBudgetMs ?? 25_000;
  const firstAttemptMaxMs = options.firstAttemptMaxMs ?? 15_000;
  const startedAt = now();
  let repairIssues: string[] = [];
  let lastValidationError: unknown;
  let lastValidationCode: "invalid_json" | "schema_invalid" | "semantic_invalid" | undefined;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (options.signal?.aborted) throw options.signal.reason ?? new DOMException("Aborted", "AbortError");
    const remaining = totalBudgetMs - (now() - startedAt);
    if (remaining <= 0) throw new DecisionAssistantServiceError("timeout", "request", "Decision assistant request exceeded its total budget", undefined, attempt + 1, now() - startedAt);
    const attemptBudget = Math.max(1, attempt === 0 ? Math.min(firstAttemptMaxMs, remaining) : remaining);
    const attemptSignal = createAttemptSignal(options.signal, attemptBudget);
    options.onDiagnostic?.({ event: "attempt_start", attempt: attempt + 1, durationMs: now() - startedAt });
    try {
      const response = await fetchImpl(completionEndpoint(profile.baseUrl), {
        method: "POST",
        headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(modelRequestBody(request, repairIssues, profile)),
        signal: attemptSignal.signal
      });
      const retryDelay = response.status === 429 ? retryAfterMs(response) : undefined;
      options.onDiagnostic?.({ event: "response_received", attempt: attempt + 1, durationMs: now() - startedAt, status: response.status, retryAfterMs: retryDelay });
      if (!response.ok) {
        if (response.status === 429) {
          const delay = retryDelay;
          const retryRemaining = totalBudgetMs - (now() - startedAt);
          if (attempt === 0 && delay !== undefined && delay < retryRemaining) {
            await waitForRetry(delay, options.signal);
            repairIssues = ["the prior request was rate limited; return the complete JSON object"];
            continue;
          }
          throw new DecisionAssistantServiceError("rate_limited", "request", "Decision assistant rate limit exceeded", response.status, attempt + 1, now() - startedAt, "provider", delay);
        }
        if (response.status === 401 || response.status === 403) throw new DecisionAssistantServiceError("authentication", "request", "Decision assistant authentication failed", response.status, attempt + 1, now() - startedAt);
        throw new DecisionAssistantServiceError("service", "request", "Decision assistant service request failed", response.status, attempt + 1, now() - startedAt);
      }
      let payload: DeepSeekPayload;
      try {
        payload = await response.json() as DeepSeekPayload;
      } catch (error) {
        throw new DecisionAssistantServiceError(
          "invalid_json",
          "response",
          error instanceof Error ? error.message : "Decision provider returned invalid JSON",
          response.status,
          attempt + 1,
          now() - startedAt
        );
      }
      const content = payload.choices?.[0]?.message?.content?.trim();
      if (!content) {
        options.onDiagnostic?.({ event: "validation_failed", attempt: attempt + 1, durationMs: now() - startedAt, failureKind: "empty_content", stage: "response_decode", code: "empty_content", validationIssueCategories: ["empty_content"] });
        throw new DecisionAssistantServiceError("empty_content", "response", "Decision model returned empty content", response.status, attempt + 1, now() - startedAt);
      }
      try {
        const parsed = parseAssistantDecisionResponse(JSON.parse(content));
        const validated = validateAssistantDecisionSemantics(applyMinimalClarificationPolicy(parsed, request), request);
        options.onDiagnostic?.({ event: "validation_success", attempt: attempt + 1, durationMs: now() - startedAt });
        return validated;
      } catch (error) {
        if (!(error instanceof DecisionAssistantValidationError) && !(error instanceof SyntaxError)) throw error;
        options.onDiagnostic?.({
          event: "validation_failed",
          attempt: attempt + 1,
          durationMs: now() - startedAt,
          failureKind: validationFailureCode(error),
          stage: validationDiagnosticStage(error),
          code: validationFailureCode(error),
          validationIssueCategories: diagnosticIssueCategories(error),
          validationIssueFields: diagnosticIssueFields(error),
          validationIssues: diagnosticValidationIssues(error)
        });
        if (!profile.capabilities.supportsStructuredRepair) {
          throw new DecisionAssistantServiceError(validationFailureCode(error), "validation", error.message, undefined, attempt + 1, now() - startedAt);
        }
        lastValidationError = error;
        lastValidationCode = validationFailureCode(error);
        repairIssues = compactRepairIssues(error);
      }
    } catch (error) {
      if (attemptSignal.signal.aborted) {
        if (options.signal?.aborted) throw options.signal.reason ?? new DOMException("Aborted", "AbortError");
        throw new DecisionAssistantServiceError("timeout", "request", "Decision assistant attempt timed out", undefined, attempt + 1, now() - startedAt);
      }
      if (error instanceof DecisionAssistantServiceError) throw error;
      if (error instanceof DecisionAssistantValidationError || error instanceof SyntaxError) {
        if (!profile.capabilities.supportsStructuredRepair) {
          throw new DecisionAssistantServiceError(validationFailureCode(error), "validation", error.message, undefined, attempt + 1, now() - startedAt);
        }
        lastValidationError = error;
        lastValidationCode = validationFailureCode(error);
        repairIssues = compactRepairIssues(error);
      } else {
        throw new DecisionAssistantServiceError("network", "request", "Decision assistant service is unavailable", undefined, attempt + 1, now() - startedAt);
      }
    } finally {
      attemptSignal.cleanup();
    }
  }
  throw new DecisionAssistantServiceError(
    lastValidationCode === "semantic_invalid" ? "semantic_invalid" : "repair_failed",
    "validation",
    lastValidationError instanceof Error ? lastValidationError.message : "Decision assistant returned an invalid response",
    undefined,
    2,
    now() - startedAt,
    undefined,
    undefined,
    diagnosticIssueCategories(lastValidationError)
  );
}

export class OpenAICompatibleDecisionProvider implements DecisionModelProvider {
  readonly providerId: string;
  readonly modelId: string;
  readonly capabilities: DecisionModelProviderCapabilities;

  constructor(private readonly profile: OpenAICompatibleDecisionProviderProfile) {
    this.providerId = profile.providerId;
    this.modelId = profile.modelId;
    this.capabilities = profile.capabilities;
  }

  interpretTurn(request: DecisionAssistantRequestEnvelope, options: DecisionModelProviderRequestOptions = {}) {
    return interpretWithProfile(request, this.profile, options.signal);
  }
}

const deepSeekCapabilities: DecisionModelProviderCapabilities = {
  supportsJsonMode: true,
  supportsThinkingControl: true,
  supportsSystemPrompt: true,
  supportsStructuredRepair: true
};

export function createConfiguredDecisionProvider(environment: NodeJS.ProcessEnv = process.env, onDiagnostic?: (event: DecisionProviderDiagnosticEvent) => void) {
  const providerId = environment.DECISION_ASSISTANT_PROVIDER?.trim() || "deepseek";
  const modelId = environment.DECISION_ASSISTANT_MODEL?.trim() || (providerId === "deepseek" ? DEEPSEEK_MODEL : "");
  const baseUrl = environment.DECISION_ASSISTANT_BASE_URL?.trim() || (providerId === "deepseek" ? "https://api.deepseek.com" : "");
  const apiKey = environment.DECISION_ASSISTANT_API_KEY?.trim() || (providerId === "deepseek" ? environment.DEEPSEEK_API_KEY?.trim() : undefined);
  if (!modelId || !baseUrl || !apiKey) return undefined;
  return new OpenAICompatibleDecisionProvider({
    providerId,
    modelId,
    baseUrl,
    apiKey,
    onDiagnostic,
    capabilities: providerId === "deepseek" ? deepSeekCapabilities : {
      supportsJsonMode: true,
      supportsThinkingControl: false,
      supportsSystemPrompt: true,
      supportsStructuredRepair: true
    }
  });
}

export async function interpretDecisionRequest(request: DecisionAssistantRequestEnvelope, options: InterpreterOptions): Promise<AssistantDecisionResponse> {
  return interpretWithProfile(request, {
    providerId: "deepseek",
    modelId: DEEPSEEK_MODEL,
    baseUrl: "https://api.deepseek.com",
    apiKey: options.apiKey,
    capabilities: deepSeekCapabilities,
    fetchImpl: options.fetchImpl,
    totalBudgetMs: options.totalBudgetMs,
    firstAttemptMaxMs: options.firstAttemptMaxMs,
    now: options.now,
    onDiagnostic: options.onDiagnostic
  }, options.signal);
}

export const decisionInterpreterRuntime = {
  endpoint: DEEPSEEK_ENDPOINT,
  model: DEEPSEEK_MODEL,
  promptVersion: DECISION_INTENT_PROMPT_VERSION
} as const;
