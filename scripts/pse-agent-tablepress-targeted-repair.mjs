/**
 * Authorized one-time TablePress index repair on the existing PSE WordPress.
 * This makes exactly one POST from WP Admin after an independent preflight.
 * Never touches CMS Page/Post records or issues public Agent messages.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";

const env = {};
for (const line of String(process.env.ENV_FILE||"").split(/\r?\n/)) {
  const match=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/);
  if(match) env[match[1]]=match[2].trim().replace(/^["']|["']$/g,"");
}
const admin = new URL(env.WC_URL||"");
assert(admin.protocol==="https:" &&
  ["admin.pse.vn","admin-pse.webnvn.com"].includes(admin.hostname) &&
  ["","/"].includes(admin.pathname) && !admin.search && !admin.hash &&
  !admin.username && !admin.password && (!admin.port||admin.port==="443"));
assert.equal(process.env.PSE_TABLEPRESS_EXPECTED_RUN_SCOPE,
  "11_PUBLISHED_70_CHUNKS_20261213", "Explicit one-time scope not enabled");
const user=process.env.WP_ADMIN_USERNAME;
const pass=process.env.WP_ADMIN_PASSWORD;
assert(user&&pass,"WordPress Admin credentials unavailable");

const browser=await chromium.launch({headless:true});
try {
  const context=await browser.newContext({viewport:{width:1380,height:900}});
  const page=await context.newPage();
  await page.goto(admin.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  if(await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(user);
    await page.locator("#user_pass").fill(pass);
    const text=await page.locator("#loginform").innerText();
    const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)
      ||text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if(m) {
      const a=+m[1],b=+m[3],num=({"+":a+b,"-":a-b,"x":a*b,"×":a*b,"*":a*b})[m[2]];
      const captcha=page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]').first();
      assert(await captcha.count(), "Arithmetic login input absent");
      await captcha.fill(String(num));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:25000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin") &&
      !document.querySelector("#loginform"),null,{timeout:45000});
  }
  const uri=admin.origin+"/wp-admin/admin.php?page=pse-agent-tablepress-repair-once";
  const loaded=await page.goto(uri,{waitUntil:"domcontentloaded",timeout:65000});
  assert.equal(loaded?.status(),200,"Admin recovery screen not available");
  assert(page.url().startsWith(admin.origin+"/wp-admin/"),"Unexpected WordPress redirect");
  const form=page.locator('form[action*="admin-post.php"]:has(input[name="confirm_scope"])');
  if (await form.count() !== 1) {
    const pageInfo=await page.evaluate(() => ({
      path:location.pathname,
      heading:(document.querySelector("#wpbody-content h1")?.textContent||"").trim(),
      excerpt:(document.querySelector("#wpbody-content")?.textContent||"").trim().slice(0,650),
      adminFormCount:document.querySelectorAll('form[action*="admin-post.php"]').length,
    }));
    console.error("PSE_TABLEPRESS_REPAIR_BLOCKED_PREFLIGHT="+JSON.stringify(pageInfo));
  }
  assert.equal(await form.count(),1,"Missing narrowly scoped repair action");
  assert.equal(await form.locator('input[name=confirm_scope]').getAttribute("value"),
    "PSE_11_PUBLISHED_TABLES_ONLY");
  assert.equal(await form.locator('input[name=action]').getAttribute("value"),
    "pse_agent_tablepress_repair_once");
  assert((await form.locator('input[name="_wpnonce"]').getAttribute("value")||"").length>=6,
    "Missing WordPress CSRF nonce");

  const text=await page.locator("#wpbody-content").innerText();
  console.log("PSE_TABLEPRESS_REPAIR_EXPECTED_SOURCE_SET=11");
  assert(text.includes("Đúng 11 nguồn cho phép."),"No exact target list proof");
  if(text.includes("Đang thiếu 0 nguồn / 0 chunk")) {
    console.log("PSE_TABLEPRESS_RECOVERY_ALREADY_COMPLETE=PASS; CMS_WRITES=0");
    process.exitCode=0;
  } else {
    assert(text.includes("Đang thiếu 11 nguồn / 70 chunk"),
      "Source counts changed; do not submit recovery action");
    // Only permitted POST; WordPress verifies user, CSRF nonce and immutable IDs.
    const responsePromise=page.waitForResponse(r=>
      r.url().startsWith(admin.origin+"/wp-admin/admin-post.php") &&
      r.request().method()==="POST", {timeout:90000});
    await form.locator('button[type=submit],button').click({noWaitAfter:true});
    const response=await responsePromise;
    assert.equal(response.status(),200,"Recovery POST did not succeed");
    await page.waitForLoadState("domcontentloaded");
    const output=await page.locator("body").innerText();
    assert(output.includes("RECOVERY=PASS; newly_indexed=11; already_complete=0; original_cms_writes=0."),
      "Recovery result did not attest exactly 11 repaired sources");
    console.log("PSE_TABLEPRESS_RECOVERY=PASS updated_sources=11 expected_new_chunks=70 original_cms_writes=0");
  }
  await context.close();
} finally {
  await browser.close();
}
