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
  check((await panel.locator(".pse-agent-suggestions button").last().innerText()).trim() ===
    "Tài liệu mới nhất dành cho cổ đông", "INVESTOR_LATEST_DOCS_CTA");
  // ESC reference: CTAs belong to the initial assistant bubble after Copy,
  // not to a second footer toolbar above the composer.
  const firstWelcome = panel.locator(".pse-agent-bot").first();
  const nestedStarterLayout = async () => firstWelcome.evaluate(bubble => {
    const copy = bubble.querySelector(".pse-agent-message-copy");
    const group = bubble.querySelector(".pse-agent-suggestions");
    if (!copy || !group || group.querySelectorAll("button").length !== 3) return false;
    const c = copy.getBoundingClientRect(), g = group.getBoundingClientRect(),
          b = bubble.getBoundingClientRect();
    return g.top >= c.bottom - 2 && g.left >= b.left - 2 &&
      g.right <= b.right + 2 && g.height > 0 &&
      group.closest(".pse-agent-bot") === bubble;
  });
  check(await nestedStarterLayout() &&
    (await panel.locator(".pse-agent-panel > .pse-agent-suggestions").count()) === 0,
    "ESC_WELCOME_CTA_NESTED_DESKTOP");
  await page.setViewportSize({width:390,height:844});
  check(await nestedStarterLayout() &&
    await firstWelcome.locator(".pse-agent-suggestions button").first().isVisible(),
    "ESC_WELCOME_CTA_NESTED_MOBILE");
  await page.setViewportSize({width:1366,height:900});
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
  // Retry ONLY a transient browser transport failure on a read-only
  // navigation. The earlier real model request and stored conversation
  // are never repeated, preventing duplicate history or quota usage.
  let newsLoaded = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await page.goto(base + "/tin-tuc-su-kien", {
        waitUntil: "domcontentloaded", timeout: 60000,
      });
      if (!response?.ok()) throw new Error("News page HTTP " + String(response?.status()));
      newsLoaded = true;
      break;
    } catch (error) {
      const transient = /net::ERR_HTTP2_PROTOCOL_ERROR|net::ERR_CONNECTION_RESET|net::ERR_NETWORK_CHANGED/.test(String(error));
      if (!transient || attempt === 3) throw error;
      console.log("PSE_AGENT_BROWSER_NEWS_TRANSIENT_RETRY=" + attempt);
      await page.waitForTimeout(attempt * 600);
    }
  }
  check(newsLoaded, "NEWS_ROUTE_READINESS");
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

  // Exercise IME guards in real Chromium without submitting a second backend
  // question. Intercept requestSubmit only for this synchronous keyboard probe.
  const imeSubmissionCount = await mobile.evaluate(dialog => {
    const form = dialog.querySelector("form");
    const textarea = dialog.querySelector("textarea");
    const original = form.requestSubmit;
    let sent = 0;
    form.requestSubmit = () => { sent += 1; };
    try {
      textarea.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", isComposing: true, bubbles: true, cancelable: true
      }));
      textarea.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", shiftKey: true, bubbles: true, cancelable: true
      }));
      return sent;
    } finally {
      form.requestSubmit = original;
    }
  });
  check(imeSubmissionCount === 0, "CHROME_IME_COMPOSITION_GUARD");
  console.log("PSE_AGENT_BROWSER_MAIN_SESSION=PASS");
  await context.close();

  // Independent real WordPress-powered shareholder document response. This
  // fresh anonymous browser does not reuse the general-news conversation.
  const investorContext = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: "vi-VN" });
  try {
    const investorPage = await investorContext.newPage();
    const investorHome = await investorPage.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
    check(investorHome?.status() === 200, "INVESTOR_HOME_HTTP");
    await investorPage.locator("#pse-agent-open").click();
    const investorPanel = investorPage.locator("#pse-agent-dialog");
    await investorPanel.locator("[data-pse-agent-input]").waitFor({ state: "visible", timeout: 15000 });
    await investorPanel.locator(".pse-agent-history-skeleton").waitFor({ state: "detached", timeout: 15000 });
    const investorRequest = investorPage.waitForResponse(resp =>
      new URL(resp.url()).pathname === "/api/agent/chat-stream", { timeout: 90000 });
    await investorPanel.locator("[data-pse-agent-input]").fill("Tài liệu mới nhất dành cho cổ đông");
    await investorPanel.locator("[data-pse-agent-input]").press("Enter");
    const investorResponse = await investorRequest;
    check(investorResponse.status() === 200, "INVESTOR_CHAT_HTTP200");
    await investorPanel.locator(".pse-agent-provisional").waitFor({ state: "detached", timeout: 90000 });
    const investorReply = investorPanel.locator(".pse-agent-bot").last();
    await investorReply.waitFor({ state: "visible", timeout: 10000 });
    const investorText = (await investorReply.innerText()).trim();
    check(investorText.includes("Tài liệu cổ đông mới nhất trên PSE"), "INVESTOR_REAL_CATEGORY_RESULT");
    check(!investorText.includes("example.com") && !investorText.includes("2021.07.14"),
      "INVESTOR_NO_FABRICATED_2021_LINK");
    const investorUrls = await investorReply.locator("a").evaluateAll(nodes => nodes.map(node => {
      const url = new URL(node.href, location.href);
      return url.origin === location.origin ? url.pathname : "";
    }));
    const articleUrls = investorUrls.filter(url => url !== "/tin-tuc-su-kien/thong-tin-co-dong");
    check(articleUrls.length >= 2 &&
      articleUrls.every(url => url.startsWith("/") && !url.startsWith("//")) &&
      investorUrls.includes("/tin-tuc-su-kien/thong-tin-co-dong"),
      "INVESTOR_ARTICLE_LINKS_AND_ARCHIVE");

    // Independent production oracle: the public shareholder archive is the
    // source of truth for the current first page and ordering, not the Agent
    // reply, a hardcoded 2026 fixture or the RAG index under test.
    const archivePage = await investorContext.newPage();
    const archiveResponse = await archivePage.goto(
      base + "/tin-tuc-su-kien/thong-tin-co-dong",
      { waitUntil: "domcontentloaded", timeout: 60000 }
    );
    check(archiveResponse?.status() === 200, "INVESTOR_ARCHIVE_HTTP200");
    const archiveUrls = await archivePage.locator("a").evaluateAll(nodes => nodes
      .filter(node => (node.textContent || "").trim().toLocaleLowerCase("vi-VN") === "xem chi tiết")
      .map(node => new URL(node.href, location.href).pathname)
    );
    const normalizePostPath = value => value.length > 1 && value.endsWith("/") ? value.slice(0, -1) : value;
    const expectedFirstSix = archiveUrls.slice(0, 6).map(normalizePostPath);
    const actualFirstSix = articleUrls.slice(0, 6).map(normalizePostPath);
    console.log("PSE_INVESTOR_ARCHIVE_FIRST_SIX=" + JSON.stringify(expectedFirstSix));
    console.log("PSE_INVESTOR_AGENT_FIRST_SIX=" + JSON.stringify(actualFirstSix));
    check(expectedFirstSix.length === 6 &&
      new Set(expectedFirstSix).size === 6 &&
      actualFirstSix.length === 6 &&
      expectedFirstSix.every((url, index) => url === actualFirstSix[index]),
      "INVESTOR_LATEST_SIX_ARCHIVE_PARITY");
    await archivePage.close();

    const years = [...investorText.matchAll(/^-\s+(\d{2})\/(\d{2})\/(\d{4}):/gm)].map(match => Number(match[3]));
    check(years.length >= 2 && years.every(year => year >= 2026),
      "INVESTOR_PUBLISHED_DATES");
    const firstLink = new URL(articleUrls[0], base);
    const permalink = await investorPage.request.get(firstLink.toString(), { timeout: 30000 });
    check(permalink.status() === 200, "INVESTOR_REAL_POST_PERMALINK_HTTP200");
    console.log("PSE_AGENT_BROWSER_INVESTOR_REAL=PASS published_articles=" + articleUrls.length);
  } finally {
    await investorContext.close();
  }

  // Isolated synthetic browser session: route mocks are restricted to this
  // context; no fake content is written into PSE WordPress or public history.
  const isolated = await browser.newContext({ viewport: { width: 1150, height: 780 } });
  try {
    const probe = await isolated.newPage();
    const hostile = '<img src=x onerror=alert(1)> [unsafe](javascript:alert(1)) [PSE](https://pse.vn/) **An toàn**';
    const rows = Array.from({ length: 26 }, (_, index) => ({
      sender: index % 2 ? "bot" : "user",
      message: index === 1 ? hostile : "Nội dung kiểm thử hội thoại " + index,
    }));
    await probe.route("**/api/agent/history", route => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify(rows),
    }));
    const mockChat = [];
    await probe.route("**/api/agent/chat-stream", async route => {
      mockChat.push(route.request().method());
      await new Promise(resolve => setTimeout(resolve, 850));
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'event: status\ndata: {"text":"Đang tra cứu"}\n\nevent: done\ndata: {"reply":"Câu trả lời kiểm thử"}\n\n',
      });
    });
    const syntheticHome = await probe.goto(base + "/", {waitUntil:"domcontentloaded",timeout:60000});
    check(syntheticHome?.status() === 200, "ISOLATED_PROBE_HOME");
    await probe.locator("#pse-agent-open").click();
    const syntheticPanel = probe.locator("#pse-agent-dialog");
    const firstBot = syntheticPanel.locator(".pse-agent-bot").first();
    await firstBot.waitFor({ state: "visible", timeout: 15000 });
    const botContent = await firstBot.textContent();
    const safeUrls = await firstBot.locator("a").evaluateAll(links => links.map(link => link.href));
    check(Boolean(botContent?.includes("<img src=x onerror=alert(1)>") &&
      safeUrls.length === 1 && safeUrls[0] === "https://pse.vn/" &&
      (await firstBot.locator("img,script,iframe").count()) === 0 &&
      (await firstBot.locator("strong").count()) === 1), "HOSTILE_MARKDOWN_SAFE_DOM");

    const scroller = syntheticPanel.locator(".pse-agent-messages");
    const scrollable = await scroller.evaluate(node => node.scrollHeight > node.clientHeight + 100);
    check(scrollable, "SCROLL_PROBE_FIXTURE");
    const syntheticInput = syntheticPanel.locator("textarea");
    const minHeight = await syntheticInput.evaluate(node => node.getBoundingClientRect().height);
    await syntheticInput.fill("Dòng 1\nDòng 2\nDòng 3\nDòng 4\nDòng 5");
    const expandedHeight = await syntheticInput.evaluate(node => node.getBoundingClientRect().height);
    check(expandedHeight > minHeight && expandedHeight <= 114, "CHROME_TEXTAREA_AUTOGROW");

    const delayedRequest = probe.waitForRequest(req =>
      new URL(req.url()).pathname === "/api/agent/chat-stream", {timeout:15000});
    await syntheticInput.fill("Câu hỏi thử cuộn");
    await syntheticInput.press("Enter");
    await delayedRequest;
    const pendingBubble = syntheticPanel.locator(".pse-agent-provisional");
    await pendingBubble.waitFor({ state: "visible", timeout: 5000 });
    check(await pendingBubble.locator(".pse-agent-thinking-dot").count() === 3,
      "ESC_THREE_BOUNCING_DOTS");
    const stageLabel = await pendingBubble.locator(".pse-agent-thinking-label").innerText();
    check(stageLabel.includes("Đang") && stageLabel.trim().length >= 12, "ESC_PROCESS_STAGE_LABEL");
    const animationName = await pendingBubble.locator(".pse-agent-thinking-dot").first()
      .evaluate(node => getComputedStyle(node).animationName);
    check(animationName.includes("pse-agent-thinking-bounce"), "ESC_DOTS_ANIMATED");
    await scroller.evaluate(node => {
      node.scrollTop = 0;
      node.dispatchEvent(new WheelEvent("wheel", {deltaY:-140,bubbles:true}));
    });
    await syntheticPanel.locator(".pse-agent-bot").last().filter({
      hasText: "Câu trả lời kiểm thử",
    }).waitFor({state:"visible",timeout:15000});
    check(await syntheticPanel.locator(".pse-agent-provisional").count() === 0,
      "ESC_LOADING_REMOVED_ON_FINAL");
    const finalTop = await scroller.evaluate(node => node.scrollTop);
    check(finalTop === 0 && mockChat.length === 1 && mockChat[0] === "POST",
      "READER_SCROLL_NO_SNAP_ON_FINAL");
    check(await syntheticPanel.getAttribute("role") === "dialog" &&
      await syntheticPanel.locator('[role="log"]').count() === 1 &&
      await syntheticPanel.locator('textarea[aria-label]').count() === 1,
      "BASIC_AGENT_ACCESSIBLE_SEMANTICS");

    // Synthetic-only DELETE: mock a slow HTTP failure, verify skeleton and
    // restoration, then mock success. No real visitor history is touched here.
    let clearAttempts = 0;
    await probe.route("**/api/agent/history-clear", async route => {
      clearAttempts++;
      await new Promise(resolve => setTimeout(resolve, 1100));
      await route.fulfill({
        status: clearAttempts === 1 ? 503 : 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: clearAttempts > 1 }),
      });
    });
    const clearButton = syntheticPanel.locator('.pse-agent-actions button[title="Xóa lịch sử trò chuyện"]');
    probe.once("dialog", dialog => dialog.accept());
    await clearButton.click();
    await syntheticPanel.locator(".pse-agent-history-skeleton").waitFor({ state: "visible", timeout: 5000 });
    check(await syntheticPanel.locator(".pse-agent-messages").getAttribute("aria-busy") === "true" &&
      (await syntheticPanel.locator(".pse-agent-status").innerText()).includes("Đang xóa lịch sử") &&
      await syntheticPanel.locator("[data-pse-agent-input]").isDisabled(), "CLEAR_HISTORY_PENDING_SKELETON");
    await syntheticPanel.locator(".pse-agent-status").getByText("Không thể xóa lịch sử", { exact: false })
      .waitFor({ state: "visible", timeout: 10000 });
    check(await syntheticPanel.locator(".pse-agent-history-skeleton").count() === 0 &&
      await syntheticPanel.locator(".pse-agent-messages").getAttribute("aria-busy") === null &&
      (await syntheticPanel.locator(".pse-agent-messages").innerText()).includes("Nội dung kiểm thử hội thoại 0") &&
      await clearButton.isEnabled(), "CLEAR_HISTORY_FAILURE_RESTORES_TURNS");

    probe.once("dialog", dialog => dialog.accept());
    await clearButton.click();
    await syntheticPanel.locator(".pse-agent-history-skeleton").waitFor({ state: "visible", timeout: 5000 });
    await syntheticPanel.locator(".pse-agent-history-skeleton").waitFor({ state: "detached", timeout: 10000 });
    check(clearAttempts === 2 &&
      await syntheticPanel.locator(".pse-agent-messages").getAttribute("aria-busy") === null &&
      !(await syntheticPanel.locator(".pse-agent-messages").innerText()).includes("Nội dung kiểm thử hội thoại 0") &&
      (await syntheticPanel.locator(".pse-agent-messages").innerText()).includes("Xin chào!") &&
      (await syntheticPanel.locator(".pse-agent-bot .pse-agent-suggestions button").count()) === 3 &&
      (await syntheticPanel.locator(".pse-agent-suggestions button").last().innerText()).trim() ===
      "Tài liệu mới nhất dành cho cổ đông", "CLEAR_HISTORY_SUCCESS_RESETS_CTA");
  } finally {
    await isolated.close();
  }
  console.log("PSE_AGENT_BROWSER_QA=PASS desktop_mobile_global_history_clear_and_isolated_edge_probes");
} finally {
  await browser.close();
}
