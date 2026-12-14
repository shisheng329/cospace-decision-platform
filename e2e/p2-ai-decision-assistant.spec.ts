import { expect, test } from "@playwright/test";
import { createDecisionAssistantFailureEnvelope } from "./decision-assistant-api-mocks";

const studioPath = "/projects/dtwin-student-community/studio";
test.setTimeout(90_000);

const consoleMessages: string[] = [];
const runtimeDiagnostics: string[] = [];
const modelRequests: string[] = [];

async function installNetworkGuard(page: import("@playwright/test").Page) {
  page.on("console", (message) => {
    if ((message.type() === "error" || message.type() === "warning") && message.text().includes("[decision-runtime]")) runtimeDiagnostics.push(message.text());
    else if (message.type() === "error" || message.type() === "warning") consoleMessages.push(message.type() + ": " + message.text());
  });
  page.on("pageerror", (error) => consoleMessages.push("pageerror: " + error.message));
  await page.route("**/api/decision-assistant", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(createDecisionAssistantFailureEnvelope("network")) }));
  for (const pattern of ["https://api.deepseek.com/**", "**/*openai*", "**/*anthropic*"]) {
    await page.route(pattern, async (route) => {
      modelRequests.push(route.request().url());
      await route.abort();
    });
  }
}

test.beforeEach(async ({ page }) => {
  consoleMessages.length = 0;
  runtimeDiagnostics.length = 0;
  modelRequests.length = 0;
  await installNetworkGuard(page);
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(studioPath, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible({ timeout: 20_000 });
});

async function submitWithBasicParser(page: import("@playwright/test").Page, requirement: string) {
  await page.getByTestId("decision-requirement").fill(requirement);
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-use-basic")).toBeVisible();
  expect(runtimeDiagnostics.splice(0)).toEqual([expect.stringMatching(/stage: transport, code: network/)]);
  await page.getByTestId("assistant-use-basic").click();
}

test.afterEach(() => {
  expect(consoleMessages).toEqual([]);
  expect(runtimeDiagnostics).toEqual([]);
  expect(modelRequests).toEqual([]);
});

test("the narrow results panel starts on the first suggestion and keeps the composer accessible", async ({ page }) => {
  await page.setViewportSize({ width: 588, height: 686 });
  await page.getByRole("button", { name: /^学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();
  await page.getByRole("button", { name: "6-9", exact: true }).click();
  await page.getByRole("button", { name: "结束放置" }).click();
  await page.getByRole("button", { name: "评分与建议" }).click();
  await submitWithBasicParser(page, "帮我提高场地的视觉通透性。应该怎么做");
  const first = page.locator("[data-candidate-option-card]").first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await expect(first).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByRole("button", { name: "放弃这些方案" })).not.toBeInViewport();
  await expect(page.getByTestId("decision-generate")).toBeInViewport({ ratio: 0.95 });
  await page.getByTestId("decision-requirement").fill("你能帮我做什么？");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("assistant-response-answer")).toBeInViewport();
  await expect(page.getByTestId("candidate-review")).toHaveCount(1);
});

test("generates a deterministic local proposal and enters Candidate review directly", async ({ page }) => {
  await submitWithBasicParser(page, "提高中央区域绿化");
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("candidate-review").getByText(/找到 \d+ 个可行方案/)).toBeVisible();
  await expect(page.getByRole("button", { name: "采用此方案" }).first()).toBeVisible();
  await expect(page.getByTestId("version-history-panel")).toHaveCount(0);
});

test("unsupported metric optimization asks for clarification instead of moving a unit", async ({ page }) => {
  await submitWithBasicParser(page, "优化日照");
  await expect(page.getByTestId("proposal-issues")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  await expect(page.locator('[data-candidate-kind="move"]')).toHaveCount(0);
});

test("committed layout operations update the independent feedback panel", async ({ page }) => {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();
  await expect(page.getByTestId("decision-insights")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-insight-severity]").first()).toBeVisible();
});

test("right rail keeps Suggestions primary across collapse, resize, reorder, persisted preference and short height", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 560 });
  await expect(page.getByTestId("version-history-panel")).toHaveCount(0);
  const assistantToggle = page.getByTestId("right-rail-toggle-assistant");
  await assistantToggle.click();
  await expect(page.getByTestId("right-rail-resize-score-assistant")).toHaveCount(0);
  await assistantToggle.click();
  const scoreAssistantHandle = page.getByTestId("right-rail-resize-score-assistant");
  await expect(scoreAssistantHandle).toBeVisible();
  await expect(page.getByTestId("right-rail-module-score")).toHaveAttribute("data-layout-mode", "auto");
  await expect.poll(async () => Object.hasOwn(await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}")), "scoreAssistantSplit")).toBe(false);
  await scoreAssistantHandle.focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).scoreAssistantSplit).toEqual(expect.any(Number));
  await expect(page.getByTestId("right-rail-module-score")).toHaveAttribute("data-layout-mode", "explicit");
  const resizedShare = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}").scoreAssistantSplit as number);
  await page.getByTestId("right-rail-move-down-score").click();
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).rightOrder).toEqual(["assistant", "score", "versions"]);
  await expect(page.getByTestId("right-rail-resize-score-assistant")).toHaveCount(0);
  await expect(page.getByTestId("right-rail-resize-assistant-score")).toBeVisible();
  await expect(page.locator('[data-testid^="right-rail-module-"]').first()).toHaveAttribute("data-testid", "right-rail-module-assistant");
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).scoreAssistantSplit).toBe(resizedShare);
  await submitWithBasicParser(page, "提高绿化");
  const optionAction = page.getByRole("button", { name: "采用此方案" }).first();
  await expect(optionAction).toBeVisible({ timeout: 30_000 });
  const actions = await optionAction.boundingBox();
  const rail = await page.getByTestId("right-rail").boundingBox();
  expect(actions && rail && actions.y + actions.height <= rail.y + rail.height).toBeTruthy();
});

