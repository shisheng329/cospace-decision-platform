import { NextResponse } from "next/server";
import type { DecisionAssistantApiFailure, DecisionAssistantApiSuccess } from "@/domain/decision-assistant";
import { DecisionAssistantValidationError, parseDecisionAssistantRequest } from "@/engines/decision-engine/assistant-schema";
import { createConfiguredDecisionProvider, DecisionAssistantServiceError, decisionInterpreterRuntime } from "./deepseek-server";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_CONCURRENT_REQUESTS = 4;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;
let activeRequests = 0;
const requestTimesByClient = new Map<string, number[]>();
const upstreamAttemptTimesByClient = new Map<string, number[]>();
const repairAttemptTimesByClient = new Map<string, number[]>();

function jsonFailure(
  code: DecisionAssistantApiFailure["error"]["code"],
  message: string,
  status: number,
  metadata?: Pick<DecisionAssistantApiFailure["error"], "rateLimitSource" | "retryAfterMs">
) {
  const headers = metadata?.retryAfterMs !== undefined
    ? { "Retry-After": String(Math.max(1, Math.ceil(metadata.retryAfterMs / 1000))) }
    : undefined;
  return NextResponse.json<DecisionAssistantApiFailure>({ error: { code, message, ...metadata } }, { status, headers });
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    const originUrl = new URL(origin);
    const requestUrl = new URL(request.url);
    const requestHost = (request.headers.get("host") ?? requestUrl.host).toLowerCase();
    const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const requestProtocol = forwardedProtocol ? `${forwardedProtocol}:` : requestUrl.protocol;

    return originUrl.host.toLowerCase() === requestHost && originUrl.protocol === requestProtocol;
  } catch {
    return false;
  }
}

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

function takeRateLimitSlot(key: string, now: number) {
  const recent = (requestTimesByClient.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    const retryAfterMs = Math.max(1, RATE_WINDOW_MS - (now - (recent[0] ?? now)));
    return { allowed: false, requestsInLast60s: recent.length, retryAfterMs };
  }
  recent.push(now);
  requestTimesByClient.set(key, recent);
  return { allowed: true, requestsInLast60s: recent.length, retryAfterMs: undefined };
}

