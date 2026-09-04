import { expect, test } from "@playwright/test";
import { createDecisionAssistantFailureEnvelope } from "./decision-assistant-api-mocks";

test.setTimeout(90_000);

const studioPath = "/projects/dtwin-student-community/studio";

async function installAssistantUnavailable(page: import("@playwright/test").Page) {
  await page.route("**/api/decision-assistant", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(createDecisionAssistantFailureEnvelope("network")) }));
}

test.beforeEach(async ({ page }) => {
  await installAssistantUnavailable(page);
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("decision-assistant-panel")).toBeVisible();
  await expect(page.getByTestId("right-rail-module-versions")).toBeVisible();
});

test("Candidate review accepts an operation in Suggestions and persists the formal layout", async ({ page }) => {
  await page.getByTestId("decision-requirement").fill("提高绿化");
  await page.getByTestId("decision-generate").click();
  await page.getByTestId("assistant-use-basic").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-candidate-option-card]").first()).toBeVisible();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(0);

  await page.getByRole("button", { name: "采用此方案" }).first().click();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible();
  await expect(page.getByRole("button", { name: "采用此方案" })).toHaveCount(0);

  const persistedAfterAccept = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.designs.v1") ?? "{}"));
  expect(persistedAfterAccept.workingRevisions).toEqual(expect.arrayContaining([expect.objectContaining({ placedUnits: expect.arrayContaining([expect.objectContaining({ instanceNumber: 1 })]) })]));
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);
  await expect(page.getByTestId("candidate-review")).toHaveCount(0);
  await expect(page.getByTestId("decision-requirement")).toBeEditable();
});

test("save creates child versions and restore creates a new formal version", async ({ page }) => {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();

  await page.getByRole("button", { name: "保存方案" }).click();
  await page.getByLabel("方案标题").fill("P0 version history");
  await page.getByLabel("昵称（必填）").fill("P0 tester");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByTestId("right-rail-toggle-versions").click();
  await expect(page.getByTestId("version-history-panel").getByText("v1", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "11-11", exact: true }).click();
  await page.getByRole("button", { name: "保存方案" }).click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByTestId("version-history-panel").getByText("v2", { exact: true })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("version-history-panel").getByRole("button", { name: "恢复" }).last().click();
  await expect(page.getByTestId("version-history-panel").getByText(/v3.*恢复版本/)).toBeVisible();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);

  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.designs.v1") ?? "{}"));
  expect(persisted.schemaVersion).toBe("1.2.0");
  expect(persisted.versions).toHaveLength(3);
});
