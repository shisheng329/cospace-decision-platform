import { expect, test, type Page, type Route } from "@playwright/test";
import type { AssistantDecisionResponse } from "../domain/decision-assistant";
import { createDecisionAssistantFailureEnvelope, createDecisionAssistantSuccessEnvelope } from "./decision-assistant-api-mocks";

const studioPath = "/projects/dtwin-student-community/studio";
const unexpectedBrowserMessages: string[] = [];
const runtimeDiagnostics: string[] = [];
const directModelRequests: string[] = [];

type MockMode = "intent" | "executable" | "clarification" | "answer" | "remove";

function responseFor(request: Record<string, unknown>, mode: MockMode = "intent"): AssistantDecisionResponse {
  const semantic = request.semanticContext as {
    references?: Array<{ displayCode: string }>;
    regions?: Array<{ regionId: string }>;
    evaluation?: { dimensions?: Array<{ metricId: string; evidenceId: string }> };
    analysis?: Array<{ metricId: string; evidenceId: string }>;
    evidenceCatalog?: Array<{ evidenceId: string }>;
    metricCatalog?: Array<{ metricId: string }>;
  };
  const requestedCode = typeof request.message === "string" ? request.message.match(/[A-Z]+\d+/i)?.[0]?.toUpperCase() : undefined;
  const displayCode = semantic.references?.find((reference) => reference.displayCode === requestedCode)?.displayCode;
  const publicSpaceRequested = typeof request.message === "string" && request.message.includes("公共空间");
  const metric = publicSpaceRequested && semantic.metricCatalog?.some((item) => item.metricId === "public-open-space-ratio")
    ? "public-open-space-ratio"
    : semantic.evaluation?.dimensions?.[0]?.metricId ?? "spatial-efficiency";
  const evidenceId = semantic.evaluation?.dimensions?.[0]?.evidenceId ?? semantic.evidenceCatalog?.[0]?.evidenceId;
  if (mode === "clarification") return { type: "clarification", message: "请告诉我“它”指哪个正式单元。", missingFields: ["displayCode"], assumptions: [] };
  if (mode === "answer") {
    const asksGreenRatio = typeof request.message === "string" && request.message.includes("绿化率");
    const answerEvidenceId = asksGreenRatio
      ? semantic.analysis?.find((item) => item.metricId === "green-ratio")?.evidenceId ?? evidenceId
      : evidenceId;
    return {
      type: "answer",
      message: asksGreenRatio ? "当前绿化率可通过空间分析结果查看。" : "当前方案可以从评分和空间分析两个方面继续检查。",
      evidenceRefs: answerEvidenceId ? [answerEvidenceId] : [],
      claims: answerEvidenceId ? [{ evidenceId: answerEvidenceId, claimType: "supports" }] : []
    };
  }
  if (mode === "remove") return {
    type: "intent", message: displayCode ? `已确认目标 ${displayCode}。` : "需要确认要删除的正式对象。", executableRequested: true,
    evidenceRefs: [], claims: [], assumptions: [],
    intent: { mode: "remove", goals: [], regionIds: [], referencedDisplayCodes: displayCode ? [displayCode] : [], protectedDisplayCodes: [], forbiddenOperations: [], preferredOperations: ["remove"], spaceUnitReferences: [] }
  };
  return {
    type: "intent",
    message: displayCode ? `我将结合当前对象 ${displayCode} 和中央区域理解这个目标。` : "我将“中间”理解为当前场地的中央区域。",
    executableRequested: mode === "executable",
    evidenceRefs: evidenceId ? [evidenceId] : [],
    claims: evidenceId ? [{ evidenceId, claimType: "supports" }] : [],
    assumptions: [{ description: "“中间”指当前场地中央区域", requiresConfirmation: false }],
    intent: {
      mode: displayCode ? "move" : "optimize",
      goals: [{ metricId: metric, direction: "increase", priority: "primary", regionId: displayCode ? "north" : "central" }],
      regionIds: [displayCode ? "north" : "central"],
      referencedDisplayCodes: displayCode ? [displayCode] : [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["remove"],
      preferredOperations: ["move"],
      maxOverallScoreDecrease: 3,
      spaceUnitReferences: []
    }
  };
}

async function mockAssistant(route: Route, mode: MockMode = "intent", delayMs = 0) {
  const request = route.request().postDataJSON() as Record<string, unknown>;
  if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(createDecisionAssistantSuccessEnvelope({ requestId: String(request.requestId) }, responseFor(request, mode)))
  });
}

