import { chromium } from "playwright";
import assert from "node:assert/strict";

const values = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?(WC_URL_CLIENT)\s*=\s*(.*?)\s*$/);
  if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
}
const origin = new URL(values.WC_URL_CLIENT || "");
assert.equal(origin.protocol, "https:");
assert.equal(origin.pathname, "/");
assert(!origin.username && !origin.password && !origin.search && !origin.hash);
const base = origin.origin;

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const viewport of [
    { name: "DESKTOP", width: 1366, height: 900 },
    { name: "MOBILE", width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      locale: "vi-VN",
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.name));
      // Exercise the ACTUAL deployed PSE panel JS/CSS; fixtures protect CMS,
      // model quota and existing visitor sessions from UI-only acceptance.
      await page.route("**/api/agent/history", route => route.fulfill({
        status: 200, contentType: "application/json", body: "[]",
      }));
      await page.route("**/api/agent/chat-stream", route => route.fulfill({
        status: 200, contentType: "text/event-stream",
        body: 'event: status\ndata: {"text":"Đang tra cứu…"}\n\nevent: done\ndata: {"reply":"PSE đã tiếp nhận câu hỏi."}\n\n',
      }));
      await page.route("**/api/agent/history-clear", route => route.fulfill({
        status: 200, contentType: "application/json", body: '{"ok":true}',
      }));

      const home = await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 45000 });
      assert.equal(home?.status(), 200, "PSE homepage unavailable");
      const launcher = page.locator("#pse-agent-open");
      await launcher.waitFor({ state: "visible", timeout: 15000 });
      await launcher.click();
      const panel = page.locator("#pse-agent-dialog");
      const group = panel.locator(".pse-agent-suggestions");
      await group.waitFor({ state: "visible", timeout: 15000 });

      const geometry = async () => panel.evaluate(root => {
        const bubble = root.querySelector(".pse-agent-messages > .pse-agent-bot");
        const group = bubble?.querySelector(".pse-agent-suggestions");
        const copy = bubble?.querySelector(".pse-agent-message-copy");
        const composer = root.querySelector(".pse-agent-form");
        if (!bubble || !group || !copy || !composer ||
          group.querySelectorAll("button").length !== 3 ||
          group.getAttribute("role") !== "group") return false;
        const b = bubble.getBoundingClientRect();
        const g = group.getBoundingClientRect();
        const c = copy.getBoundingClientRect();
        const f = composer.getBoundingClientRect();
        const within = [...group.querySelectorAll("button")].every(button => {
          const rect = button.getBoundingClientRect();
          return rect.left >= b.left - 2 && rect.right <= b.right + 2 &&
            rect.width > 0 && rect.height > 0;
        });
        return within && group.parentElement === bubble && g.top >= c.bottom - 2 &&
          g.left >= b.left - 2 && g.right <= b.right + 2 &&
          f.top >= b.top && group.offsetParent !== null;
      });

      assert.equal(await geometry(), true, "CTAs must follow Copy within welcome bubble");
      assert.equal((await group.locator("button").last().innerText()).trim(),
        "Tài liệu mới nhất dành cho cổ đông");
      console.log("PSE_CTA_" + viewport.name + "_WELCOME_LAYOUT=PASS buttons=3 copy_first=1 in_bubble=1");

      const question = "PSE có những dòng sản phẩm phân bón nào?";
      const request = page.waitForRequest(req =>
        new URL(req.url()).pathname === "/api/agent/chat-stream" &&
        req.method() === "POST", { timeout: 12000 });
      await group.locator("button").first().click();
      const sent = await request;
      assert.equal(sent.postDataJSON()?.message, question);
      await group.waitFor({ state: "hidden", timeout: 10000 });
      await panel.locator(".pse-agent-form button[type=submit]").waitFor({ state: "visible" });
      console.log("PSE_CTA_" + viewport.name + "_CLICK_SEND=PASS mocked_transport=1 hidden_after_send=1");

      page.once("dialog", dialog => dialog.accept());
      await panel.locator('.pse-agent-actions button[title="Xóa lịch sử trò chuyện"]').click();
      await group.waitFor({ state: "visible", timeout: 12000 });
      assert.equal(await geometry(), true, "Clear must restore CTAs within welcome bubble");
      assert.equal(errors.length, 0, "Page JS exception");
      console.log("PSE_CTA_" + viewport.name + "_CLEAR_RESTORES=PASS nested=1 page_errors=0");
    } finally {
      await context.close();
    }
  }
  console.log("PSE_CTA_WELCOME_LIVE=PASS desktop=1 mobile=1 no_cms_writes=1 no_llm_calls=1 no_deploy=1");
} finally {
  await browser.close();
}
