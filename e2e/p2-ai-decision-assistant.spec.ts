import { expect, test } from "@playwright/test";

const studioPath = "/projects/dtwin-student-community/studio";

const consoleMessages: string[] = [];
const modelRequests: string[] = [];

test.beforeEach(async ({ page }) => {
  consoleMessages.length = 0;
  modelRequests.length = 0;
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") consoleMessages.push(message.type() + ": " + message.text());
  });
  page.on("pageerror", (error) => consoleMessages.push("pageerror: " + error.message));
  await page.route("**/*", async (route) => {
    const url = route.request().url().toLowerCase();
    if (url.includes("/api/") || url.includes("openai") || url.includes("anthropic")) {
      modelRequests.push(route.request().url());
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible({ timeout: 20_000 });
});

test.afterEach(() => {
  expect(consoleMessages).toEqual([]);
  expect(modelRequests).toEqual([]);
});

test("generates a deterministic local proposal and enters Candidate review directly", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("提高中央区域绿化");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("已生成 1 条调整建议")).toBeVisible();
  await expect(page.getByTestId("candidate-sticky-actions")).toBeVisible();
  await expect(page.getByTestId("version-history-panel")).toHaveCount(0);
});

test("unsupported metric optimization asks for clarification instead of moving a unit", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("优化日照");
  await page.getByTestId("decision-generate").click();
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

test("right rail keeps Suggestions primary across collapse, resize, reorder, refresh and short height", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 560 });
  await page.reload();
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
  await page.reload();
  await expect(page.locator('[data-testid^="right-rail-module-"]').first()).toHaveAttribute("data-testid", "right-rail-module-assistant");
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).scoreAssistantSplit).toBe(resizedShare);
  await page.getByTestId("decision-requirement").fill("提高绿化");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("candidate-sticky-actions")).toBeVisible({ timeout: 30_000 });
  const actions = await page.getByTestId("candidate-sticky-actions").boundingBox();
  const rail = await page.getByTestId("right-rail").boundingBox();
  expect(actions && rail && actions.y + actions.height <= rail.y + rail.height).toBeTruthy();
});

test("keeps the canvas overlay narrow, textarea selectable and both splitters persistent", async ({ page }) => {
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
  await page.reload();
  await expect.poll(async () => page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).toEqual(expect.objectContaining({ leftSplit: stored.leftSplit, scoreAssistantSplit: stored.scoreAssistantSplit }));
  expect(leftAfter).not.toBe(leftBefore);
});

test("routes analysis and unknown input without creating an empty Candidate", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("检查新增单元对绿化、日照和通行空间的影响");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("proposal-analysis")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("decision-assistant-panel")).toHaveAttribute("data-assistant-state", "analysis");
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);

  await page.getByTestId("decision-requirement").fill("让这里更舒服");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("proposal-issues")).toContainText("请明确操作、对象和区域", { timeout: 30_000 });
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

  await page.getByTestId("decision-requirement").fill("旋转A3");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByText("旋转 A3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-candidate-kind="rotate"][data-candidate-phase="before"]').first()).toBeVisible();
  await expect(page.locator('[data-candidate-kind="rotate"][data-candidate-phase="after"]').first()).toBeVisible();
  await page.getByRole("button", { name: "接受此项" }).click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("decision-requirement")).toBeEditable();

  await page.getByTestId("decision-requirement").fill("移动A3到中央区域");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByText("移动 A3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-candidate-kind="move"][data-candidate-phase="before"]').first()).toBeVisible();
  await expect(page.locator('[data-candidate-kind="move"][data-candidate-phase="after"]').first()).toBeVisible();
  await expect(page.getByTestId("candidate-move-connectors")).toBeVisible();
  await page.getByRole("button", { name: "接受此项" }).click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible({ timeout: 30_000 });

  await page.getByTestId("decision-requirement").fill("删除A3");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByText("删除 A3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-candidate-kind="remove"][data-candidate-phase="before"]').first()).toBeVisible();
  await page.getByRole("button", { name: "接受此项" }).click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("space-unit-code").filter({ hasText: "A3" })).toHaveCount(0);
  await expect(page.getByTestId("decision-requirement")).toBeEditable();
});