async function placeFirstUnit(page: Page, cell = "6-6") {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: cell, exact: true }).click();
  await expect(page.getByTestId("space-unit-code").first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  unexpectedBrowserMessages.length = 0;
  runtimeDiagnostics.length = 0;
  directModelRequests.length = 0;
  page.on("console", (message) => {
    if ((message.type() === "warning" || message.type() === "error") && message.text().includes("[decision-runtime]")) runtimeDiagnostics.push(message.text());
    else if (message.type() === "warning" || message.type() === "error") unexpectedBrowserMessages.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => unexpectedBrowserMessages.push(`pageerror: ${error.message}`));
  await page.route("https://api.deepseek.com/**", async (route) => {
    directModelRequests.push(route.request().url());
    await route.abort();
  });
  await page.goto(studioPath, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible({ timeout: 20_000 });
});

test("P3 follows a rotation from the current goal through the suggested check and a free-form follow-up", async ({ page }) => {
  const requests: import("../domain/decision-assistant").DecisionAssistantRequestEnvelope[] = [];
  await page.route("**/api/decision-assistant", async route => {
    const request = route.request().postDataJSON();
    requests.push(request);
    if (requests.length > 1) return mockAssistant(route, "clarification");
    await route.fulfill({ json: createDecisionAssistantSuccessEnvelope(request, {
      type: "intent", message: "改善场地视觉通透性。", executableRequested: false,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize", goals: [{ metricId: "visual-permeability", direction: "increase", priority: "primary" }],
        regionIds: [], referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["remove"],
        preferredOperations: ["move"], spaceUnitReferences: []
      }
    }) });
  });
  await placeFirstUnit(page);
  await page.getByRole("button", { name: "结束放置" }).click();
  const code = (await page.getByTestId("space-unit-code").first().innerText()).trim();
  const input = page.getByTestId("decision-requirement");
  const submit = page.getByTestId("decision-generate");
  await input.fill("帮我提高场地的视觉通透性。应该怎么做");
  await submit.click();
  const summary = page.getByTestId("assistant-current-goal-summary");
  await expect(summary).toContainText("视觉通透性");
  await page.getByRole("button", { name: "旋转", exact: true }).click();
  await expect(page.getByTestId("decision-insights")).toContainText("方向已调整");
  const baseline = await page.evaluate(() => localStorage.getItem("cospace.designs.v1"));
  await page.getByTestId("assistant-local-examples").getByRole("button", { name: /旋转/ }).click();
  await submit.click();
  const answer = page.getByTestId("assistant-response-answer");
  await expect(answer).toContainText("视觉通透性");
  await expect(answer).toContainText(code);
  await expect(answer).toContainText("→");
  await input.fill("那现在好点了吗？");
  await submit.click();
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(3);
  await expect(answer).toContainText("视觉通透性");
  for (const question of ["那绿化率呢？", "那它提高了多少？", "它有变化吗？"]) {
    await input.fill(question);
    await submit.click();
    await expect(input).toHaveValue("");
    await expect(answer).toContainText("全场绿化率评分");
    await expect(answer).toContainText(code);
    await expect(summary).toContainText("视觉通透性");
  }
  await input.fill("你能帮我做什么？");
  await submit.click();
  await expect(answer).toContainText("候选方案");
  await input.fill("那现在好点了吗？");
  await submit.click();
  await expect(answer).toContainText("全场视觉通透性评分");
  expect(requests).toHaveLength(1);
  await input.fill("那下一步该往哪边调整它？");
  await submit.click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1].semanticContext.evidenceCatalog).toEqual(expect.arrayContaining([
    expect.objectContaining({ evidenceId: "ev_active_goals", value: expect.stringContaining("视觉通透性") }),
    expect.objectContaining({ evidenceId: "ev_latest_edit", value: expect.stringContaining(code) })
  ]));
  expect(requests[1].recentConversation.at(-1)?.content).toContain("视觉通透性");
  await expect(summary).toContainText("视觉通透性");
  expect(await page.evaluate(() => localStorage.getItem("cospace.designs.v1"))).toBe(baseline);
});

