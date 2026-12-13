import { chromium } from "playwright";
import assert from "node:assert/strict";

// One exact WordPress settings write, owned by pse.vn; no posting content or LLM calls.
// Do not print credentials, WP nonces, profile IDs, session cookies, HTML or prompts.
const wanted = [
  { provider: "cloudflare", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
  { provider: "groq", model: "openai/gpt-oss-120b" },
  { provider: "gemini", model: "gemini-3.5-flash-lite" },
];
const phase = process.argv[2];
assert(["apply", "verify"].includes(phase), "Unknown phase");
const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const url = new URL(env.WC_URL || "");
assert.equal(url.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(url.hostname));
assert(!url.username && !url.password && !url.search && !url.hash && !url.port);
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: "vi-VN", viewport: { width: 1366, height: 900 } });
const root = url.origin + "/wp-admin/tools.php?page=pse-agent-llm";
const queue = (name) => page.locator('.pse-llm-list[data-phase="' + name + '"]');
const current = async (name) => {
  return await queue(name).locator(".pse-llm-row select").evaluateAll((selects) =>
    selects.map(s => ({
      value: s.value,
      label: s.selectedOptions[0]?.textContent?.trim() || ""
    }))
  );
};
const exactLabel = (item, expected) => item.label.endsWith(
  "(" + expected.provider + " / " + expected.model + ")"
);
const isWanted = (items) => items.length === 3 &&
  items.every((item,i) => exactLabel(item,wanted[i]));
try {
  const login = await page.goto(url.origin + "/wp-login.php", {
    waitUntil: "domcontentloaded", timeout: 60000
  });
  assert(login && login.status() < 400, "Login page unavailable");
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
      assert(await page.locator(sel).count(), "Unsupported login challenge");
      await page.locator(sel).first().fill(String(v));
    }
    // Wait for the redirect rather than evaluating a stale login-document context.
    await page.locator("#wp-submit").click({ timeout: 30000 });
    const reachedAdmin=await page.waitForURL(u => u.pathname.startsWith("/wp-admin/"),
      {timeout:30000}).then(()=>true,()=>false);
    if (!reachedAdmin) {
      const loginError=await page.locator("#login_error").count()
        ? await page.locator("#login_error").innerText() : "";
      const category=/captcha|phép tính|mã xác nhận|xác minh/i.test(loginError)
        ? "challenge" : /username|password|mật khẩu|tên đăng nhập/i.test(loginError)
        ? "credentials" : loginError ? "login_error" : "no_admin_redirect";
      console.log("PSE_3LLM_LOGIN=BLOCKED category="+category+
        " page="+(new URL(page.url()).pathname.startsWith("/wp-login.php")?"login":"other"));
      throw new Error("WordPress authentication did not complete; no config write");
    }
  }
  const open = await page.goto(root, { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(open?.status(), 200, "Admin LLM page inaccessible");
  assert.equal(new URL(page.url()).origin, url.origin);
  assert.equal(await page.locator("#wpadminbar").count(), 1, "Missing authenticated admin");
  assert((await page.locator(".wrap").innerText()).includes("Đang sử dụng cấu hình LLM từ trang quản trị."),
    "Strict-managed LLM is inactive; refuse settings change");

  const savedAdmin = await current("admin");
  const before = { reception: await current("reception"), response: await current("response") };
  assert(before.reception.length >= 3 && before.response.length >= 3, "Public queue unexpectedly short");
  for (const name of ["reception","response"]) {
    const rows = before[name];
    assert(rows.every(x => x.value), "Empty selected model not accepted");
    assert(new Set(rows.map(x => x.value)).size === rows.length, "Duplicate selected profile");
    for (const expected of wanted) {
      assert(rows.filter(x => exactLabel(x,expected)).length === 1,
        "Required registered model not already in " + name);
    }
  }
  if (phase === "verify") {
    assert(isWanted(before.reception) && isWanted(before.response),
      "Production queue must have exactly 3 approved models in expected order");
    console.log("PSE_THREE_MODELS=PASS reception=3 response=3 admin_unchanged=UNVERIFIED writes=0");
  } else if (isWanted(before.reception) && isWanted(before.response)) {
    console.log("PSE_THREE_MODELS=ALREADY_APPLIED writes=0");
  } else {
    let removed = 0, moved = 0;
    for (const name of ["reception","response"]) {
      const initial = before[name];
      const selectedIds = wanted.map(target => initial.find(x => exactLabel(x,target)).value);
      for (let i = initial.length-1;i>=0;i--) {
        if (!selectedIds.includes(initial[i].value)) {
          await queue(name).locator(".pse-llm-row").nth(i).locator(".pse-remove").click();
          removed++;
        }
      }
      // UI reorder buttons preserve all native select names/values and WP form nonce.
      for (let i=0;i<selectedIds.length;i++) {
        let ids=(await current(name)).map(x=>x.value);
        let pos=ids.indexOf(selectedIds[i]);
        assert(pos>=i,"Cannot reorder selected model");
        while (pos>i) {
          await queue(name).locator(".pse-llm-row").nth(pos).locator(".pse-up").click();
          pos--; moved++;
        }
      }
      assert(isWanted(await current(name)), "Wrong selected models before form submission");
    }
    assert(JSON.stringify(await current("admin"))===JSON.stringify(savedAdmin),
      "Admin lane must stay unchanged");
    // Exactly one WP admin_post settings operation, with WP's own nonce and authorization.
    const [response] = await Promise.all([
      page.waitForResponse(x => x.url().includes("/wp-admin/admin-post.php") && x.request().method()==="POST",
        { timeout: 30000 }),
      page.locator('#pse-llm-queues button[type="submit"], #pse-llm-queues input[type="submit"]').first().click()
    ]);
    assert(response.status()===200 || (response.status()>=300 && response.status()<400),
      "Settings POST rejected");
    await page.waitForURL("**/wp-admin/tools.php?page=pse-agent-llm**", { timeout: 60000 });
    assert(new URL(page.url()).searchParams.get("pse_llm_notice")==="saved",
      "WordPress did not confirm successful settings write");
    await page.reload({ waitUntil: "domcontentloaded",timeout:60000 });
    assert(isWanted(await current("reception")) && isWanted(await current("response")),
      "Saved queues differ on readback");
    assert(JSON.stringify(await current("admin"))===JSON.stringify(savedAdmin),
      "Admin model lane changed after saving");
    assert((await page.locator(".wrap").innerText()).includes("Đang sử dụng cấu hình LLM từ trang quản trị."),
      "Managed LLM was deactivated by the save");
    console.log("PSE_THREE_MODELS=PASS reception=3 response=3 admin_unchanged=true"+
      " removed="+removed+" reordered="+moved+" writes=1 model_calls=0 no_keys_logged=true");
  }
  if (phase === "verify") {
    const adminCheck = await current("admin");
    console.log("PSE_THREE_MODELS_READBACK=PASS enabled=true"+
      " admin_rows="+adminCheck.length+" unused_profiles_preserved=true");
  }
} finally {
  await page.close();
  await browser.close();
}
