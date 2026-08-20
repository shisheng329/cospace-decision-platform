import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST, resetDecisionAssistantRouteStateForTests } from "@/app/api/decision-assistant/route";
import { DecisionAssistantServiceError, interpretDecisionRequest, OpenAICompatibleDecisionProvider } from "@/app/api/decision-assistant/deepseek-server";
import { assistantRequestFixture } from "./fixtures/decision-assistant";

function deepSeekResponse(content: unknown, status = 200, headers?: HeadersInit) {
  return new Response(status === 200 ? JSON.stringify({ choices: [{ message: { content } }] }) : "", { status, headers: { "Content-Type": "application/json", ...headers } });
}

const validAnswer = JSON.stringify({
  type: "answer",
  message: "当前空间效率是较弱维度。",
  evidenceRefs: ["ev_dimension_spatial"],
  claims: [{ evidenceId: "ev_dimension_spatial", claimType: "weakness" }]
});

beforeEach(() => resetDecisionAssistantRouteStateForTests());

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.DECISION_ASSISTANT_PROVIDER;
  delete process.env.DECISION_ASSISTANT_MODEL;
  delete process.env.DECISION_ASSISTANT_BASE_URL;
  delete process.env.DECISION_ASSISTANT_API_KEY;
});

describe("DeepSeek decision interpreter", () => {
  it("uses the required model settings and returns a strict response", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => deepSeekResponse(validAnswer));
    const result = await interpretDecisionRequest(assistantRequestFixture(), { apiKey: "server-secret", fetchImpl });
    expect(result.type).toBe("answer");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: "deepseek-v4-flash", response_format: { type: "json_object" }, thinking: { type: "disabled" }, stream: false, temperature: 0, max_tokens: 1200 });
    expect(init?.headers).toMatchObject({ Authorization: "Bearer server-secret" });
  });

  it("uses a repair request instead of replaying an identical invalid request", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(deepSeekResponse('{"type":"answer","message":"x","evidenceRefs":[],"claims":[],"row":1}'))
      .mockResolvedValueOnce(deepSeekResponse(validAnswer));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl })).resolves.toMatchObject({ type: "answer" });
    const first = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const second = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    expect(first.messages).not.toEqual(second.messages);
    expect(second.messages.at(-1).content).toContain("unknown field");
    expect(second.messages.at(-1).content).not.toContain("DecisionAssistantValidationError");
  });

  it("reports structured schema diagnostics without model text, values, or sensitive field names", async () => {
    const diagnostics: Array<Record<string, unknown>> = [];
    const provider = new OpenAICompatibleDecisionProvider({
      providerId: "diagnostic",
      modelId: "diagnostic-model",
      baseUrl: "https://models.example.test/v1",
      apiKey: "secret",
      capabilities: { supportsJsonMode: true, supportsThinkingControl: false, supportsSystemPrompt: true, supportsStructuredRepair: true },
      fetchImpl: vi.fn<typeof fetch>()
        .mockResolvedValueOnce(deepSeekResponse('{"type":"answer","message":"private model text","evidenceRefs":"wrong type","claims":[],"secretToken":"private secret value"}'))
        .mockResolvedValueOnce(deepSeekResponse(validAnswer)),
      onDiagnostic: (event) => diagnostics.push(event as unknown as Record<string, unknown>)
    });
    await expect(provider.interpretTurn(assistantRequestFixture())).resolves.toMatchObject({ type: "answer" });
    const serialized = JSON.stringify(diagnostics);
    expect(serialized).toContain("unknown_field");
    expect(serialized).toContain("wrong_type");
    expect(serialized).toContain("evidenceRefs");
    expect(serialized).toContain("redacted");
    expect(serialized).toContain("provider_schema");
    expect(serialized).toContain("schema_invalid");
    expect(serialized).not.toContain("secretToken");
    expect(serialized).not.toContain("private secret value");
    expect(serialized).not.toContain("private model text");
  });

  it("reports both invalid attempts safely before returning repair_failed", async () => {
    const diagnostics: Array<Record<string, unknown>> = [];
    const provider = new OpenAICompatibleDecisionProvider({
      providerId: "diagnostic",
      modelId: "diagnostic-model",
      baseUrl: "https://models.example.test/v1",
      apiKey: "secret",
      capabilities: { supportsJsonMode: true, supportsThinkingControl: false, supportsSystemPrompt: true, supportsStructuredRepair: true },
      fetchImpl: vi.fn<typeof fetch>()
        .mockResolvedValueOnce(deepSeekResponse('{"type":"answer","message":"first private text","evidenceRefs":"wrong","claims":[]}'))
        .mockResolvedValueOnce(deepSeekResponse('{"type":"answer","message":"second private text","evidenceRefs":[],"claims":[],"authorization":"Bearer private"}')),
      onDiagnostic: (event) => diagnostics.push(event as unknown as Record<string, unknown>)
    });
    await expect(provider.interpretTurn(assistantRequestFixture())).rejects.toMatchObject({ code: "repair_failed", stage: "validation", attempt: 2 });
    const failures = diagnostics.filter((event) => event.event === "validation_failed");
    expect(failures).toHaveLength(2);
    expect(failures.map((event) => event.attempt)).toEqual([1, 2]);
    expect(failures.every((event) => event.stage === "provider_schema" && event.code === "schema_invalid")).toBe(true);
    const serialized = JSON.stringify(failures);
    expect(serialized).not.toContain("first private text");
    expect(serialized).not.toContain("second private text");
    expect(serialized).not.toContain("authorization");
    expect(serialized).not.toContain("Bearer private");
  });

  it("keeps generic OpenAI-compatible provider capabilities inside the adapter", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => deepSeekResponse(validAnswer));
    const provider = new OpenAICompatibleDecisionProvider({
      providerId: "generic",
      modelId: "generic-json-model",
      baseUrl: "https://models.example.test/v1",
      apiKey: "generic-secret",
      capabilities: { supportsJsonMode: true, supportsThinkingControl: false, supportsSystemPrompt: true, supportsStructuredRepair: true },
      fetchImpl
    });
    await expect(provider.interpretTurn(assistantRequestFixture())).resolves.toMatchObject({ type: "answer" });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    const body = JSON.parse(String(init?.body));
    expect(url).toBe("https://models.example.test/v1/chat/completions");
    expect(body.model).toBe("generic-json-model");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body).not.toHaveProperty("thinking");
  });

  it("adapts providers without system-message or structured-repair support", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => deepSeekResponse(validAnswer));
    const provider = new OpenAICompatibleDecisionProvider({
      providerId: "minimal-compatible",
      modelId: "minimal-model",
      baseUrl: "https://models.example.test/v1",
      apiKey: "generic-secret",
      capabilities: { supportsJsonMode: false, supportsThinkingControl: false, supportsSystemPrompt: false, supportsStructuredRepair: false },
      fetchImpl
    });
    await expect(provider.interpretTurn(assistantRequestFixture())).resolves.toMatchObject({ type: "answer" });
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.messages[0]).toMatchObject({ role: "user" });
    expect(body.messages[0].content).toContain("Provider instructions");
    expect(body).not.toHaveProperty("response_format");
  });

  it("retries a short 429 within budget and does not retry an ordinary 4xx", async () => {
    const rateLimitedFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(deepSeekResponse(null, 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(deepSeekResponse(validAnswer));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl: rateLimitedFetch })).resolves.toMatchObject({ type: "answer" });
    expect(rateLimitedFetch).toHaveBeenCalledTimes(2);

    const rejectedFetch = vi.fn<typeof fetch>(async () => deepSeekResponse(null, 401));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl: rejectedFetch })).rejects.toMatchObject({ code: "authentication", status: 401 });
    expect(rejectedFetch).toHaveBeenCalledTimes(1);

    const upstreamLimited = vi.fn<typeof fetch>(async () => deepSeekResponse(null, 429, { "Retry-After": "30" }));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl: upstreamLimited, totalBudgetMs: 10 })).rejects.toMatchObject({ code: "rate_limited", rateLimitSource: "provider", retryAfterMs: 30_000 });
  });

  it("honors abort and shared timeout failures", async () => {
    const controller = new AbortController();
    controller.abort(new DOMException("Cancelled", "AbortError"));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", signal: controller.signal, fetchImpl: vi.fn() })).rejects.toMatchObject({ name: "AbortError" });

    const hangingFetch = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl: hangingFetch, totalBudgetMs: 5, firstAttemptMaxMs: 5 })).rejects.toBeInstanceOf(DecisionAssistantServiceError);
  });
});

