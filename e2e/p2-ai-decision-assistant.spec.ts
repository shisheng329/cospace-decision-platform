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

test("cancelling generation does not leave a stale Candidate", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("优化日照");
  await page.getByTestId("decision-generate").click();
  const cancel = page.getByTestId("decision-cancel");
  const issue = page.getByTestId("proposal-issues");
  await expect(cancel.or(issue)).toBeVisible({ timeout: 30_000 });
  if (await cancel.isVisible()) {
    await cancel.click();
    await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  } else {
    await expect(issue).toBeVisible();
    await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  }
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
  await scoreAssistantHandle.focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).scoreAssistantSplit).toBe(32);
  await page.getByTestId("right-rail-move-down-score").click();
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"))).rightOrder).toEqual(["assistant", "score", "versions"]);
  await expect(page.getByTestId("right-rail-resize-score-assistant")).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-testid^="right-rail-module-"]').first()).toHaveAttribute("data-testid", "right-rail-module-assistant");
  await page.getByTestId("decision-requirement").fill("提高绿化");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("candidate-sticky-actions")).toBeVisible({ timeout: 30_000 });
  const actions = await page.getByTestId("candidate-sticky-actions").boundingBox();
  const rail = await page.getByTestId("right-rail").boundingBox();
  expect(actions && rail && actions.y + actions.height <= rail.y + rail.height).toBeTruthy();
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
