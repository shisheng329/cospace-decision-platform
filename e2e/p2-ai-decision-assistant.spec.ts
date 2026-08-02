import { expect, test } from "@playwright/test";

const studioPath = "/projects/dtwin-student-community/studio";

test.beforeEach(async ({ page }) => {
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible({ timeout: 20_000 });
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