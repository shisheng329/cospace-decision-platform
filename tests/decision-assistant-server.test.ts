import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/decision-assistant/route";
import { DecisionAssistantServiceError, interpretDecisionRequest } from "@/app/api/decision-assistant/deepseek-server";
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

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.DEEPSEEK_API_KEY;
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

  it("retries a short 429 within budget and does not retry an ordinary 4xx", async () => {
    const rateLimitedFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(deepSeekResponse(null, 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(deepSeekResponse(validAnswer));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl: rateLimitedFetch })).resolves.toMatchObject({ type: "answer" });
    expect(rateLimitedFetch).toHaveBeenCalledTimes(2);

    const rejectedFetch = vi.fn<typeof fetch>(async () => deepSeekResponse(null, 401));
    await expect(interpretDecisionRequest(assistantRequestFixture(), { apiKey: "secret", fetchImpl: rejectedFetch })).rejects.toMatchObject({ code: "unavailable", status: 401 });
    expect(rejectedFetch).toHaveBeenCalledTimes(1);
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
    await expect(response.json()).resolves.toEqual({ error: { code: "unavailable", message: "自然语言助手暂时不可用。" } });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private user message");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("DEEPSEEK_API_KEY");
  });

  it("rejects cross-origin and oversized requests before model access", async () => {
    const crossOrigin = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { Origin: "https://example.com", "Content-Type": "application/json" }, body: "{}" }));
    expect(crossOrigin.status).toBe(403);
    const oversized = await POST(new Request("http://localhost/api/decision-assistant", { method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: "x".repeat(65 * 1024) }));
    expect(oversized.status).toBe(413);
  });
});
