import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1230, height: 825 },
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(pathToFileURL("dist/交互样例.html").href);
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.screenshot({ path: "dist/preview.png" });
  await click("＋ 收录");
  await page.locator("mark").click();
  assert.deepEqual(await page.locator(".air-bubble button").allTextContents(), [
    "追问",
    "摘录",
  ]);
  await page.getByText("译文  ·  快速模型").waitFor();
  await page.locator("mark").click();
  await page.waitForTimeout(800);
  assert.equal(await page.getByText("译文  ·  快速模型").count(), 1);
  await page.locator(".air-chip").waitFor();
  await page.locator(".air-input").fill("还有哪些证据？");
  await page.locator("aside select").selectOption("本地模型");
  await click("发送 ↑");
  await page.getByText("回答  ·  本地模型").waitFor();
  const folds = page.locator(".air-fold");
  const cards = page.locator(".air-translation");
  const states = () =>
    cards.evaluateAll((entries) =>
      entries.map(
        (entry) => !!entry.querySelector(".air-answer")?.offsetHeight,
      ),
    );
  for (const [i, selector] of ["#a", "#c"].entries()) {
    await page.locator(selector).evaluate((node) => {
      const selection = window.getSelection();
      selection.selectAllChildren(node);
      node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      selection.removeAllRanges();
    });
    await cards.nth(i + 1).waitFor();
  }
  assert.deepEqual(await states(), [false, true, true]);
  assert.equal(await folds.count(), 1);
  assert.equal(await page.locator(".air-question:visible").count(), 2);
  assert.match(await folds.first().innerText(), /第 1 页 · Varying/);
  await folds.first().click();
  assert.equal(
    await page.locator(".air-translation .air-answer:visible").count(),
    3,
  );
  await folds.first().press("Enter");
  assert.equal(
    await page.locator(".air-translation .air-answer:visible").count(),
    2,
  );
  await click("清除早期译文");
  assert.deepEqual(await states(), [true, true]);
  assert.equal(await page.locator(".air-question:visible").count(), 2);
  assert.equal(await folds.count(), 0);
  await click("恢复早期译文");
  assert.deepEqual(await states(), [false, true, true]);
  await click("翻译");
  await click("翻译全文");
  await page.getByText("1 / 3 段已翻译", { exact: false }).waitFor();
  await click("停止生成");
  await click("继续翻译");
  await page.getByText("已完成").waitFor();
  await click("收录 1");
  await page.locator(".air-thought").fill("回看跨场景实验");
  await click("整理并预览");
  await page.locator(".air-review").waitFor();
  assert.match(
    await page.locator(".air-review").inputValue(),
    /回看跨场景实验/,
  );
  await click("确认写入");
  assert.match(await page.locator("dialog pre").innerText(), /#page=1/);
  await click("关闭");
  await click("收录 0");
  await click("文献记录 ↗");
  await click("关闭");
  await click("模型");
  assert.equal(
    await page.locator("dialog select").first().inputValue(),
    "本地模型",
  );
  await click("关闭");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  assert.deepEqual(errors, []);
  console.log("UI OK");
} finally {
  await browser.close();
}