test("P3 keeps the last edit available for comparison across a version save in the same design", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/decision-assistant", route => {
    requests += 1;
    return mockAssistant(route, "clarification");
  });
  async function save() {
    await page.getByRole("button", { name: "保存方案" }).click();
    await page.getByLabel("昵称（必填）").fill("保存追问");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await placeFirstUnit(page);
  await page.getByRole("button", { name: "结束放置" }).click();
  await save();
  const code = (await page.getByTestId("space-unit-code").first().innerText()).trim();
  await page.getByRole("button", { name: "旋转", exact: true }).click();
  await expect(page.getByTestId("decision-insights")).toContainText("方向已调整");
  const input = page.getByTestId("decision-requirement");
  const answer = page.getByTestId("assistant-response-answer");
  await input.fill("那绿化率呢？");
  await page.getByTestId("decision-generate").click();
  await expect(answer).toContainText("全场绿化率评分");
  await save();
  const baseline = await page.evaluate(() => localStorage.getItem("cospace.designs.v1"));
  await input.fill("它有变化吗？");
  await page.getByTestId("decision-generate").click();
  await expect(answer).toContainText("全场绿化率评分");
  await input.fill("旋转后视觉通透性提高了多少？");
  await page.getByTestId("decision-generate").click();
  await expect(answer).toContainText("全场视觉通透性评分");
  await expect(answer).toContainText(code);
  await expect(answer).toContainText("→");
  expect(requests).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem("cospace.designs.v1"))).toBe(baseline);
});

test.afterEach(() => {
  expect(unexpectedBrowserMessages).toEqual([]);
  expect(runtimeDiagnostics).toEqual([]);
  expect(directModelRequests).toEqual([]);
});

test("understands a safe imprecise goal, renders local facts, and reuses the intent without a second model call", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => { apiCalls += 1; await mockAssistant(route); });
  await placeFirstUnit(page);
  await page.getByTestId("decision-requirement").fill("中间有点挤");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-intent")).toContainText("中央区域", { timeout: 30_000 });
  await expect(page.getByTestId("assistant-response-clarification")).toHaveCount(0);
  await expect(page.getByTestId("assistant-evidence")).toBeVisible();
  await page.getByTestId("assistant-plan-intent").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  expect(apiCalls).toBe(1);
});

test("keeps an explicit public-space goal anchored to the public-space metric", async ({ page }) => {
  await page.route("**/api/decision-assistant", (route) => mockAssistant(route));
  await placeFirstUnit(page);
  await page.getByTestId("decision-requirement").fill("提高公共空间比例，不是绿化率");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-intent")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("assistant-plan-intent").click();
  await expect(page.getByTestId("candidate-review")).toContainText("公共", { timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).not.toContainText("中央区域 · 绿化率");
});

test("answers capabilities locally and keeps dynamic examples local", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => { apiCalls += 1; await mockAssistant(route, "answer"); });
  await expect(page.getByTestId("assistant-local-examples").locator("button")).toHaveCount(2);
  await page.getByTestId("decision-requirement").fill("你能帮我做什么？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("decision-requirement")).toHaveValue("");
  await expect(page.getByTestId("assistant-user-message")).toContainText("你能帮我做什么？");
  await expect(page.getByTestId("assistant-response-answer")).toContainText("候选方案", { timeout: 30_000 });
  await expect(page.getByTestId("assistant-local-examples")).toHaveCount(0);
  expect(apiCalls).toBe(0);
});

test("recovers one failed turn with local parsing and returns the next turn to the configured provider", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => {
    apiCalls += 1;
    if (apiCalls === 1) {
      // Keep the UI recovery path deterministic without creating a Chromium
      // resource-load console error; HTTP failure status handling is covered by
      // the route/contract suite.
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(createDecisionAssistantFailureEnvelope("network")) });
      return;
    }
    await mockAssistant(route, "answer");
  });

  await page.getByTestId("decision-requirement").fill("帮我改善中央区域绿化");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-use-basic")).toBeVisible({ timeout: 30_000 });
  expect(runtimeDiagnostics.splice(0)).toEqual([expect.stringMatching(/stage: transport, code: network/)]);
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(1);
  await page.getByTestId("assistant-use-basic").click();
  await expect(page.getByTestId("assistant-use-basic")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(1);
  expect(apiCalls).toBe(1);

  await page.getByTestId("decision-requirement").fill("接下来先看哪些地方？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-answer")).toBeVisible({ timeout: 30_000 });
  expect(apiCalls).toBe(2);
  await expect(page.getByText("基础模式", { exact: true })).toHaveCount(0);
  await page.getByTestId("decision-requirement").fill("但是别动A3");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-clarification")).toContainText("找不到单元 A3");
  expect(apiCalls).toBe(2);

  await page.reload();
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("基础模式", { exact: true })).toHaveCount(0);
});

