import { NextResponse } from "next/server";
import type { DecisionAssistantApiFailure, DecisionAssistantApiSuccess } from "@/domain/decision-assistant";
import { DecisionAssistantValidationError, parseDecisionAssistantRequest } from "@/engines/decision-engine/assistant-schema";
import { createConfiguredDecisionProvider, DecisionAssistantServiceError, decisionInterpreterRuntime } from "./deepseek-server";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_CONCURRENT_REQUESTS = 4;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 10;
let activeRequests = 0;
const requestTimesByClient = new Map<string, number[]>();

function jsonFailure(code: DecisionAssistantApiFailure["error"]["code"], message: string, status: number) {
  return NextResponse.json<DecisionAssistantApiFailure>({ error: { code, message } }, { status });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

function withinRateLimit(key: string, now: number) {
  const recent = (requestTimesByClient.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now);
  requestTimesByClient.set(key, recent);
  return true;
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
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorMessage: error instanceof Error ? error.message : "Unknown decision assistant error"
  });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonFailure("invalid_request", "请求来源无效。", 403);
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) return jsonFailure("invalid_request", "请求内容过长。", 413);
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) return jsonFailure("rate_limited", "自然语言助手当前繁忙，请稍后重试。", 429);
  if (!withinRateLimit(clientKey(request), Date.now())) return jsonFailure("rate_limited", "自然语言助手当前繁忙，请稍后重试。", 429);

  let requestId: string | undefined;
  activeRequests += 1;
  try {
    const bodyText = await request.text();
    if (new TextEncoder().encode(bodyText).byteLength > MAX_BODY_BYTES) return jsonFailure("invalid_request", "请求内容过长。", 413);
    const parsed = parseDecisionAssistantRequest(JSON.parse(bodyText));
    requestId = parsed.requestId;
    const provider = createConfiguredDecisionProvider();
    if (!provider) {
      const error = new DecisionAssistantServiceError("missing_configuration", "request", "Missing server configuration");
      reportFailure(error, requestId);
      return jsonFailure("missing_configuration", "自然语言助手暂时不可用。", 503);
    }
    const response = await provider.interpretTurn(parsed, { signal: request.signal });
    return NextResponse.json<DecisionAssistantApiSuccess>({ requestId, promptVersion: decisionInterpreterRuntime.promptVersion, response });
  } catch (error) {
    reportFailure(error, requestId);
    if (error instanceof SyntaxError || error instanceof DecisionAssistantValidationError) return jsonFailure("invalid_request", "请求内容无效。", 400);
    if (error instanceof DecisionAssistantServiceError) {
      const status = error.code === "rate_limited" ? 429 : error.code === "timeout" ? 504 : error.code === "authentication" ? 502 : 503;
      return jsonFailure(error.code, error.code === "rate_limited" ? "自然语言助手当前繁忙，请稍后重试。" : "自然语言助手暂时不可用。", status);
    }
    return jsonFailure("unavailable", "自然语言助手暂时不可用。", 503);
  } finally {
    activeRequests -= 1;
  }
}