test("keeps the canvas overlay narrow, textarea selectable and both splitter preferences persisted", async ({ page }) => {
  await expect(page.getByTestId("canvas-overlay-stack")).toHaveCSS("width", "80px");
  await expect(page.locator('[aria-label*="undefinedm"]')).toHaveCount(0);
  const input = page.getByTestId("decision-requirement");
  await input.fill("检查新增单元对绿化、日照和通行空间的影响");
  const box = await input.boundingBox();
  if (!box) throw new Error("Decision requirement textarea is not visible");
  await page.mouse.move(box.x + 12, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(box.width - 12, 180), box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => input.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    return textarea.selectionEnd - textarea.selectionStart;
  })).toBeGreaterThan(0);

  const leftHandle = page.getByTestId("left-sidebar-resize-units-layers");
  const leftBefore = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}").leftSplit ?? 60);
  const leftBox = await leftHandle.boundingBox();
  if (!leftBox) throw new Error("Left splitter is not visible");
  await page.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + leftBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + 35, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).leftSplit).not.toBe(leftBefore);
  const leftAfter = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}").leftSplit as number);

  const rightHandle = page.getByTestId("right-rail-resize-score-assistant");
  const rightBox = await rightHandle.boundingBox();
  if (!rightBox) throw new Error("Right splitter is not visible");
  await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + rightBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + 35, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).toMatchObject({ leftSplit: expect.any(Number), scoreAssistantSplit: expect.any(Number) });
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}") as { leftSplit: number; scoreAssistantSplit: number });
  await expect.poll(async () => page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).toEqual(expect.objectContaining({ leftSplit: stored.leftSplit, scoreAssistantSplit: stored.scoreAssistantSplit }));
  expect(leftAfter).not.toBe(leftBefore);
});

test("routes analysis and unknown input without creating an empty Candidate", async ({ page }) => {
  await submitWithBasicParser(page, "检查新增单元对绿化、日照和通行空间的影响");
  await expect(page.getByTestId("assistant-response-answer")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("decision-assistant-panel")).toHaveAttribute("data-assistant-state", "answer");
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);

  await submitWithBasicParser(page, "让这里更舒服");
  await expect(page.getByTestId("assistant-response-clarification")).toContainText("我还不能可靠判断", { timeout: 30_000 });
  await expect(page.getByTestId("decision-assistant-panel")).toHaveAttribute("data-assistant-state", "clarification");
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
});

test("move, rotate and remove A3 use one clear Candidate flow without freezing", async ({ page }) => {
  test.setTimeout(150_000);
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();
  await page.getByRole("button", { name: "11-11", exact: true }).click();
  await page.getByRole("button", { name: "11-13", exact: true }).click();
  await expect(page.getByTestId("space-unit-code").filter({ hasText: "A3" })).toBeVisible();

  await submitWithBasicParser(page, "旋转A3");
  await page.getByRole("button", { name: "查看调整" }).first().click();
  await expect(page.getByText("旋转 A3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-candidate-kind="rotate"][data-candidate-phase="before"]').first()).toBeVisible();
  await expect(page.locator('[data-candidate-kind="rotate"][data-candidate-phase="after"]').first()).toBeVisible();
  await page.getByRole("button", { name: "采用此方案" }).first().click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("decision-requirement")).toBeEditable();

  await submitWithBasicParser(page, "移动A3到中央区域");
  await page.getByRole("button", { name: "查看调整" }).first().click();
  await expect(page.getByText("移动 A3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-candidate-kind="move"][data-candidate-phase="before"]').first()).toBeVisible();
  await expect(page.locator('[data-candidate-kind="move"][data-candidate-phase="after"]').first()).toBeVisible();
  await expect(page.getByTestId("candidate-move-connectors")).toBeVisible();
  await page.getByRole("button", { name: "采用此方案" }).first().click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible({ timeout: 30_000 });

  await submitWithBasicParser(page, "删除A3");
  await page.getByRole("button", { name: "查看调整" }).first().click();
  await expect(page.getByText("删除 A3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-candidate-kind="remove"][data-candidate-phase="before"]').first()).toBeVisible();
  await page.getByRole("button", { name: "采用此方案" }).first().click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("space-unit-code").filter({ hasText: "A3" })).toHaveCount(0);
  await expect(page.getByTestId("decision-requirement")).toBeEditable();
});