test("continues after an infeasible planner outcome and starts clean after refresh", async ({ page }) => {
  test.setTimeout(90_000);
  const requests: Array<Record<string, unknown>> = [];
  await page.route("**/api/decision-assistant", async (route) => {
    const request = route.request().postDataJSON() as Record<string, unknown>;
    requests.push(request);
    const response: AssistantDecisionResponse = requests.length === 1
      ? {
          type: "intent",
          message: "我会优化中央区域的开敞度并生成方案。",
          executableRequested: true,
          evidenceRefs: [], claims: [], assumptions: [],
          intent: {
            mode: "optimize",
            goals: [{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId: "central" }],
            regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [],
            forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: []
          }
        }
      : requests.length === 2 ? {
          type: "answer",
          message: "因为本地规划器没有找到安全且真实改善目标的候选。",
          evidenceRefs: [], claims: []
        } : responseFor(request, "answer");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(createDecisionAssistantSuccessEnvelope({ requestId: String(request.requestId) }, response))
    });
  });

  await page.getByTestId("decision-requirement").fill("优化中央区域开敞度并给我方案");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("proposal-issues")).toContainText("当前合法候选没有真实改善全部主要目标", { timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);

  await page.getByTestId("decision-requirement").fill("为什么没有方案？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-answer")).toContainText("本地规划器", { timeout: 30_000 });
  expect(requests[1]?.recentConversation).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "assistant", source: "planner_outcome", content: expect.stringContaining("本地规划结果") })
  ]));

  await page.reload();
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(0);
  await expect(page.getByTestId("proposal-issues")).toHaveCount(0);
  await expect(page.getByTestId("assistant-recovery-actions")).toHaveCount(0);
  await expect(page.getByTestId("candidate-replacement-choice")).toHaveCount(0);
  await page.getByTestId("decision-requirement").fill("当前绿化率是多少？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-answer")).toContainText("当前绿化率", { timeout: 30_000 });
  expect(requests).toHaveLength(3);
  expect(requests[2]?.recentConversation).toEqual([]);
});

test("retries the same User Turn with a new request identity and resolves its failure presentation", async ({ page }) => {
  const requests: Array<{ turnId: string; requestId: string; recoveryOfRequestId?: string }> = [];
  await page.route("**/api/decision-assistant", async (route) => {
    const request = JSON.parse(route.request().postData() ?? "{}") as { turnId: string; requestId: string; recoveryOfRequestId?: string };
    requests.push(request);
    if (requests.length === 1) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(createDecisionAssistantFailureEnvelope("repair_failed")) });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    await mockAssistant(route, "answer");
  });

  await page.getByTestId("decision-requirement").fill("绿化情况怎么样？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-retry")).toBeVisible({ timeout: 30_000 });
  expect(runtimeDiagnostics.splice(0)).toEqual([expect.stringMatching(/stage: provider_schema, code: repair_failed/)]);
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(1);

  await page.getByTestId("assistant-retry").click();
  await expect(page.getByTestId("assistant-retry")).toBeDisabled();
  await expect(page.getByTestId("assistant-response-answer")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(1);
  await expect(page.getByText("自然语言助手暂时不可用。", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("assistant-recovery-actions")).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.turnId).toBe(requests[0]?.turnId);
  expect(requests[1]?.requestId).not.toBe(requests[0]?.requestId);
  expect(requests[1]?.recoveryOfRequestId).toBe(requests[0]?.requestId);
});

