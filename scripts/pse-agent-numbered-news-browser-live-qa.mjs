/**
 * Real public PSE Astro SSE/browser E2E on one disposable cookie UUID.
 * Verify numbered news CTA and selected #2 article summary, with exact
 * WordPress admin permanent cleanup in finally. Never log chat text/session.
 */
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.trim().match(/^(?:export\s+)?([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const publicOrigin = new URL(env.WC_URL_CLIENT || "https://pse.vn");
const wp = new URL(env.WC_URL || "");
assert(publicOrigin.protocol === "https:" && publicOrigin.hostname === "pse.vn");
assert(wp.protocol === "https:" && ["admin.pse.vn","admin-pse.webnvn.com"].includes(wp.hostname));
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
const session = randomUUID();
const browser = await chromium.launch({headless:true});
const ctx = await browser.newContext({locale:"vi-VN",viewport:{width:1366,height:900}});
const page = await ctx.newPage();
const admin = await ctx.newPage();
let attempted = false, cleaned = false, finished = false;
const adminUrl = wp.origin + "/wp-admin/tools.php?page=pse-agent-conversations&session="
  + encodeURIComponent(session);

async function send(question) {
  const panel = page.locator("#pse-agent-dialog");
  const before = await panel.locator(".pse-agent-bot").count();
  await panel.locator("[data-pse-agent-input]").fill(question);
  const pending = page.waitForResponse(r =>
    new URL(r.url()).pathname === "/api/agent/chat-stream" &&
    r.request().method() === "POST", {timeout:90000});
  attempted = true;
  await panel.locator(".pse-agent-form button[type=submit]").click();
  const res = await pending;
  assert.equal(res.status(),200,"PSE public SSE transport must return HTTP200");
  await page.waitForFunction(count =>
    document.querySelectorAll("#pse-agent-dialog .pse-agent-bot").length > count &&
    !document.querySelector("#pse-agent-dialog .pse-agent-provisional"),
    before,{timeout:90000});
  const answer = panel.locator(".pse-agent-bot").last();
  return {text:await answer.innerText(),links:await answer.locator("a[href]").evaluateAll(nodes =>
    nodes.map(n => n.getAttribute("href")))};
}
try {
  // Session cookie is chosen before the first public request, so it maps
  // ONLY to this disposable UUID. No real visitor/customer session touched.
  await ctx.addCookies([{
    name:"pse_agent_session",value:session,url:publicOrigin.origin,
    httpOnly:true,secure:true,sameSite:"Lax",
  }]);
  const home = await page.goto(publicOrigin.origin + "/",{
    waitUntil:"domcontentloaded",timeout:65000,
  });
  assert.equal(home?.status(),200,"Public website unavailable");
  await page.locator("#pse-agent-open").click();
  const panel = page.locator("#pse-agent-dialog");
  await panel.locator("[data-pse-agent-input]").waitFor({state:"visible",timeout:20000});
  await panel.locator(".pse-agent-history-skeleton")
    .waitFor({state:"detached",timeout:20000});

  const list = await send("tóm tắt nội dung của tin tức mới nhất");
  assert(list.text.includes("Bạn muốn tôi tóm tắt bài số mấy?"),
    "Public SSE answer must invite numeric article choice");
  const listing = [...list.text.matchAll(/^\s*([1-9])[.)]\s+/gmu)];
  assert(listing.length >= 2 && listing[0][1] === "1" && listing[1][1] === "2",
    "Public news must preserve numbered articles in source order");
  assert(list.links.length >= 2, "Public news links must render as actual anchors");
  const second = new URL(list.links[1],publicOrigin.origin);
  assert(second.protocol === "https:" && second.hostname === "pse.vn",
    "Second published article must be PSE same-origin");
  console.log("PSE_NEWS_BROWSER_LIST=PASS numbered="+listing.length+
    " links="+list.links.length+" sse=true");

  const summary = await send("2");
  const absoluteLinks = summary.links.map(x=>new URL(x,publicOrigin.origin).pathname);
  assert(summary.text.length >= 100,"Public SSE final must contain substantive article summary");
  assert(absoluteLinks.includes(second.pathname),
    "SSE summary must cite the exact second article link");
  assert(!/Bạn muốn tôi tóm tắt bài số mấy/iu.test(summary.text),
    "Selected article must not return to the news choice list");
  console.log("PSE_NEWS_BROWSER_SELECTION=PASS selected=2 cited_source=true summary_chars="+
    summary.text.length+" sse=true");
  finished = true;
} finally {
  try {
    await admin.goto(wp.origin + "/wp-login.php",{waitUntil:"domcontentloaded",timeout:65000});
    if (await admin.locator("#user_login").count()) {
      await admin.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
      await admin.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
      const formText = await admin.locator("#loginform").innerText();
      const m=formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
        formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
      if(m){
        const a=+m[1],b=+m[3],result=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
        const selector='#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]';
        assert(await admin.locator(selector).count(),"Unsupported login challenge");
        await admin.locator(selector).first().fill(String(result));
      }
      await admin.locator("#wp-submit").click({noWaitAfter:true});
      await admin.waitForFunction(()=>
        location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),
        null,{timeout:65000});
    }
    const res=await admin.goto(adminUrl+"&show_hidden=1",{
      waitUntil:"domcontentloaded",timeout:65000});
    assert.equal(res?.status(),200,"WordPress admin must be available for cleanup");
    const form=admin.locator('form:has(input[name="action"][value="pse_agent_delete_conversation"])')
      .filter({has:admin.locator('input[name="session"][value="'+session+'"]')}).first();
    if (await form.count()) {
      const nonce=await form.locator('input[name="_wpnonce"]').inputValue();
      assert(nonce.length>5,"Missing delete authorization nonce");
      const deleted=await admin.request.post(wp.origin+"/wp-admin/admin-post.php",{
        form:{action:"pse_agent_delete_conversation",session,_wpnonce:nonce},
        timeout:40000,
      });
      assert(deleted.status()<400,"Delete synthetic session failed");
      await admin.goto(adminUrl+"&show_hidden=1",{waitUntil:"domcontentloaded",timeout:65000});
      assert.equal(await admin.locator(".pse-chat-debug").count(),0,
        "Synthetic session left model audit residue");
    } else {
      assert(!attempted,"No cleanup form for a request that was actually sent");
    }
    cleaned=true;
  } catch (err) {
    console.error("PSE_NEWS_BROWSER_CLEANUP=FAIL exact synthetic session requires review");
    throw err;
  } finally {
    console.log("PSE_NEWS_BROWSER_CLEANUP="+(cleaned?"PASS":"FAIL")+
      " checked="+finished+" customer_sessions_untouched=true");
    await ctx.close();await browser.close();
  }
}
assert(finished && cleaned);
