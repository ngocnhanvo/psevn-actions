import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { URL } from "node:url";

const configs = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const found = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (found) configs[found[1]] = found[2].trim().replace(/^["']|["']$/g, "");
}
const origin = new URL(configs.WC_URL_CLIENT || "");
assert.equal(origin.protocol, "https:");
assert.equal(origin.pathname, "/");
assert(!origin.username && !origin.password && !origin.search && !origin.hash);
const base = origin.origin;

function check(condition, label) {
  if (!condition) throw new Error("PSE_AGENT_BROWSER_FAIL=" + label);
  console.log("PSE_AGENT_BROWSER_" + label + "=PASS");
}
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    locale: "vi-VN",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const errors = [];
  let agentRequests = 0;
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/agent/")) agentRequests++;
  });
  const home = await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  check(home?.status() === 200, "HOME_HTTP");
  const launcher = page.locator("#pse-agent-open");
  await launcher.waitFor({ state: "visible", timeout: 10000 });
  check(agentRequests === 0, "NO_PRECLICK_AGENT_API");
  // Observe the first-click shell even if a warm JS module removes it within
  // one frame. Keep real history pending briefly to assert the second skeleton.
  await page.evaluate(() => {
    const dialog = document.getElementById("pse-agent-dialog");
    window.__pseBootSkeletonObserved = false;
    new MutationObserver(() => {
      if (dialog?.querySelector(".pse-agent-boot")) window.__pseBootSkeletonObserved = true;
    }).observe(dialog, { childList: true, subtree: true });
  });
  let delayedFirstHistory = false;
  await page.route("**/api/agent/history", async route => {
    if (!delayedFirstHistory) {
      delayedFirstHistory = true;
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
    await route.continue();
  });
  const initialHistory = page.waitForResponse(
    response => new URL(response.url()).pathname === "/api/agent/history",
    {timeout: 15000},
  );
  await launcher.click();
  const panel = page.locator("#pse-agent-dialog");
  check(await page.evaluate(() => window.__pseBootSkeletonObserved === true), "INSTANT_BOOT_SKELETON");
  await panel.locator(".pse-agent-history-skeleton").waitFor({ state: "visible", timeout: 15000 });
  check(true, "HISTORY_LOADING_SKELETON");
  await panel.locator("[data-pse-agent-input]").waitFor({ state: "visible", timeout: 15000 });
  const history = await initialHistory;
  await panel.locator(".pse-agent-history-skeleton").waitFor({ state: "detached", timeout: 15000 });
  check(true, "HISTORY_SKELETON_CLEARED");
  console.log("PSE_AGENT_BROWSER_INITIAL_HISTORY_HTTP=" + history.status());
  check(agentRequests > 0, "ONCLICK_ONLY_API");
  check((await panel.locator(".pse-agent-suggestions button").count()) === 3, "STARTER_PROMPTS");
  check(await panel.locator(".pse-agent-resize-handle").isVisible(), "DESKTOP_RESIZE_HANDLE");
  const textInput = panel.locator("[data-pse-agent-input]");
  await textInput.fill("Thử");
  await textInput.press("Shift+Enter");
  check((await textInput.inputValue()).includes("\n"), "MULTILINE_INPUT");
  await textInput.fill("");

  const cookies = await context.cookies(base);
  const tokenCookie = cookies.find((cookie) => cookie.name === "pse_agent_session");
  console.log("PSE_AGENT_SESSION_COOKIE_META=" + JSON.stringify({
    present: Boolean(tokenCookie),
    httpOnly: Boolean(tokenCookie?.httpOnly),
    secure: Boolean(tokenCookie?.secure),
    sameSiteLax: tokenCookie?.sameSite === "Lax",
  }));
  check(Boolean(tokenCookie && tokenCookie.httpOnly), "HTTPONLY_COOKIE");
  const secureCookie = Boolean(tokenCookie?.secure);
  if (!secureCookie) console.log("PSE_AGENT_BROWSER_SECURE_COOKIE=FAIL_PENDING_FIX");
  const question = "công ty làm về gì";
  await panel.locator("[data-pse-agent-input]").fill(question);
  const responsePending = page.waitForResponse(
    response => new URL(response.url()).pathname === "/api/agent/chat-stream" && response.request().method() === "POST",
    { timeout: 60000 }
  );
  await panel.locator(".pse-agent-form button[type=submit]").click();
  const chat = await responsePending;
  console.log("PSE_AGENT_BROWSER_CHAT_HTTP=" + chat.status());
  check(chat.status() === 200, "CHAT_HTTP200");
  check((chat.headers()["content-type"] || "").includes("text/event-stream"), "SSE_TRANSPORT");
  check(await panel.locator(".pse-agent-suggestions").isHidden(), "PROMPTS_HIDE_ON_SEND");
  await page.waitForFunction(() =>
    [...document.querySelectorAll("#pse-agent-dialog .pse-agent-bot")].some(node =>
      node.textContent && node.textContent.trim().length >= 45
      && !node.textContent.includes("Xin chào") && !node.textContent.includes("Không thể")
      && !node.textContent.includes("tạm thời")
    ), null, { timeout: 35000 }
  );
  check(true, "CHAT_RENDERED");
  const answerText = await panel.locator(".pse-agent-bot").last().innerText();
  check(!/blue[\\s-]?sea|xuongmunonbaohiem|(?:nón|mũ) bảo hiểm/iu.test(answerText), "NO_LEGACY_COMPANY_REPLY");
  check(/pse/i.test(answerText), "VERIFIED_PSE_IDENTITY_REPLY");
  check(!answerText.includes("**"), "MARKDOWN_NO_LITERAL_BOLD");
  check((await panel.locator(".pse-agent-bot strong").count()) > 0, "MARKDOWN_BOLD_DOM");
  await panel.locator(".pse-agent-bot .pse-agent-message-copy").last().click();
  const copiedReply = await page.evaluate(() => navigator.clipboard.readText());
  check(copiedReply.length > 20 && /pse/i.test(copiedReply), "COPY_RESPONSE");
  await panel.locator('.pse-agent-actions button[title="Sao chép hội thoại đang hiển thị"]').click();
  const copiedConversation = await page.evaluate(() => navigator.clipboard.readText());
  check(copiedConversation.includes("Bạn: " + question) && copiedConversation.includes("Trợ lý AI PSE:"), "COPY_CONVERSATION");

  const originalBox = await panel.boundingBox();
  const headerBox = await panel.locator(".pse-agent-header").boundingBox();
  if (originalBox && headerBox) {
    await page.mouse.move(headerBox.x + headerBox.width / 3, headerBox.y + 20);
    await page.mouse.down();
    await page.mouse.move(headerBox.x + headerBox.width / 3 - 55, headerBox.y - 20, { steps: 5 });
    await page.mouse.up();
    const moved = await panel.boundingBox();
    check(Boolean(moved && Math.abs(moved.x - originalBox.x) > 10), "DESKTOP_DRAG");
  }
  const beforeResize = await panel.boundingBox();
  const handleBox = await panel.locator(".pse-agent-resize-handle").boundingBox();
  if (beforeResize && handleBox) {
    await page.mouse.move(handleBox.x + 8, handleBox.y + 8);
    await page.mouse.down();
    await page.mouse.move(handleBox.x - 48, handleBox.y + 35, { steps: 5 });
    await page.mouse.up();
    const resized = await panel.boundingBox();
    check(Boolean(resized && resized.width > beforeResize.width + 10), "DESKTOP_RESIZE");
  }
  // Regression: a chat moved/resized at a large desktop width must remain
  // entirely reachable after a narrower browser window or device rotation.
  await page.setViewportSize({ width: 700, height: 560 });
  await page.waitForTimeout(100);
  const narrowed = await panel.boundingBox();
  check(Boolean(narrowed && narrowed.x >= 7 && narrowed.y >= 7 &&
    narrowed.x + narrowed.width <= 693 &&
    narrowed.y + narrowed.height <= 553), "DESKTOP_VIEWPORT_RESIZE_CLAMP");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  const rotated = await panel.boundingBox();
  const clearedMobileStyles = await panel.evaluate(node =>
    !node.style.left && !node.style.top && !node.style.width && !node.style.height
  );
  check(Boolean(rotated && rotated.x >= -1 && rotated.x + rotated.width <= 392 &&
    rotated.y >= -1 && rotated.y + rotated.height <= 846 &&
    clearedMobileStyles), "DESKTOP_TO_MOBILE_GEOMETRY_RESET");
  await page.setViewportSize({ width: 1366, height: 900 });

  const countBefore = await panel.locator(".pse-agent-user").count();
  check(countBefore === 1, "USER_TURN_RENDERED");
  await page.goto(base + "/tin-tuc-su-kien", { waitUntil: "domcontentloaded", timeout: 60000 });
  check((await page.locator("#pse-agent-open").count()) === 1, "GLOBAL_LAUNCHER_NEWS");
  await page.locator("#pse-agent-open").click();
  const restored = page.locator("#pse-agent-dialog .pse-agent-user");
  await restored.first().waitFor({state:"visible",timeout:15000});
  check((await restored.count()) === 1, "CROSS_ROUTE_HISTORY");

  page.once("dialog", dialog => dialog.accept());
  const clearResponse = page.waitForResponse(resp =>
    new URL(resp.url()).pathname === "/api/agent/history-clear", {timeout:25000}
  );
  await page.locator('#pse-agent-dialog .pse-agent-actions button[title="Xóa lịch sử trò chuyện"]').click();
  const cleared = await clearResponse;
  check(cleared.status() === 200, "AUTHORIZED_CLEAR_HTTP200");
  await page.reload({waitUntil:"domcontentloaded",timeout:60000});
  await page.locator("#pse-agent-open").click();
  await page.locator("#pse-agent-dialog [data-pse-agent-input]").waitFor({state:"visible",timeout:15000});
  await page.waitForTimeout(1200);
  check((await page.locator("#pse-agent-dialog .pse-agent-user").count()) === 0, "CLEAR_PERSISTS");

  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:"domcontentloaded",timeout:60000});
  await page.locator("#pse-agent-open").click();
  const mobile = page.locator("#pse-agent-dialog");
  await mobile.locator("[data-pse-agent-input]").waitFor({state:"visible",timeout:15000});
  const rect = await mobile.boundingBox();
  check(await mobile.locator(".pse-agent-resize-handle").isHidden(), "MOBILE_RESIZE_DISABLED");
  check(Boolean(rect && rect.x >= -1 && rect.x + rect.width <= 392 &&
    rect.y >= -1 && rect.y + rect.height <= 846), "MOBILE_VIEWPORT");
  await mobile.press("Escape");
  check(await mobile.isHidden(), "KEYBOARD_ESCAPE");
  check(errors.length === 0, "NO_PAGE_ERRORS");
  check(secureCookie, "SECURE_COOKIE");
  console.log("PSE_AGENT_BROWSER_QA=PASS desktop_mobile_global_history_clear");
  await context.close();
} finally {
  await browser.close();
}