test("regenerates a stale failed Turn from the latest layout baseline", async ({ page }) => {
  const requests: Array<{ turnId: string; requestId: string; workingRevisionId: string; contextFingerprint: string; recoveryOfRequestId?: string }> = [];
  await page.route("**/api/decision-assistant", async (route) => {
    const request = route.request().postDataJSON() as (typeof requests)[number];
    requests.push(request);
    if (requests.length === 1) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(createDecisionAssistantFailureEnvelope("network")) });
      return;
    }
    await mockAssistant(route, "answer");
  });

  await page.getByTestId("decision-requirement").fill("分析当前绿化情况");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-use-basic")).toBeVisible({ timeout: 30_000 });
  expect(runtimeDiagnostics.splice(0)).toEqual([expect.stringMatching(/stage: transport, code: network/)]);
  await placeFirstUnit(page);
  await expect(page.getByTestId("assistant-regenerate-current")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("assistant-use-basic")).toHaveCount(0);

  await page.getByTestId("assistant-regenerate-current").click();
  await expect(page.getByTestId("assistant-response-answer")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("assistant-user-message")).toHaveCount(1);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.turnId).toBe(requests[0]?.turnId);
  expect(requests[1]?.requestId).not.toBe(requests[0]?.requestId);
  expect(requests[1]?.recoveryOfRequestId).toBe(requests[0]?.requestId);
  expect(requests[1]?.workingRevisionId).not.toBe(requests[0]?.workingRevisionId);
  expect(requests[1]?.contextFingerprint).not.toBe(requests[0]?.contextFingerprint);
});

test("keeps the 2D compass in the viewport bottom-right safe overlay at 1280 by 620", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  const overlay = page.getByTestId("viewport-bottom-right-overlays");
  const compass = page.getByTestId("viewport-compass");
  await expect(overlay).toBeVisible();
  await expect(compass).toBeVisible();
  const overlayBox = await overlay.boundingBox();
  const compassBox = await compass.boundingBox();
  if (!overlayBox || !compassBox) throw new Error("Expected viewport overlay geometry");
  expect(compassBox.x).toBeGreaterThan(overlayBox.x + overlayBox.width / 2);
  expect(compassBox.y).toBeGreaterThan(overlayBox.y + overlayBox.height / 2);
  expect(overlayBox.x + overlayBox.width - (compassBox.x + compassBox.width)).toBeGreaterThanOrEqual(8);
  expect(overlayBox.y + overlayBox.height - (compassBox.y + compassBox.height)).toBeGreaterThanOrEqual(32);
});

test("does not turn a hypothetical move into a Candidate until the user requests planning", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => { apiCalls += 1; await mockAssistant(route); });
  await placeFirstUnit(page);
  const code = await page.getByTestId("space-unit-code").first().textContent();
  await page.getByTestId("decision-requirement").fill(`如果把${code}移到北侧会更好吗？`);
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-intent")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  await expect(page.getByTestId("assistant-plan-intent")).toBeVisible();
  expect(apiCalls).toBe(1);
});

test("asks for a referent only when a move cannot be resolved safely", async ({ page }) => {
  await page.route("**/api/decision-assistant", (route) => mockAssistant(route, "clarification"));
  await page.getByTestId("decision-requirement").fill("把它移开");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-clarification")).toContainText("哪个正式单元", { timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
});

test("uses the current selection to resolve here without unnecessary clarification", async ({ page }) => {
  await page.route("**/api/decision-assistant", (route) => mockAssistant(route, "clarification"));
  await placeFirstUnit(page);
  await page.getByTestId("decision-requirement").fill("这里绿化不够");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-intent")).toContainText("当前选中对象", { timeout: 30_000 });
  await expect(page.getByTestId("assistant-assumptions")).toContainText("附近");
  await expect(page.getByTestId("assistant-response-clarification")).toHaveCount(0);
});

test("P3 rejects a removal suggestion that contradicts a prohibition or a hypothetical question", async ({ page }) => {
  await page.route("**/api/decision-assistant", route => mockAssistant(route, "remove"));
  await placeFirstUnit(page);
  const code = (await page.getByTestId("space-unit-code").first().innerText()).trim();
  const baseline = await page.evaluate(() => localStorage.getItem("cospace.designs.v1"));
  for (const question of [`不要删除 ${code}`, `如果删除 ${code} 会怎么样？`]) {
    await page.getByTestId("decision-requirement").fill(question);
    await page.getByTestId("decision-generate").click();
    await expect(page.getByTestId("assistant-response-answer")).toContainText("未生成删除建议");
    await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  }
  expect(await page.evaluate(() => localStorage.getItem("cospace.designs.v1"))).toBe(baseline);
});

