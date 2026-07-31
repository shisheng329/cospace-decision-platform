import { expect, test } from "@playwright/test";

const studioPath = "/projects/dtwin-student-community/studio";

test.beforeEach(async ({ page }) => {
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByText("空间单元库")).toBeVisible();
});

test("P0-A uses one shortcut handler and transactional undo/redo", async ({ page }) => {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();

  const placement = page.locator("button[data-locked]").first();
  await expect(placement).toBeVisible();
  await expect(placement).toHaveAttribute("title", /0deg/);

  await placement.click();
  await page.keyboard.press("r");
  await expect(placement).toHaveAttribute("title", /90deg/);

  await page.getByRole("button", { name: "撤销布局操作" }).click();
  await expect(placement).toHaveAttribute("title", /0deg/);
  await page.getByRole("button", { name: "重做布局操作" }).click();
  await expect(placement).toHaveAttribute("title", /90deg/);
});

test("P0-A locked placement rejects rotate and delete", async ({ page }) => {
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();

  const placement = page.locator("button[data-locked]").first();
  await placement.click({ button: "right" });
  await page.getByRole("button", { name: "锁定 SpaceUnit" }).click();
  await expect(placement).toHaveAttribute("data-locked", "true");
  await expect(placement).toHaveAttribute("title", /0deg.*locked/);

  await placement.press("r");
  await expect(placement).toHaveAttribute("title", /0deg.*locked/);
  await placement.click({ button: "right" });
  await expect(page.getByRole("button", { name: "旋转 SpaceUnit" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "删除" })).toBeDisabled();
});
