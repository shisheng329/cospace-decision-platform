import { expect, test, type Page } from "@playwright/test";
import { createDecisionAssistantSuccessEnvelope } from "./decision-assistant-api-mocks";

const studio = "/projects/dtwin-student-community/studio";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test.use({ viewport: { width: 1440, height: 900 } });

async function startDesign(page: Page, cell = "6-6") {
  await page.goto(studio);
  await page.getByRole("button", { name: /^学习与活动空间/ }).first().click();
  await button(page, cell).click();
  await button(page, "结束放置").click();
  await expect(page.getByTestId("radar-dimension-navigator")).toBeVisible();
}

async function save(page: Page, title: string) {
  await button(page, "保存方案").click();
  await page.getByLabel("方案标题").fill(title);
  await page.getByLabel("昵称（必填）").fill("回归测试");
  await button(page, "保存").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("solo continuity keeps undo history across a language switch", async ({ page }) => {
  await startDesign(page);
  await expect(button(page, "撤销布局操作")).toBeEnabled();
  await button(page, "English").click();
  await expect(button(page, "Undo layout operation")).toBeEnabled();
  await button(page, "Undo layout operation").click();
  await expect(page.locator("[data-placement-root]")).toHaveCount(0);
  await button(page, "Redo layout operation").click();
  await expect(page.locator("[data-placement-root]")).toHaveCount(1);
});

test("solo continuity restores the active viewpoint immediately and after reload", async ({ page }) => {
  await startDesign(page);
  await page.getByRole("radio", { name: /视线分析/ }).click();
  await button(page, "11-9").click();
  await button(page, "保存修改").click();
  await expect(page.getByTestId("visibility-fan")).toBeVisible();
  await save(page, "视点回退");
  await button(page, "修改视点").click();
  await page.getByLabel("视点高度 (m)").fill("1.2");
  await button(page, "保存修改").click();
  const layer = page.getByTestId("analysis-layer-panel");
  await expect(layer).toContainText("视点 1.20m");
  await save(page, "视点回退");
  await page.getByTestId("right-rail-toggle-versions").click();
  const history = page.getByTestId("version-history-panel");
  page.once("dialog", dialog => dialog.accept());
  await history.getByRole("button", { name: "恢复" }).last().click();
  await expect(history).toContainText(/v3.*恢复版本/);
  await expect(layer).toContainText("视点 1.60m");
  await expect(page.getByTestId("visibility-fan")).toBeVisible();
  await page.reload();
  await expect(layer).toContainText("视点 1.60m");
  await expect(page.getByTestId("visibility-fan")).toBeVisible();
});

test("solo continuity isolates assistant goals, messages and actions between designs", async ({ page, browser }) => {
  test.slow();
  await startDesign(page);
  await save(page, "方案甲");
  const other = await browser.newPage({ baseURL: page.url(), viewport: page.viewportSize() });
  await startDesign(other, "11-11");
  await save(other, "方案乙");
  const key = "cospace.designs.v1";
  const seed = await other.evaluate(key => localStorage.getItem(key), key);
  await other.close();
  const ids = await page.evaluate(({ key, seed }) => {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    const second = JSON.parse(seed ?? "{}");
    for (const field of ["designs", "versions", "workingRevisions"]) data[field].push(...second[field]);
    localStorage.setItem(key, JSON.stringify(data));
    return { first: String(data.designs[0].id), second: String(second.designs[0].id) };
  }, { key, seed });
  await page.route("**/api/decision-assistant", async route => {
    const request = route.request().postDataJSON();
    const metricId = request.semanticContext.evaluation.dimensions[0].metricId;
    await route.fulfill({ json: createDecisionAssistantSuccessEnvelope(request, {
      type: "intent", message: "优化中央区域。", executableRequested: false,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize", goals: [{ metricId, direction: "increase", priority: "primary", regionId: "central" }],
        regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [],
        forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: []
      }
    }) });
  });
  await page.goto(studio + "?layoutId=" + ids.first);
  await expect(page.getByTestId("radar-dimension-navigator")).toBeVisible();
  await page.getByTestId("decision-requirement").fill("中间有点挤");
  await page.getByTestId("decision-generate").click();
  const goal = page.getByTestId("assistant-current-goal-summary");
  await expect(goal).toBeVisible();
  await page.getByRole("link", { name: "方案库", exact: true }).click();
  await expect(page.getByRole("heading", { name: "方案乙" })).toBeVisible();
  await page.locator('a[href*="layoutId=' + ids.second + '"]').click();
  await page.waitForURL(studio + "?layoutId=" + ids.second);
  await expect(page.getByTestId("radar-dimension-navigator")).toBeVisible();
  await expect(page).toHaveURL(studio + "?layoutId=" + ids.second);
  await expect(goal).toHaveCount(0);
  await expect(page.getByText("中间有点挤", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("assistant-plan-intent")).toHaveCount(0);
});