test("P3 continues the current goal with a deletion ban, a revised score limit and a protected unit", async ({ page }) => {
  test.setTimeout(60_000);
  let calls = 0;
  await page.route("**/api/decision-assistant", route => {
    calls++;
    return route.fulfill({ json: createDecisionAssistantFailureEnvelope("network") });
  });
  await placeFirstUnit(page);
  await placeFirstUnit(page, "11-11");
  const code = (await page.getByTestId("space-unit-code").first().innerText()).trim();
  const send = async (message: string) => {
    await page.getByTestId("decision-requirement").fill(message);
    await page.getByTestId("decision-generate").click();
    await expect(page.getByTestId("decision-generate")).toBeEnabled({ timeout: 30_000 });
  };
  await send("中间有点挤");
  await page.getByTestId("assistant-use-basic").click();
  expect(runtimeDiagnostics.splice(0)).toEqual([expect.stringMatching(/stage: transport, code: network/)]);
  const summary = page.getByTestId("assistant-current-goal-summary");
  await expect(summary).toContainText("开敞度");
  const goal = await summary.innerText();
  const baseline = await page.evaluate(() => localStorage.getItem("cospace.designs.v1"));
  await send("不要删除，综合分最多降两分");
  await expect(page.getByTestId("assistant-response-answer")).toContainText("2 分");
  await send(`不要动 ${code}`);
  await expect(page.getByTestId("assistant-response-answer")).toContainText(code);
  await expect(summary).toHaveText(goal);
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("cospace.designs.v1"))).toBe(baseline);
  await send("继续");
  await expect(page.getByTestId("decision-assistant-panel")).toContainText("没有真实改善");
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("cospace.designs.v1"))).toBe(baseline);
  // An additional central unit gives the planner a valid move on a new revision.
  await placeFirstUnit(page, "6-9");
  await expect(page.getByTestId("space-unit-code")).toHaveCount(3);
  await send("继续");
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("cospace.designs.v1") ?? "{}"));
  const review = saved.candidates.at(-1);
  expect(review.decisionProposalSnapshot.groundedGoalSet).toMatchObject({
    forbiddenOperations: ["remove"], maxOverallScoreDecrease: 2, protectedDisplayCodes: [code]
  });
  const placed = saved.workingRevisions.at(-1).placedUnits;
  expect(review.operations.length).toBeGreaterThan(0);
  for (const { operation } of review.operations) {
    expect(operation.kind).toBe("move");
    expect(operation.before.id).not.toBe(placed[0].id);
  }
  await expect(summary).toHaveText(goal);
  expect(calls).toBe(1);
  await expect(page.locator("button[data-placement-root]")).toHaveCount(3);
});

test("requires user-sourced destructive intent and accepts the confirmed target on the next turn", async ({ page }) => {
  await page.route("**/api/decision-assistant", (route) => mockAssistant(route, "remove"));
  await placeFirstUnit(page);
  const code = (await page.getByTestId("space-unit-code").first().textContent())?.trim();
  if (!code) throw new Error("Expected a formal display code");
  await page.getByTestId("decision-requirement").fill("删除一个学习与活动空间");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-clarification")).toContainText("确认", { timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  await page.getByTestId("decision-requirement").fill(code);
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "查看调整" }).click();
  await expect(page.getByText(`删除 ${code}`, { exact: true })).toBeVisible({ timeout: 30_000 });
});

