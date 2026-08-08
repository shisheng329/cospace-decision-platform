import { expect, test } from "@playwright/test";

test.setTimeout(90_000);

const studioPath = "/projects/dtwin-student-community/studio";

test.beforeEach(async ({ page }) => {
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("workspace-versions-tab")).toBeVisible();
  await page.getByTestId("workspace-versions-tab").click();
  await expect(page.getByText("候选方案与版本")).toBeVisible();
});

test("P0-B candidate preview supports partial acceptance and refresh persistence", async ({ page }) => {
  await page.getByRole("button", { name: "生成候选方案" }).click();
  await expect(page.getByText("候选预览")).toBeVisible();
  await expect(page.locator("[data-candidate-operation]").first()).toBeVisible();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(0);

  await page.getByRole("button", { name: "接受" }).first().click();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "全部接受" })).toBeEnabled();

  await page.reload();
  await page.getByTestId("workspace-versions-tab").click();
  await expect(page.getByText("候选预览")).toBeVisible();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);
  await page.getByRole("button", { name: "全部接受" }).click();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(2);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("workspace-versions-tab").click();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(2);
  await expect(page.getByText("候选预览")).toHaveCount(0);
});

test("P0-B save creates child versions and restore creates a new version", async ({ page }) => {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();
  await page.waitForTimeout(500);

  await page.getByRole("button", { name: "保存方案" }).click();
  await page.getByLabel("方案标题").fill("P0 version history");
  await page.getByLabel("昵称（必填）").fill("P0 tester");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("v1 · save")).toBeVisible();

  await page.getByRole("button", { name: "11-11", exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "保存方案" }).click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("v2 · save")).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "恢复" }).last().click();
  await expect(page.getByText("v3 · restore")).toBeVisible();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);

  await page.reload();
  await page.getByTestId("workspace-versions-tab").click();
  await expect(page.getByText(/v3 .* restore/)).toBeVisible();
  await expect(page.getByText(/v2 .* save/)).toBeVisible();
  await expect(page.locator("button[data-placement-root]")).toHaveCount(1);

  const persisted = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.designs.v1") ?? "{}"));
  expect(persisted.schemaVersion).toBe("1.2.0");
  expect(persisted.versions).toHaveLength(3);
});
