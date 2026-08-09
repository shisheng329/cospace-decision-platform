import { expect, test } from "@playwright/test";

const studioPath = "/projects/dtwin-student-community/studio";
test.setTimeout(90_000);

async function installAssistantUnavailable(page: import("@playwright/test").Page) {
  await page.route("**/api/decision-assistant", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ error: { code: "unavailable", message: "自然语言助手暂时不可用。" } }) }));
}

test.beforeEach(async ({ page }) => {
  await installAssistantUnavailable(page);
  await page.goto(studioPath);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByText("空间单元库")).toBeVisible();
  await page.getByRole("button", { name: /学习与活动空间/ }).first().click();
  await page.getByRole("button", { name: "6-6", exact: true }).click();
  await expect(page.locator("button[data-locked]").first()).toBeVisible();
  await expect(page.getByRole("radio", { name: /日照/ })).toBeEnabled({ timeout: 10_000 });
});

test("P1 switches sunlight and wind as one primary layer", async ({ page }) => {
  await page.getByRole("radio", { name: /日照/ }).click();
  await expect(page.locator('[data-analysis-cell="sunlight"]').first()).toBeVisible();
  await expect(page.getByTestId("analysis-legend")).toBeVisible();
  await expect(page.getByTestId("space-unit-code").first()).toBeVisible();

  await page.getByRole("radio", { name: /风环境/ }).click();
  await expect(page.getByRole("radio", { name: /日照/ })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: /风环境/ })).toBeChecked();
  await expect(page.getByTestId("wind-vector-arrow").first()).toBeVisible();

  await page.getByLabel("覆盖层透明度").fill("0.7");
  await expect(page.getByText("70%")).toBeVisible();
});

test("P1 creates, directs, confirms, modifies, and deletes a 2D VisibilityProbe", async ({ page }) => {
  test.setTimeout(60_000);
  await page.getByRole("radio", { name: /视线分析/ }).click();
  await expect(page.getByTestId("analysis-layer-panel").getByText(/点击合法空白网格/)).toBeVisible();
  await page.getByRole("button", { name: "11-9", exact: true }).click();

  await expect(page.getByLabel("视点高度 (m)")).toHaveValue("1.6");
  await expect(page.getByLabel("水平视场角 (°)")).toHaveValue("90");
  await page.getByLabel("水平视场角 (°)").fill("80");
  await page.getByLabel("最大距离 (m)").fill("60");

  const handle = page.getByTestId("probe-heading-handle");
  await expect(handle).toBeVisible();
  const box = await handle.boundingBox();
  if (!box) throw new Error("Probe heading handle has no bounding box.");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + 45, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByLabel("朝向 (°)")).not.toHaveValue("0");

  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page.getByTestId("visibility-fan")).toBeVisible();
  await expect(page.getByRole("button", { name: /进入视点/ })).toHaveCount(0);
  await expect(page.getByTestId("analysis-layer-panel").getByText(/视线分析基于当前布局包络/)).toBeVisible();

  await page.getByRole("button", { name: "修改视点" }).click();
  await page.getByLabel("视点高度 (m)").fill("1.2");
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page.getByText(/视点 1.20m/)).toBeVisible();

  const persistedAnalysis = await page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio-analysis.dtwin-student-community.v1") ?? "{}"));
  expect(persistedAnalysis).toMatchObject({ activeLayer: "visibility", visibilityProbes: [expect.objectContaining({ eyeHeightM: 1.2 })] });
  await expect(page.getByRole("radio", { name: /视线分析/ })).toBeChecked();
  await expect(page.getByTestId("visibility-fan")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/视点 1.20m/)).toBeVisible();

  await page.getByRole("button", { name: "删除视点" }).click();
  await expect(page.getByTestId("analysis-layer-panel").getByText(/点击合法空白网格/)).toBeVisible();
  await page.getByRole("radio", { name: "关闭" }).click();
  await expect(page.getByRole("radio", { name: "关闭" })).toBeChecked();

  const placement = page.locator("button[data-locked]").first();
  await placement.click();
  await page.keyboard.press("r");
  await expect(placement).toHaveAttribute("title", /90deg/);
  await page.getByRole("button", { name: "撤销布局操作" }).click();
  await expect(placement).toHaveAttribute("title", /0deg/);
});
test("P1.1 rejects one Candidate operation in Suggestions without changing the formal layout", async ({ page }) => {
  const formalCellCount = await page.locator("button[data-locked]").count();
  await page.getByTestId("decision-requirement").fill("提高绿化");
  await page.getByTestId("decision-generate").click();
  await page.getByTestId("assistant-use-basic").click();
  await expect(page.getByTestId("candidate-review")).toBeVisible({ timeout: 30_000 });
  const candidateOperation = page.locator("[data-candidate-operation]").first();
  await expect(candidateOperation).toBeVisible();
  await page.getByRole("button", { name: "拒绝此项", exact: true }).first().hover();
  await expect(candidateOperation).toHaveClass(/ring-cyan-500/);
  await page.getByRole("button", { name: "拒绝此项", exact: true }).first().click();
  await expect(page.getByTestId("candidate-completion-summary")).toBeVisible();
  await expect(page.getByTestId("candidate-sticky-actions")).toHaveCount(0);
  await expect(page.locator("button[data-locked]")).toHaveCount(formalCellCount);
});
test("P1.1 opens a true axonometric view from 2D and restores the selected view", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

  await page.getByRole("button", { name: "轴测", exact: true }).click();
  await expect(page.locator('[data-three-viewport="orthographic"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "轴测", exact: true })).toHaveClass(/bg-blue-600/);

  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator('[data-three-viewport="perspective"]')).toBeVisible();

  await page.getByRole("button", { name: "轴测", exact: true }).click();
  await expect(page.locator('[data-three-viewport="orthographic"]')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => JSON.parse(window.localStorage.getItem("cospace.studio.layout.dtwin-student-community") ?? "{}").viewMode)).toBe("axonometric");

  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByTestId("studio-2d-grid")).toBeVisible();
  expect(consoleErrors).toEqual([]);
});
