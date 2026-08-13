import type { DecisionAssistantApiFailure } from "@/domain/decision-assistant";

export type DecisionAssistantRuntimeStage =
  | "context_build"
  | "request_validation"
  | "fingerprint"
  | "transport"
  | "response_decode"
  | "response_contract"
  | "provider_schema"
  | "semantic_validation"
  | "grounding"
  | "feasibility"
  | "planning"
  | "candidate_materialization"
  | "candidate_persistence"
  | "stale"
  | "unknown";

export type DecisionAssistantRecoverability =
  | "retry"
  | "retry_with_local_fallback"
  | "regenerate_current"
  | "none";

export type DecisionAssistantRuntimeErrorSnapshot = {
  stage: DecisionAssistantRuntimeStage;
  code: string;
  recoverability: DecisionAssistantRecoverability;
  requestId: string;
  turnId: string;
  safeMessage: string;
  httpStatus?: number;
  rateLimitSource?: "local" | "provider";
  retryAfterMs?: number;
};

export class DecisionAssistantRuntimeError extends Error {
  constructor(
    readonly stage: DecisionAssistantRuntimeStage,
    readonly code: string,
    readonly recoverability: DecisionAssistantRecoverability,
    readonly requestId: string,
    readonly turnId: string,
    readonly safeMessage: string,
    readonly metadata?: {
      httpStatus?: number;
      rateLimitSource?: "local" | "provider";
      retryAfterMs?: number;
      cause?: unknown;
    }
  ) {
    super(safeMessage, { cause: metadata?.cause });
    this.name = "DecisionAssistantRuntimeError";
  }

  snapshot(): DecisionAssistantRuntimeErrorSnapshot {
    return {
      stage: this.stage,
      code: this.code,
      recoverability: this.recoverability,
      requestId: this.requestId,
      turnId: this.turnId,
      safeMessage: this.safeMessage,
      ...(this.metadata?.httpStatus === undefined ? {} : { httpStatus: this.metadata.httpStatus }),
      ...(this.metadata?.rateLimitSource === undefined ? {} : { rateLimitSource: this.metadata.rateLimitSource }),
      ...(this.metadata?.retryAfterMs === undefined ? {} : { retryAfterMs: this.metadata.retryAfterMs })
    };
  }
}

export const UNKNOWN_RUNTIME_MESSAGE = "这次请求没有成功，请重试。";

export function runtimeError(
  stage: DecisionAssistantRuntimeStage,
  code: string,
  identity: { requestId: string; turnId?: string },
  options?: {
    recoverability?: DecisionAssistantRecoverability;
    safeMessage?: string;
    httpStatus?: number;
    rateLimitSource?: "local" | "provider";
    retryAfterMs?: number;
    cause?: unknown;
  }
) {
  const interpretationFailure = stage === "transport" || stage === "response_decode" || stage === "response_contract" || stage === "provider_schema" || stage === "semantic_validation";
  return new DecisionAssistantRuntimeError(
    stage,
    code,
    options?.recoverability ?? (stage === "stale" ? "regenerate_current" : interpretationFailure ? "retry_with_local_fallback" : "retry"),
    identity.requestId,
    identity.turnId ?? identity.requestId,
    options?.safeMessage ?? (stage === "stale" ? "方案已更新，请基于最新方案重新生成。" : UNKNOWN_RUNTIME_MESSAGE),
    {
      cause: options?.cause,
      httpStatus: options?.httpStatus,
      rateLimitSource: options?.rateLimitSource,
      retryAfterMs: options?.retryAfterMs
    }
  );
}

export function classifyRuntimeError(
  error: unknown,
  identity: { requestId: string; turnId?: string },
  fallbackStage: DecisionAssistantRuntimeStage
) {
  if (error instanceof DecisionAssistantRuntimeError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const contextDataCode = error instanceof Error && error.name === "DecisionContextDataError" && "code" in error
    ? String((error as Error & { code: string }).code)
    : undefined;
  const fingerprint = message.startsWith("DECISION_FINGERPRINT_");
  const schema = error instanceof Error && (error.name === "DecisionSchemaValidationError" || error.name === "ZodError");
  return runtimeError(
    fingerprint ? "fingerprint" : fallbackStage,
    contextDataCode ?? (fingerprint ? message.split(":", 1)[0] : schema ? "context_schema_invalid" : "unexpected_runtime_error"),
    identity,
    { cause: error }
  );
}

export type AssistantFailureKind = DecisionAssistantApiFailure["error"]["code"] | "stale_context" | "runtime_error";

export function projectFailureKind(error: DecisionAssistantRuntimeError): AssistantFailureKind {
  if (error.stage === "stale") return "stale_context";
  const known = new Set<DecisionAssistantApiFailure["error"]["code"]>([
    "unavailable", "invalid_request", "missing_configuration", "authentication", "rate_limited", "timeout",
    "network", "service", "invalid_json", "empty_content", "schema_invalid", "repair_failed", "semantic_invalid", "invalid_response"
  ]);
  return known.has(error.code as DecisionAssistantApiFailure["error"]["code"])
    ? error.code as DecisionAssistantApiFailure["error"]["code"]
    : "runtime_error";
}

export function runtimeErrorFromSnapshot(snapshot: DecisionAssistantRuntimeErrorSnapshot) {
  return new DecisionAssistantRuntimeError(
    snapshot.stage,
    snapshot.code,
    snapshot.recoverability,
    snapshot.requestId,
    snapshot.turnId,
    snapshot.safeMessage,
    {
      httpStatus: snapshot.httpStatus,
      rateLimitSource: snapshot.rateLimitSource,
      retryAfterMs: snapshot.retryAfterMs
    }
  );
}