function recordRollingEvent(store: Map<string, number[]>, key: string, now: number) {
  const recent = (store.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  recent.push(now);
  store.set(key, recent);
  return recent.length;
}

function rollingEventCount(store: Map<string, number[]>, key: string, now: number) {
  const recent = (store.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  store.set(key, recent);
  return recent.length;
}

function reportLifecycle(event: string, metadata: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "development") return;
  console.info("[decision-assistant-lifecycle]", { event, ...metadata });
}

function reportFailure(error: unknown, requestId?: string) {
  if (process.env.NODE_ENV === "production") return;
  console.warn("[decision-assistant-server]", {
    promptVersion: decisionInterpreterRuntime.promptVersion,
    requestId,
    code: error instanceof DecisionAssistantServiceError ? error.code : error instanceof DecisionAssistantValidationError ? error.code : "UNKNOWN",
    stage: error instanceof DecisionAssistantServiceError ? error.stage : "request",
    status: error instanceof DecisionAssistantServiceError ? error.status : undefined,
    providerId: process.env.DECISION_ASSISTANT_PROVIDER?.trim() || "deepseek",
    modelId: process.env.DECISION_ASSISTANT_MODEL?.trim() || "deepseek-v4-flash",
    attempt: error instanceof DecisionAssistantServiceError ? error.attempt : undefined,
    durationMs: error instanceof DecisionAssistantServiceError ? error.durationMs : undefined,
    rateLimitSource: error instanceof DecisionAssistantServiceError ? error.rateLimitSource : undefined,
    retryAfterMs: error instanceof DecisionAssistantServiceError ? error.retryAfterMs : undefined,
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorMessage: error instanceof Error ? error.message : "Unknown decision assistant error",
    validationIssues: error instanceof DecisionAssistantValidationError ? error.issues : undefined,
    validationDiagnostics: error instanceof DecisionAssistantValidationError ? error.diagnostics : undefined
  });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonFailure("invalid_request", "请求来源无效。", 403);
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) return jsonFailure("invalid_request", "请求内容过长。", 413);
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) return jsonFailure("rate_limited", "请求有些频繁，请稍后再试。", 429, { rateLimitSource: "local", retryAfterMs: 1000 });

  let requestId: string | undefined;
  let lifecycleBase: Record<string, unknown> | undefined;
  activeRequests += 1;
  try {
    const bodyText = await request.text();
    const bodyBytes = new TextEncoder().encode(bodyText).byteLength;
    if (bodyBytes > MAX_BODY_BYTES) return jsonFailure("invalid_request", "请求内容过长。", 413);
    const parsed = parseDecisionAssistantRequest(JSON.parse(bodyText));
    requestId = parsed.requestId;
    const key = clientKey(request);
    const now = Date.now();
    const routeRate = takeRateLimitSlot(key, now);
    const turnIndex = Math.floor(parsed.recentConversation.length / 2) + 1;
    lifecycleBase = {
      requestId,
      turnId: parsed.turnId,
      recoveryOfRequestId: parsed.recoveryOfRequestId,
      turnIndex,
      bodyBytes,
      historyMessageCount: parsed.recentConversation.length,
      historyCharacterCount: parsed.recentConversation.reduce((total, message) => total + message.content.length, 0),
      routeRequestsInLast60s: routeRate.requestsInLast60s,
      upstreamAttemptsInLast60s: rollingEventCount(upstreamAttemptTimesByClient, key, now),
      repairAttemptsInLast60s: rollingEventCount(repairAttemptTimesByClient, key, now),
      providerId: process.env.DECISION_ASSISTANT_PROVIDER?.trim() || "deepseek",
      modelId: process.env.DECISION_ASSISTANT_MODEL?.trim() || "deepseek-v4-flash"
    };
    reportLifecycle("route_start", lifecycleBase);
    if (!routeRate.allowed) {
      reportLifecycle("route_rate_limited", { ...lifecycleBase, rateLimitSource: "local", retryAfterMs: routeRate.retryAfterMs });
      return jsonFailure("rate_limited", "请求有些频繁，请稍后再试。", 429, { rateLimitSource: "local", retryAfterMs: routeRate.retryAfterMs });
    }
    const provider = createConfiguredDecisionProvider(process.env, (event) => {
      const eventAt = Date.now();
      const upstreamAttemptsInLast60s = event.event === "attempt_start"
        ? recordRollingEvent(upstreamAttemptTimesByClient, key, eventAt)
        : rollingEventCount(upstreamAttemptTimesByClient, key, eventAt);
      const repairAttemptsInLast60s = event.event === "attempt_start" && event.attempt > 1
        ? recordRollingEvent(repairAttemptTimesByClient, key, eventAt)
        : rollingEventCount(repairAttemptTimesByClient, key, eventAt);
      reportLifecycle("provider", { ...lifecycleBase, ...event, upstreamAttemptsInLast60s, repairAttemptsInLast60s });
    });
    if (!provider) {
      const error = new DecisionAssistantServiceError("missing_configuration", "request", "Missing server configuration");
      reportFailure(error, requestId);
      return jsonFailure("missing_configuration", "自然语言助手暂时不可用。", 503);
    }
    const response = await provider.interpretTurn(parsed, { signal: request.signal });
    reportLifecycle("route_success", lifecycleBase);
    return NextResponse.json<DecisionAssistantApiSuccess>({ requestId, promptVersion: decisionInterpreterRuntime.promptVersion, response });
  } catch (error) {
    if (lifecycleBase) {
      reportLifecycle("route_failure", {
        ...lifecycleBase,
        failureKind: error instanceof DecisionAssistantServiceError ? error.code : error instanceof DecisionAssistantValidationError ? "invalid_request" : "unavailable",
        stage: error instanceof DecisionAssistantServiceError ? error.stage : "request",
        status: error instanceof DecisionAssistantServiceError ? error.status : undefined,
        rateLimitSource: error instanceof DecisionAssistantServiceError ? error.rateLimitSource : undefined,
        retryAfterMs: error instanceof DecisionAssistantServiceError ? error.retryAfterMs : undefined
      });
    }
    reportFailure(error, requestId);
    if (error instanceof SyntaxError || error instanceof DecisionAssistantValidationError) return jsonFailure("invalid_request", "请求内容无效。", 400);
    if (error instanceof DecisionAssistantServiceError) {
      const status = error.code === "rate_limited" ? 429 : error.code === "timeout" ? 504 : error.code === "authentication" ? 502 : 503;
      const safeMessage = error.code === "rate_limited"
        ? "\u667a\u80fd\u52a9\u624b\u5f53\u524d\u8bf7\u6c42\u8f83\u591a\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002"
        : error.code === "invalid_json" || error.code === "empty_content"
          ? "\u81ea\u7136\u8bed\u8a00\u54cd\u5e94\u672a\u80fd\u8bfb\u53d6\uff0c\u8bf7\u91cd\u8bd5\u3002"
          : error.code === "schema_invalid" || error.code === "repair_failed"
            ? "\u81ea\u7136\u8bed\u8a00\u54cd\u5e94\u683c\u5f0f\u65e0\u6548\uff0c\u8bf7\u91cd\u8bd5\u3002"
            : error.code === "semantic_invalid"
              ? semanticInvalidMessage(error.validationIssues)
              : "\u81ea\u7136\u8bed\u8a00\u52a9\u624b\u6682\u65f6\u4e0d\u53ef\u7528\u3002";
      return jsonFailure(
        error.code,
        safeMessage,
        status,
        error.code === "rate_limited" ? { rateLimitSource: error.rateLimitSource ?? "provider", retryAfterMs: error.retryAfterMs } : undefined
      );
    }
    return jsonFailure("unavailable", "自然语言助手暂时不可用。", 503);
  } finally {
    activeRequests -= 1;
  }
}

export function resetDecisionAssistantRouteStateForTests() {
  activeRequests = 0;  requestTimesByClient.clear();
  upstreamAttemptTimesByClient.clear();
  repairAttemptTimesByClient.clear();
}

export function semanticInvalidMessage(validationIssues: string[] | undefined) {
  const issues = validationIssues ?? [];
  if (issues.includes("unknown_metric")) {
    return "我暂时没能在当前方案中可靠对应你提到的指标，请换用指标面板里出现的名称（如绿化率、日照条件），或直接说明想调整的区域和对象。";
  }
  if (issues.includes("unknown_region")) {
    return "我暂时无法定位你提到的区域，请使用场地中的区域名称，或\u201c中央、北侧、东侧\u201d等方位说法。";
  }
  if (issues.includes("explicitly_negated_region") || issues.includes("explicit_spatial_anchor_conflict")) {
    return "你消息里的方位和我理解的结果有冲突（例如\u201c正东\u201d与\u201c东南\u201d同时出现，或目标落在你明确排除的区域）。请用肯定的说法重新表达目标区域。";
  }
  if (issues.includes("explicit_metric_anchor_conflict")) {
    return "这次理解没有完整保留你明确提到的指标，已自动重新理解；如果仍然失败，请换一种说法点名该指标。";
  }
  if (issues.includes("unknown_display_code")) {
    return "你提到的对象代号在画布上不存在，请使用画布中的正式显示代号（例如 A1）。";
  }
  return "自然语言结果未通过语义校验，请重试。";
}
