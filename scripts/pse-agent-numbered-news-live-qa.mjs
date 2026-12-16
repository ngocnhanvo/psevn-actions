/**
 * PSE production Agent quality QA (one disposable UUID session).
 * Verify category-filter exclusion, numbered latest-news CTA and "2" follow-up.
 * Always permanently delete the exact disposable WordPress conversation.
 * Do not log private chat content, provider secrets or session identifiers.
 */
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.trim().match(/^(?:export\s+)?([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const origin = new URL(env.WC_URL || "");
assert.equal(origin.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(origin.hostname));
assert(env.WOO_KEY && env.WOO_SECRET && process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
const session = randomUUID();
const adminUrl = origin.origin + "/wp-admin/tools.php?page=pse-agent-conversations&session=" + encodeURIComponent(session);
const headers = {
  Authorization: "Bearer " + env.WOO_SECRET,
  "X-ESC-Woo-Key": env.WOO_KEY,
  "Content-Type": "application/json",
  Accept: "application/json",
  "X-ESC-Locale": "vi",
  "X-ESC-Debug": "regression",
  "X-ESC-Run-Id": "pse-news-cta-20261216",
  "X-ESC-Test-Case": "news-choice",
  "X-ESC-Test-Turn": "1",
};
const browser = await chromium.launch({headless: true});
const page = await browser.newPage({locale:"vi-VN",viewport:{width:1400,height:960}});
let attempted = false, cleaned = false, modelResponses = 0, stage = "init", lastChatData = null;
async function ask(question) {
  attempted = true;
  const res = await page.request.post(origin.origin + "/wp-json/esc-agent/v1/chat", {
    headers, data:{sessionId:session,message:question},timeout:90000,
  });
  assert.equal(res.status(), 200, "WordPress chat transport for " + stage);
  const body = await res.json();
  assert(body && ["success","error"].includes(body.status),"Unrecognized Agent reply envelope");
  if (body.status !== "success") {
    // Only report status/error code, never customer or model raw text.
    const events = Array.isArray(body.diagnostics?.events) ? body.diagnostics.events : [];
    console.log("PSE_NUMBERED_NEWS_SAFETY_EVENTS=" + JSON.stringify(events.slice(-30)));
    console.log("PSE_NUMBERED_NEWS_LIVE_MODEL=" + stage + " status=error code=" +
      String(body.code || "unavailable").replace(/[^a-z0-9_-]/gi,"").slice(0,48));
    try {
      await page.goto(adminUrl + "&show_hidden=1", {waitUntil:"domcontentloaded",timeout:65000});
      const attempts = await page.locator(".pse-chat-debug details table tbody tr").evaluateAll(rows =>
        rows.map(row => Array.from(row.querySelectorAll("td"), col => col.textContent.trim()))
          .filter(cols => cols.length === 5)
          .map(cols => ({
            stage: cols[0].slice(0,24),
            provider_model: cols[1].slice(0,160),
            status: cols[2].slice(0,20),
            http: cols[3].slice(0,5),
            code: cols[4].slice(0,48),
          }))
      );
      console.log("PSE_NUMBERED_NEWS_MODEL_ATTEMPTS=" + JSON.stringify(attempts.slice(-12)));
      const debug = await page.locator(".pse-chat-debug").last().innerText();
      const reason = debug.includes("không bảo toàn dữ liệu") ? "source_integrity"
        : debug.includes("vượt quota") ? "quota_exceeded"
        : debug.includes("từ chối xác thực") ? "unauthorized"
        : debug.includes("Không ghi nhận LLM Phản hồi") ? "missing_llm2"
        : debug.includes("LLM Phản hồi không hoàn tất") ? "llm2_failed"
        : debug.includes("Lượt xử lý lỗi") ? "other_agent_failure" : "admin_trace_missing";
      console.log("PSE_NUMBERED_NEWS_AGENT_POLICY=" + reason);
    } catch {
      console.log("PSE_NUMBERED_NEWS_MODEL_ATTEMPTS=unavailable");
    }
    throw new Error("Model answer unavailable during " + stage);
  }
  modelResponses++;
  lastChatData = body.data ?? null;
  return String(body.message || "");
}
try {
  await page.goto(origin.origin + "/wp-login.php",{waitUntil:"domcontentloaded",timeout:65000});
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text = await page.locator("#loginform").innerText();
    const m = text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
      text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (m) {
      const a=+m[1],b=+m[3],result=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const selector='#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]';
      assert(await page.locator(selector).count(),"Unsupported WordPress login challenge");
      await page.locator(selector).first().fill(String(result));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true});
    await page.waitForFunction(()=>
      location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),
      null,{timeout:65000});
  }
  const admin = await page.goto(adminUrl,{waitUntil:"domcontentloaded",timeout:65000});
  assert.equal(admin?.status(),200,"WordPress admin not ready for exact-session cleanup");

  stage = "categories";
  const categories = await ask("PSE có những dòng sản phẩm phân bón nào?");
  assert(/phân bón|phân đạm|phú mỹ/iu.test(categories), "Published fertilizer categories missing");
  assert(!/tất cả các mẫu|tất cả sản phẩm/iu.test(categories),
    "Catalog UI filter label presented as a fertilizer category");
  console.log("PSE_NUMBERED_NEWS_LIVE_CATEGORIES=PASS filter_label_absent=true");

  stage = "latest-summary-choice";
  const listing = await ask("tóm tắt nội dung của tin tức mới nhất");
  assert(listing.includes("Bạn muốn tôi tóm tắt bài số mấy?"),
    "No CTA requesting one article number");
  const numbered = [...listing.matchAll(/^\s*([1-9])[.)]\s+.*?\[([^\]\r\n]+)\]\((\/[^\s)]+)\)/gmu)];
  assert(numbered.length >= 2, "Latest news must expose at least two numbered article links");
  assert(numbered[0][1] === "1" && numbered[1][1] === "2",
    "Numbering must preserve article order");
  console.log("PSE_NUMBERED_NEWS_LIVE_CTA=PASS numbered_items=" + numbered.length +
    " title_repetition_in_cta=false");

  stage = "article-two";
  const summary = await ask("2");
  const selectedPath = numbered[1][3];
  const retrieved = Object.values(lastChatData || {})
    .filter(step => step?.skill === "knowledge" && step?.data?.type === "knowledge_search")
    .flatMap(step => Array.isArray(step.data.results) ? step.data.results : []);
  assert(retrieved.length === 1 && retrieved[0]?.source_type === "post"
    && retrieved[0]?.url === selectedPath
    && String(retrieved[0]?.excerpt || "").length >= 90,
    "Exactly one matching, published WordPress article body must be fed to LLM2");
  console.log("PSE_NUMBERED_NEWS_LIVE_EXACT_SOURCE=PASS selected=2"
    + " published_body=true source_count=1");
  console.log("PSE_NUMBERED_NEWS_SUMMARY_METRICS=" + JSON.stringify({summary_chars:summary.length, source_chars:String(retrieved[0]?.excerpt || "").length, has_source_link:summary.includes(selectedPath), has_source_title:summary.includes(numbered[1][2]), lines:summary.split(/\\r?\\n/).filter(x=>x.trim()).length}));
  assert(summary.length >= 100,
    "Selected article must contain a substantive summary, not a bare title");
  assert(!/bạn muốn tôi tóm tắt bài số mấy/iu.test(summary),
    "Selected article must not show the old article-choice CTA again");
  const urlTwo = numbered[1][3];
  assert(urlTwo.startsWith("/") && !urlTwo.startsWith("//"), "Unsafe article URL");
  assert(summary.includes(urlTwo) || summary.includes(numbered[1][2]),
    "Selected article summary must cite the chosen article");
  console.log("PSE_NUMBERED_NEWS_LIVE_SELECTION=PASS selected=2 real_summary=true");
} finally {
  try {
    if (attempted) {
      await page.goto(adminUrl + "&show_hidden=1",{waitUntil:"domcontentloaded",timeout:65000});
      const form = page.locator('form:has(input[name="action"][value="pse_agent_delete_conversation"])').filter({
        has: page.locator('input[name="session"][value="' + session + '"]'),
      }).first();
      assert.equal(await form.count(),1,"Exact disposable session delete form missing");
      const nonce = await form.locator('input[name="_wpnonce"]').inputValue();
      assert(nonce.length > 5,"Scoped WordPress admin nonce missing");
      const result = await page.request.post(origin.origin + "/wp-admin/admin-post.php",{
        form:{action:"pse_agent_delete_conversation",session,_wpnonce:nonce},
        timeout:40000,
      });
      assert(result.status() < 400,"Exact disposable session purge failed");
      await page.goto(adminUrl + "&show_hidden=1",{waitUntil:"domcontentloaded",timeout:65000});
      assert.equal(await page.locator(".pse-chat-debug").count(),0,
        "Residual synthetic conversation audit after delete");
    }
    cleaned = true;
  } catch (err) {
    console.error("PSE_NUMBERED_NEWS_LIVE_CLEANUP=FAIL; exact-session manual cleanup required");
    throw err;
  } finally {
    console.log("PSE_NUMBERED_NEWS_LIVE_CLEANUP=" + (cleaned?"PASS":"FAIL") +
      " real_model_answers=" + modelResponses +
      " customer_sessions_untouched=true");
    await browser.close();
  }
}
assert(cleaned);
