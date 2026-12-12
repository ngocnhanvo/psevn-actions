import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { URL } from "node:url";

// Independent public-site oracle: compare the first six actual archive cards
// to a fresh Agent reply. Do not infer recency from article title prefixes.
const config = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const found = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (found) config[found[1]] = found[2].trim().replace(/^["']|["']$/g, "");
}
const origin = new URL(config.WC_URL_CLIENT || "");
assert.equal(origin.protocol, "https:");
assert.equal(origin.pathname, "/");
assert(!origin.username && !origin.password && !origin.search && !origin.hash);
const base = origin.origin;
const normalize = value => value.length > 1 && value.endsWith("/") ? value.slice(0, -1) : value;
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: "vi-VN" });
  try {
    const archive = await context.newPage();
    const res = await archive.goto(base + "/tin-tuc-su-kien/thong-tin-co-dong", {
      waitUntil: "domcontentloaded", timeout: 60000,
    });
    assert.equal(res?.status(), 200, "SHAREHOLDER_ARCHIVE_HTTP200");
    const archiveUrls = await archive.locator("a").evaluateAll(nodes => nodes
      .filter(node => (node.textContent || "").trim().toLocaleLowerCase("vi-VN") === "xem chi tiết")
      .map(node => new URL(node.href, location.href).pathname)
    );
    const expected = archiveUrls.slice(0, 6).map(normalize);
    console.log("SHAREHOLDER_ARCHIVE_FIRST_SIX=" + JSON.stringify(expected));
    assert.equal(expected.length, 6, "PUBLIC_ARCHIVE_MUST_HAVE_SIX_CARDS");
    assert.equal(new Set(expected).size, 6, "PUBLIC_ARCHIVE_CARD_PATHS_UNIQUE");
    await archive.close();

    const page = await context.newPage();
    assert.equal((await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 60000 }))?.status(), 200);
    await page.locator("#pse-agent-open").click();
    const panel = page.locator("#pse-agent-dialog");
    await panel.locator("[data-pse-agent-input]").waitFor({ state: "visible", timeout: 15000 });
    await panel.locator(".pse-agent-history-skeleton").waitFor({ state: "detached", timeout: 15000 });
    const request = page.waitForResponse(response => new URL(response.url()).pathname === "/api/agent/chat-stream", {
      timeout: 90000,
    });
    await panel.locator("[data-pse-agent-input]").fill("Tài liệu mới nhất dành cho cổ đông");
    await panel.locator("[data-pse-agent-input]").press("Enter");
    assert.equal((await request).status(), 200, "SHAREHOLDER_CHAT_HTTP200");
    await panel.locator(".pse-agent-provisional").waitFor({ state: "detached", timeout: 90000 });
    const reply = panel.locator(".pse-agent-bot").last();
    await reply.waitFor({ state: "visible", timeout: 15000 });
    const text = (await reply.innerText()).trim();
    assert(text.includes("Tài liệu cổ đông mới nhất trên PSE"), "SHAREHOLDER_VERIFIED_RESPONSE");
    const urls = await reply.locator("a").evaluateAll(nodes => nodes.map(node => {
      const u = new URL(node.href, location.href);
      return u.origin === location.origin ? u.pathname : "";
    }));
    const actual = urls
      .filter(path => path && path !== "/tin-tuc-su-kien/thong-tin-co-dong")
      .slice(0, 6).map(normalize);
    console.log("SHAREHOLDER_AGENT_FIRST_SIX=" + JSON.stringify(actual));
    assert.deepEqual(actual, expected, "SHAREHOLDER_AGENT_MUST_MATCH_LIVE_ARCHIVE_ORDER");
    const dates = [...text.matchAll(/^-\s+\d{2}\/\d{2}\/\d{4}:/gm)].length;
    assert.equal(dates, 6, "SHAREHOLDER_EXACTLY_SIX_DATED_LINKS");
    assert(!text.includes("example.com"), "SHAREHOLDER_NO_FABRICATED_LINK");
    console.log("SHAREHOLDER_ARCHIVE_PARITY=PASS count=6 order=exact no_cms_write=true");
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
