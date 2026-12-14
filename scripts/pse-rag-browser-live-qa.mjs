import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const configs = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (match) configs[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
// The public production origin is pse.vn, not the legacy testing domain.
const origin = new URL("https://pse.vn/");
assert.equal(origin.protocol, "https:");
assert.equal(origin.hostname, "pse.vn");
assert.equal(origin.pathname, "/");
assert(!origin.search && !origin.hash);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  let agentRequests = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/agent/")) agentRequests++;
  });
  const home = await page.goto(origin.origin + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(home?.status(), 200);
  assert.equal(agentRequests, 0, "Agent API must be lazy before visitor click");

  const seen = [];
  await page.route("**/api/agent/history", route =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  // Current production Astro uses SSE by default. Intercept only this exact
  // path to prove locale/session envelope without a real model call.
  await page.route("**/api/agent/chat-stream", async route => {
    const body = route.request().postDataJSON();
    seen.push(body);
    await route.fulfill({
      status: 200, contentType: "text/event-stream; charset=utf-8",
      headers: { "cache-control": "no-store" },
      body: 'event: status\\ndata: {"text":"Đang tra cứu…"}\\n\\nevent: done\\ndata: {"reply":"PSE RAG synthetic locale verification passed."}\\n\\n'.replaceAll('\\n', '\n'),
    });
  });

  await page.locator("#pse-agent-open").click();
  const input = page.locator("#pse-agent-dialog [data-pse-agent-input]");
  await input.waitFor({ state: "visible", timeout: 15000 });
  await input.fill("Sản phẩm NPK của PSE");
  await page.locator("#pse-agent-dialog .pse-agent-form button[type=submit]").click();
  await page.waitForFunction(() => document.querySelector("#pse-agent-dialog")?.textContent?.includes("PSE RAG synthetic locale verification passed."), null, { timeout: 15000 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].locale, "vi", "Vietnamese route should forward VI locale");
  assert.equal(seen[0].message, "Sản phẩm NPK của PSE");
  assert(!("pageUrl" in seen[0]) && !("pageTitle" in seen[0]), "No page scope data may leak");

  await page.evaluate(() => document.documentElement.lang = "en");
  await input.fill("Company news");
  await page.locator("#pse-agent-dialog .pse-agent-form button[type=submit]").click();
  await page.waitForFunction(() => document.querySelectorAll("#pse-agent-dialog .pse-agent-bot").length > 2 && !document.querySelector("#pse-agent-dialog .pse-agent-provisional"), null, { timeout: 15000 });
  assert.equal(seen.length, 2);
  assert.equal(seen[1].locale, "en", "English route must forward EN locale");
  await page.unroute("**/api/agent/chat");
  const rejected = await page.evaluate(async () => {
    const response = await fetch("/api/agent/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "probe", locale: "../../bad" }),
      credentials: "same-origin",
    });
    return response.status;
  });
  assert.equal(rejected, 400, "Public Astro proxy must reject invalid locale");
  console.log("PSE_RAG_ASTRO_LIVE_QA=PASS lazy_chat, vi/en_locale_forwarding, malformed_locale_400, no_page_data");
} finally {
  await browser.close();
}
