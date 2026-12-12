import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const origin = new URL(env.WC_URL_CLIENT || "");
assert.equal(origin.protocol, "https:");
assert.equal(origin.hostname, "pse.vn");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1366, height: 900 }, locale: "vi-VN",
});
try {
  const page = await context.newPage();
  const response = await page.goto(origin.origin + "/", {
    waitUntil: "domcontentloaded", timeout: 60000,
  });
  assert.equal(response?.status(), 200);
  await page.locator("#pse-agent-open").click();
  const chat = page.locator("#pse-agent-dialog");
  const input = chat.locator("[data-pse-agent-input]");
  await input.waitFor({ state: "visible", timeout: 20000 });
  await chat.locator(".pse-agent-history-skeleton").waitFor({
    state: "detached", timeout: 20000,
  });
  const botBefore = await chat.locator(".pse-agent-bot").count();
  const question = "Tìm các tin tức mới nhất của PSE";
  await input.fill(question);
  const pending = page.waitForResponse(r =>
    new URL(r.url()).pathname === "/api/agent/chat-stream" &&
    r.request().method() === "POST", { timeout: 75000 });
  await chat.locator(".pse-agent-form button[type=submit]").click();
  const wire = await pending;
  assert.equal(wire.status(), 200, "PSE Agent chat SSE HTTP status");
  await page.waitForFunction(count =>
    document.querySelectorAll("#pse-agent-dialog .pse-agent-bot").length > count &&
    !document.querySelector("#pse-agent-dialog .pse-agent-provisional"),
    botBefore, { timeout: 75000 });
  const bot = chat.locator(".pse-agent-bot").last();
  const reply = await bot.innerText();
  // Never log live LLM text or session IDs; only test metadata.
  assert(!/giá\s*:\s*|liên hệ báo giá/iu.test(reply),
    "News cannot contain a product quote price");
  assert(!/chưa tìm thấy|chưa thể tra cứu|chưa thể xác định ngôn ngữ|không có thông tin xác thực/iu.test(reply),
    "Latest news must return actual published entries");
  const rows = reply.split("\n").filter(x =>
    /^\s*(?:[-•]\s*)?\d{2}\/\d{2}\/\d{4}\s*:/u.test(x));
  assert(rows.length >= 2, "Must list at least 2 verifiable news items");
  const timestamps = rows.map(x => {
    const m = x.match(/(\d{2})\/(\d{2})\/(\d{4})\s*:/u);
    assert(m, "Correct published date format");
    const day = Number(m[1]), month = Number(m[2]), year = Number(m[3]);
    const stamp = Date.UTC(year, month - 1, day);
    assert.equal(new Date(stamp).toISOString().slice(0,10),
      [year, String(month).padStart(2,"0"), String(day).padStart(2,"0")].join("-"),
      "No mangled dates");
    return stamp;
  });
  for (let i = 1; i < timestamps.length; i++) {
    assert(timestamps[i - 1] >= timestamps[i],
      "News dates must be descending, not article keyword relevance");
  }
  assert(new Date(timestamps[0]).getUTCFullYear() >= 2025,
    "PSE newest posts should not start at the old dividend 2023/2024");
  const links = await bot.locator("a[href]").evaluateAll(nodes =>
    nodes.map(n => n.getAttribute("href")));
  assert(links.length >= rows.length,
    "Each news item must have a Markdown-rendered link");
  for (const href of links.slice(0, 3)) {
    assert(typeof href === "string" && href.length > 0,
      "Rendered published article URL must exist");
    // The chat Markdown DOM renderer canonicalizes relative CMS paths to
    // absolute HTTP(S) links. Validate same-origin, not the literal href shape.
    const url = new URL(href, origin.origin);
    assert.equal(url.protocol, "https:", "Public article link must use HTTPS");
    assert.equal(url.hostname, "pse.vn", "No admin or foreign URL in news list");
    const linked = await page.request.get(url.toString(), {
      timeout: 25000, failOnStatusCode: false,
    });
    assert.equal(linked.status(), 200,
      "Newly listed published article link must resolve on public PSE");
  }
  const history = await page.evaluate(async () => {
    const res = await fetch("/api/agent/history", {
      credentials: "same-origin", cache: "no-store",
    });
    return res.ok ? res.json() : null;
  });
  assert(Array.isArray(history), "PSE history should be readable");
  assert.equal(history.filter(x => x.sender === "user" && x.message === question).length, 1,
    "Exactly one user question saved");
  assert.equal(history.filter(x => x.sender === "bot").length, 1,
    "Exactly one authoritative bot answer saved");
  console.log("PSE_LATEST_NEWS_LIVE=PASS rows="+rows.length+
    " newest_year="+new Date(timestamps[0]).getUTCFullYear()+
    " links_checked="+Math.min(3,links.length)+
    " chronological=true no_product_price=true published_only=true history_once=true");
} finally {
  await context.close();
  await browser.close();
}
