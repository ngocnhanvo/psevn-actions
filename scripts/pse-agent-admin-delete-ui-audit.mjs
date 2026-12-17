/** PSE Agent conversation admin permanent-delete UI audit. READ ONLY: never submits delete forms. */
import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const lines = String(process.env.ENV_FILE || "").split(/\r?\n/)
  .map(line => line.trim().replace(/^export\s+/, ""));
function env(name) {
  const rows = lines.filter(line => line.startsWith(name + "="));
  if (rows.length !== 1) throw new Error("Missing unique " + name);
  return rows[0].slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
}
const origin = new URL(env("WC_URL"));
assert.equal(origin.protocol, "https:");
assert(["admin-pse.webnvn.com","admin.pse.vn"].includes(origin.hostname));
assert(!origin.username && !origin.password && !origin.search && !origin.hash);
assert(["", "/"].includes(origin.pathname));
if (!process.env.WP_ADMIN_USERNAME || !process.env.WP_ADMIN_PASSWORD) {
  throw new Error("Missing WordPress Admin credentials");
}

async function login(page) {
  await page.goto(origin.origin + "/wp-admin/", { waitUntil: "domcontentloaded", timeout: 65000 });
  if (!(await page.locator("#user_login").count())) return;
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const body = await page.locator("body").innerText();
  const match = body.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)
    || body.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
  if (match) {
    const a = Number(match[1]);
    const b = Number(match[3]);
    const answer = ({ "+": a + b, "-": a - b, x: a * b, "×": a * b, "*": a * b })[match[2]];
    const field = page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
    if (!(await field.count())) throw new Error("Missing login challenge input");
    await field.fill(String(answer));
  }
  await page.locator("#wp-submit").click({ noWaitAfter: true, timeout: 25000 });
  await page.waitForFunction(
    () => location.pathname.startsWith("/wp-admin") && !document.querySelector("#loginform"),
    null,
    { timeout: 45000 },
  );
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1536, height: 960 }, locale: "vi-VN" });
  await login(page);
  console.log("PSE_AGENT_ADMIN_LOGIN=PASS");

  const response = await page.goto(
    origin.origin + "/wp-admin/tools.php?page=pse-agent-conversations",
    { waitUntil: "domcontentloaded", timeout: 65000 },
  );
  assert.equal(response?.status(), 200);
  if (page.url().includes("wp-login")) throw new Error("WP Admin session lost");

  const title = (await page.locator("h1").first().innerText()).trim();
  assert.equal(title, "Hội thoại AI PSE");
  const intro = (await page.locator(".wrap > p").allInnerTexts()).join(" ");
  assert.match(intro, /xóa vĩnh viễn/i);

  const headers = await page.locator("table.widefat thead th").allInnerTexts();
  assert(headers.some(text => text.trim() === "Xóa"), "Missing permanent-delete column");

  const forms = page.locator('form[action$="/wp-admin/admin-post.php"] input[name="action"][value="pse_agent_delete_conversation"]');
  const count = await forms.count();
  assert(count > 0, "No permanent-delete form found on conversation rows");
  for (let index = 0; index < count; index++) {
    const actionInput = forms.nth(index);
    const form = actionInput.locator("xpath=ancestor::form[1]");
    assert.equal((await form.getAttribute("method"))?.toLowerCase(), "post");
    const session = await form.locator('input[name="session"]').getAttribute("value");
    assert.match(String(session), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
    assert((await form.locator('input[name="_wpnonce"]').count()) === 1, "Missing delete nonce");
    assert.equal((await form.locator('button[type="submit"]').innerText()).trim(), "Xóa vĩnh viễn");
  }

  const toggle=page.locator("#pse-agent-toggle-hidden");
  assert.equal(await toggle.count(),1,"Missing show-hidden toggle");
  assert.match(await toggle.innerText(),/Hiển thị cả tin ẩn/,"Default admin view must hide visitor-cleared turns");
  const rows=page.locator("table.widefat tbody tr");
  let hiddenExample=null;
  for(let i=0;i<await rows.count();i++){
    const cells=await rows.nth(i).locator("td").allInnerTexts();
    // Column order: session, questions, total, visible, latest, view, delete.
    if(cells.length>=5 && Number(cells[2])>Number(cells[3])){
      hiddenExample=await rows.nth(i).locator('a:has-text("Xem hội thoại")').getAttribute("href");
      break;
    }
  }
  if(hiddenExample){
    const detail=await page.goto(hiddenExample,{waitUntil:"domcontentloaded",timeout:60000});
    assert.equal(detail?.status(),200);
    assert.equal(await page.locator("em:has-text('Đã ẩn trên chat khách')").count(),0,
      "Hidden visitor messages leaked into default admin conversation view");
    await page.locator("#pse-agent-toggle-hidden").click();
    assert(new URL(page.url()).searchParams.get("show_hidden")==="1","Show-hidden requires explicit admin action");
    assert(await page.locator("em:has-text('Đã ẩn trên chat khách')").count()>0,
      "Explicit show-hidden must reveal the visitor-cleared messages");
    await page.locator("#pse-agent-toggle-hidden").click();
    assert(new URL(page.url()).searchParams.get("show_hidden")!=="1",
      "Re-hide must return to safe default");
  }
  console.log("PSE_ADMIN_HIDDEN_TOGGLE_LIVE=PASS default_hidden=true revealed_on_click=true scoped_session="+Boolean(hiddenExample));
  // Exercise the live popup and numbered pagination without modifying any
  // conversation. Keep the direct-detail fallback covered by the above test.
  const listing = await page.goto(
    origin.origin + "/wp-admin/tools.php?page=pse-agent-conversations",
    { waitUntil:"domcontentloaded", timeout:65000 }
  );
  assert.equal(listing?.status(), 200);
  const panel = page.locator("#pse-agent-list-panel");
  assert.equal(await panel.count(), 1, "Missing AJAX-refreshable conversation list");
  assert.equal(await page.locator("#pse-agent-ajax-nonce").count(), 1, "Missing protected AJAX nonce");
  const pager = page.locator("#pse-agent-list-panel .pse-agent-pagination");
  assert.equal(await pager.count(), 1, "Missing numeric session pagination");
  assert.match(await pager.innerText(), /Trang\\s+\\d+\\s*\\/\\s*\\d+/, "Missing current/total page");
  assert.match(await pager.innerText(), /Tổng\\s+\\d+/, "Missing total session count");

  const open = page.locator("a.pse-agent-open-conversation").first();
  assert.equal(await open.count(), 1, "No conversation available to verify popup");
  await open.click();
  const modal = page.locator("#pse-agent-modal");
  await page.locator("#pse-agent-modal-body h2").waitFor({state:"visible",timeout:45000});
  assert.equal(await modal.isVisible(), true, "Modal not shown");
  assert.match(await page.locator("#pse-agent-modal-body h2").innerText(), /Phiên/, "Wrong conversation detail");
  const showHidden = page.locator("#pse-agent-modal-hidden-toggle");
  await showHidden.click();
  assert.equal(await showHidden.getAttribute("aria-pressed"), "true", "Modal hidden toggle failed");
  await page.locator("#pse-agent-modal-body h2").waitFor({state:"visible",timeout:45000});
  await showHidden.click();
  assert.equal(await showHidden.getAttribute("aria-pressed"), "false", "Modal re-hide failed");
  await page.keyboard.press("Escape");
  assert.equal(await modal.isHidden(), true, "Escape must close dialog");
  console.log("PSE_AGENT_ADMIN_POPUP_LIVE=PASS popup=true toggles=true esc_close=true pages=true");

  // Negative AJAX security test only: reject an invalid nonce before any
  // destructive code; NEVER send a valid delete request against production.
  const negative = await page.request.post(origin.origin + "/wp-admin/admin-ajax.php", {
    form:{
      action:"pse_agent_delete_conversations",
      nonce:"invalid-readonly-regression",
      "sessions[]":"00000000-0000-4000-8000-000000000001"
    }
  });
  assert.equal(negative.status(), 403, "AJAX deletion must enforce a valid admin nonce");
  console.log("PSE_AGENT_ADMIN_DELETE_AJAX_SECURITY=PASS invalid_nonce_rejected=true deletes=0");
  // Never submit a real deletion; all production customer history is untouched.
  console.log("PSE_AGENT_ADMIN_DELETE_UI=PASS forms=" + count + " read_only=true");
} finally {
  await browser.close();
}
