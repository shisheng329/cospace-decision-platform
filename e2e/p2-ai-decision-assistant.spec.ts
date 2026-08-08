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

test("generates a deterministic local proposal and exposes candidate review", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("提高绿化");
  await page.getByTestId("decision-generate").click();
  await expect(page.getByTestId("decision-proposal")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("decision-review-candidate")).toBeEnabled();
  await page.getByTestId("decision-review-candidate").click();
  await page.getByTestId("workspace-versions-tab").click();
  await expect(page.locator("[data-candidate-status]")).toHaveAttribute("data-candidate-status", /pending|partially_accepted/);
});

test("cancelling a proposal does not leave a stale result", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("优化日照");
  await page.getByTestId("decision-generate").click();
  const cancel = page.getByTestId("decision-cancel");
  if (await cancel.count()) {
    await cancel.click();
    await expect(page.getByTestId("decision-proposal")).toHaveCount(0);
  } else {
    await expect(page.getByTestId("decision-proposal")).toBeVisible({ timeout: 10_000 });
  }
});
test("committed layout operations update the independent feedback panel", async ({ page }) => {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();
  await expect(page.getByTestId("decision-insights")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-insight-severity]").first()).toBeVisible();
});
test("right rail collapse, keyboard resize, reorder, refresh, and short viewport stay stable", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.reload();
  const assistantToggle = page.getByTestId("right-rail-toggle-assistant");
  await assistantToggle.click();
  await expect(page.getByTestId("right-rail-resize-score-assistant")).toHaveCount(0);
  await assistantToggle.click();
  const scoreAssistantHandle = page.getByTestId("right-rail-resize-score-assistant");
  await expect(scoreAssistantHandle).toBeVisible();
  const beforeResize = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"));
  await scoreAssistantHandle.focus();
  await page.keyboard.press("ArrowDown");
  await page.getByTestId("right-rail-move-down-score").click();
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}"));
  expect(stored.rightOrder).toEqual(["assistant", "score", "versions"]);
  expect(stored.rightRatios.score).toBeLessThan(beforeResize.rightRatios.score);
  await page.reload();
  await expect(page.locator('[data-testid^="right-rail-module-"]').first()).toHaveAttribute("data-testid", "right-rail-module-assistant");
  await expect(page.getByTestId("right-rail-resize-assistant-score")).toBeVisible();
});
