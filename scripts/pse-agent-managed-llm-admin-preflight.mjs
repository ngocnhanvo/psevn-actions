import { chromium } from "playwright";
import assert from "node:assert/strict";

// Production audit of admin LLM selection; no forms submitted, no API requests.
// Never print model choices, provider secret values, prompts or HTML.
const phase = process.argv[2];
assert(["pre", "post"].includes(phase), "Unknown audit phase");
const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^[\x22']|[\x22']$/g, "");
}
const url = new URL(env.WC_URL || "");
assert.equal(url.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(url.hostname));
assert(!url.username && !url.password && !url.search && !url.hash);
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: "vi-VN", viewport: { width: 1366, height: 900 } });
try {
  const login = await page.goto(url.origin + "/wp-login.php", {
    waitUntil: "domcontentloaded", timeout: 60000
  });
  assert(login && login.status() < 400, "WordPress login page unavailable");
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const t = await page.locator("#loginform").innerText();
    const ch = t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
               t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (ch) {
      const a = Number(ch[1]), b = Number(ch[3]);
      const v = ch[2] === "+" ? a+b : ch[2] === "-" ? a-b : a*b;
      const sel = '#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]';
      assert(await page.locator(sel).count(), "Unknown WordPress login challenge");
      await page.locator(sel).first().fill(String(v));
    }
    await page.locator("#wp-submit").click({ noWaitAfter: true, timeout: 30000 });
    await page.waitForFunction(() => location.pathname.startsWith("/wp-admin/") && !document.querySelector("#loginform"),
      null, { timeout: 60000 });
  }
  const res = await page.goto(url.origin + "/wp-admin/tools.php?page=pse-agent-llm", {
    waitUntil: "domcontentloaded", timeout: 60000
  });
  assert.equal(res?.status(), 200, "PSE LLM admin unavailable");
  assert.equal(new URL(page.url()).origin, url.origin);
  assert.equal(await page.locator("#wpadminbar").count(), 1, "Admin login was not accepted");
  const body = await page.locator(".wrap").innerText();
  assert(body.includes("Đang sử dụng cấu hình LLM từ trang quản trị."),
    "Fail-closed release blocked: managed queues must be active in WordPress first");
  const counts = {};
  for (const key of ["reception", "response"]) {
    counts[key] = await page.locator('.pse-llm-list[data-phase="' + key + '"] .pse-llm-row').count();
    assert(counts[key] > 0, "Managed public LLM lane is empty: " + key);
  }
  if (phase === "post") {
    assert(await page.locator('.pse-llm-list[data-phase="admin"]').count() === 1,
      "Admin-only priority lane was not deployed");
    assert(body.includes("không được Agent sử dụng tự động"),
      "Strict managed-only mode description missing after deployment");
    counts.admin = await page.locator('.pse-llm-list[data-phase="admin"] .pse-llm-row').count();
  }
  assert(!/(?:sk-[A-Za-z0-9]{18,}|gsk_[A-Za-z0-9]{18,}|AIza[A-Za-z0-9_-]{20,})/.test(body),
    "Raw secret appears in admin UI");
  console.log("PSE_MANAGED_LLM_ADMIN_AUDIT=PASS " + JSON.stringify({
    phase, active: true, queues: counts, writes: 0, model_calls: 0
  }));
} finally {
  await page.close();
  await browser.close();
}