describe("decision assistant route", () => {
  it("keeps missing configuration product-safe and does not log user input", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const body = JSON.stringify(assistantRequestFixture({ message: "private user message" }));
    const response = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost" }, body }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: { code: "missing_configuration", message: "自然语言助手暂时不可用。" } });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private user message");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("DEEPSEEK_API_KEY");
  });

  it("rejects cross-origin and oversized requests before model access", async () => {
    const crossOrigin = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { Origin: "https://example.com", "Content-Type": "application/json" }, body: "{}" }));
    expect(crossOrigin.status).toBe(403);
    const oversized = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: "x".repeat(65 * 1024) }));
    expect(oversized.status).toBe(413);
  });

  it("identifies CoSpace local rate limiting separately from provider limiting", async () => {
    const body = JSON.stringify(assistantRequestFixture());
    for (let index = 0; index < 30; index += 1) {
      const response = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost", "x-real-ip": "rate-test" }, body }));
      expect(response.status).toBe(503);
    }
    const limited = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost", "x-real-ip": "rate-test" }, body }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    const failure = await limited.json();
    expect(failure).toMatchObject({ error: { code: "rate_limited", rateLimitSource: "local", message: "请求有些频繁，请稍后再试。" } });
    expect(failure.error.retryAfterMs).toBeGreaterThan(59_000);
  });

  it("records one browser Route and internal upstream attempts without logging the user message", async () => {
    process.env.DEEPSEEK_API_KEY = "server-secret";
    vi.stubEnv("NODE_ENV", "development");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => deepSeekResponse(validAnswer)));
    const body = JSON.stringify(assistantRequestFixture({ message: "private route message" }));
    const response = await POST(new Request("http://localhost/api/decision-assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost", "x-real-ip": "diagnostic-count" },
      body
    }));
    expect(response.status).toBe(200);
    const serialized = JSON.stringify(info.mock.calls);
    expect(serialized).toContain("routeRequestsInLast60s");
    expect(serialized).toContain("upstreamAttemptsInLast60s");
    expect(serialized).toContain("repairAttemptsInLast60s");
    expect(serialized).not.toContain("private route message");
  });

  it("correlates both schema-invalid attempts without logging request or response content", async () => {
    process.env.DEEPSEEK_API_KEY = "server-secret";
    vi.stubEnv("NODE_ENV", "development");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(deepSeekResponse('{"type":"answer","message":"first model text","evidenceRefs":"wrong","claims":[]}'))
      .mockResolvedValueOnce(deepSeekResponse('{"type":"answer","message":"second model text","evidenceRefs":[],"claims":[],"secretToken":"secret value"}')));
    const request = assistantRequestFixture({ message: "private user request" });
    const response = await POST(new Request("http://localhost/api/decision-assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost", "x-real-ip": "diagnostic-repair" },
      body: JSON.stringify(request)
    }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "repair_failed" } });
    const providerEvents = info.mock.calls
      .map((call) => call[1] as Record<string, unknown> | undefined)
      .filter((event): event is Record<string, unknown> => event?.event === "validation_failed" && event.failureKind === "schema_invalid");
    expect(providerEvents).toHaveLength(2);
    expect(providerEvents.map((event) => event.attempt)).toEqual([1, 2]);
    expect(providerEvents.every((event) => event.requestId === request.requestId && event.turnId === request.turnId)).toBe(true);
    expect(providerEvents.every((event) => event.stage === "provider_schema" && event.code === "schema_invalid")).toBe(true);
    const serialized = JSON.stringify(info.mock.calls);
    expect(serialized).toContain("redacted");
    expect(serialized).not.toContain("private user request");
    expect(serialized).not.toContain("first model text");
    expect(serialized).not.toContain("second model text");
    expect(serialized).not.toContain("secretToken");
    expect(serialized).not.toContain("secret value");
    expect(serialized).not.toContain("server-secret");
  });
});