test("discards a model response when the formal layout changes during interpretation", async ({ page }) => {
  await page.route("**/api/decision-assistant", (route) => mockAssistant(route, "intent", 600));
  await page.getByTestId("decision-requirement").fill("中间有点挤");
  await page.getByTestId("decision-generate").click();
  await placeFirstUnit(page);
  await expect(page.getByText("方案已更新，请基于最新方案重新生成。", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
});

test("guards a retained planning CTA when the layout changes before it is used", async ({ page }) => {
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => { apiCalls += 1; await mockAssistant(route); });
  await page.getByTestId("decision-requirement").fill("中间有点挤");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-plan-intent")).toBeVisible({ timeout: 30_000 });
  await placeFirstUnit(page);
  await page.getByTestId("assistant-plan-intent").click();
  await expect(page.getByText("方案已更新，请基于最新方案重新生成。", { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(runtimeDiagnostics.splice(0)).toEqual([expect.stringMatching(/stage: stale, code: stale_context/)]);
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  expect(apiCalls).toBe(1);
});

test("keeps an active Candidate available during local explanation and restores it after refresh", async ({ page }) => {
  test.setTimeout(60_000);
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => { apiCalls += 1; await mockAssistant(route); });
  await placeFirstUnit(page);
  await page.getByTestId("decision-requirement").fill("中间有点挤");
  await page.getByTestId("decision-generate").click();
  await page.getByTestId("assistant-plan-intent").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });

  await page.getByTestId("decision-requirement").fill("为什么方案A更推荐？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-answer")).toContainText("本地确定性计算", { timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toBeVisible();
  await expect(page.getByRole("button", { name: /采用此方案|接受此项|接受全部/ }).first()).toBeEnabled();
  expect(apiCalls).toBe(1);

  await page.goto("about:blank");
  await page.goto(studioPath, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("你有一组尚未处理的调整方案。", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toBeVisible();
});

test("locks an active Candidate until a newer executable Proposal is explicitly continued or confirmed", async ({ page }) => {
  test.setTimeout(90_000);
  let apiCalls = 0;
  await page.route("**/api/decision-assistant", async (route) => {
    apiCalls += 1;
    await mockAssistant(route, apiCalls === 1 ? "intent" : "executable", apiCalls > 1 ? 500 : 0);
  });
  await placeFirstUnit(page);
  await page.getByTestId("decision-requirement").fill("中间有点挤");
  await page.getByTestId("decision-generate").click();
  await page.getByTestId("assistant-plan-intent").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  const formalCodesBefore = await page.getByTestId("space-unit-code").allTextContents();

  await page.getByTestId("decision-requirement").fill("请按新的中央开敞目标重新生成调整方案");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("candidate-planning-lock")).toBeVisible();
  await expect(page.getByRole("button", { name: /采用此方案|接受此项|接受全部/ }).first()).toBeDisabled();
  await expect(page.getByTestId("candidate-replacement-choice")).toHaveAttribute("data-gate-phase", "pending_replacement", { timeout: 30_000 });
  expect(await page.getByTestId("space-unit-code").allTextContents()).toEqual(formalCodesBefore);

  await page.getByRole("button", { name: "继续当前建议" }).click();
  await expect(page.getByTestId("candidate-replacement-choice")).toHaveCount(0);
  await expect(page.getByTestId("assistant-candidate-old-goal")).toBeVisible();
  await expect(page.getByTestId("assistant-goal-transitions")).toContainText("目标已更新");
  await expect(page.getByRole("button", { name: /采用此方案|接受此项|接受全部/ }).first()).toBeEnabled();

  await page.getByTestId("decision-requirement").fill("再次按最新目标生成调整方案");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("candidate-replacement-choice")).toHaveAttribute("data-gate-phase", "pending_replacement", { timeout: 30_000 });
  await page.getByRole("button", { name: "按最新目标替换建议" }).click();
  await expect(page.getByTestId("candidate-replacement-choice")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toBeVisible();
  expect(await page.getByTestId("space-unit-code").allTextContents()).toEqual(formalCodesBefore);
  await expect(page.getByTestId("assistant-candidate-old-goal")).toHaveCount(0);
  expect(apiCalls).toBe(3);
});

test("P3 continues a confirmed goal locally after an intervening edit and clears its action when ended", async ({ page }) => {
  test.setTimeout(60_000);
  let calls = 0;
  await page.route("**/api/decision-assistant", async route => { calls++; await mockAssistant(route); });
  await placeFirstUnit(page);
  const send = async (message: string) => {
    await page.getByTestId("decision-requirement").fill(message);
    await page.getByTestId("decision-generate").click();
  };
  await send("中间有点挤");
  const summary = page.getByTestId("assistant-current-goal-summary");
  await expect(summary).toBeVisible();
  const goal = await summary.innerText();
  await placeFirstUnit(page, "11-11");
  await expect(page.getByTestId("space-unit-code")).toHaveCount(2);
  await send("继续");
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  await expect(summary).toHaveText(goal);
  expect(calls).toBe(1);
  await expect(page.getByTestId("space-unit-code")).toHaveCount(2);
  await page.getByTestId("assistant-end-current-goal").click();
  await expect(summary).toHaveText("当前无进行中的目标");
  await expect(page.getByTestId("assistant-end-current-goal")).toHaveCount(0);
  await expect(page.getByTestId("assistant-plan-intent")).toHaveCount(0);
  await expect(page.getByTestId("candidate-review")).toBeVisible();
  await expect(page.getByTestId("assistant-candidate-old-goal")).toBeVisible();
});
