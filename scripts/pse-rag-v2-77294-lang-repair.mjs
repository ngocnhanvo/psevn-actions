import { chromium } from "playwright";
import assert from "node:assert/strict";
import { evaluateP03Proof } from "./pse-rag-v2-source-gate.mjs";

// Explicit, one-post, owner-approved corrective save. No bulk defaults and
// no content, URL, category, publication-date or attachment editing.
const POST_ID = 77294;
const EXPECTED_PDF = "/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf";
const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const m = line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const wp = new URL(env.WC_URL || "");
assert.equal(wp.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(wp.hostname));
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
assert.equal(process.env.RG2_SCOPE_POST_ID, String(POST_ID));
const checkedAt = Date.parse(process.env.RG2_SOURCE_CHECKED_AT || "");
assert(Number.isFinite(checkedAt), "Need exact private indexer timestamp");

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: "vi-VN" });
try {
  let response = await page.goto(wp.origin + "/wp-login.php", {
    waitUntil: "domcontentloaded", timeout: 60000
  });
  assert(response && response.status() < 400, "Authorized WP login origin inaccessible");
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text = await page.locator("#loginform").innerText();
    const m = text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)
      || text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (m) {
      const a = Number(m[1]), b = Number(m[3]);
      const value = m[2] === "+" ? a+b : m[2] === "-" ? a-b : a*b;
      const field = page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]');
      assert(await field.count(), "No known captcha input");
      await field.first().fill(String(value));
    }
    await page.locator("#wp-submit").click({ noWaitAfter: true, timeout: 30000 });
    await page.waitForFunction(() => location.pathname.startsWith("/wp-admin/")
      && !document.querySelector("#loginform"), null, { timeout: 60000 });
  }
  response = await page.goto(wp.origin + "/wp-admin/post.php?post=" + POST_ID + "&action=edit", {
    waitUntil: "domcontentloaded", timeout: 60000
  });
  assert.equal(response?.status(), 200, "Cannot read authorized exact editor");

  const inspect = async () => page.evaluate(() => {
    const id = Number(new URL(location.href).searchParams.get("post") || "0");
    const editorPostId = Number(document.querySelector("#post_ID")?.value
      || document.querySelector('input[name="post_ID"]')?.value || "0");
    const status = document.querySelector("#post_status")?.value
      || document.querySelector("#hidden_post_status")?.value
      || document.querySelector("#original_post_status")?.value || "";
    const select = document.querySelector('.acf-field[data-name="product_lang"] select');
    const field = select || document.querySelector('.acf-field[data-name="product_lang"] input');
    const content = document.querySelector("textarea#content")?.value || "";
    const title = document.querySelector("input#title")?.value || "";
    const matches = [...content.matchAll(/(?:https?:\/\/[^\s"'<>]+|\/wp-content\/uploads\/[^\s"'<>]+)\.pdf(?:\?[^\s"'<>]*)?/gi)];
    const pdfPaths = [];
    for (const item of matches) {
      try {
        const url = new URL(item[0].replaceAll("&amp;", "&"), location.origin);
        if (["admin.pse.vn", "admin-pse.webnvn.com", "pse.vn"].includes(url.hostname)
          && url.pathname.startsWith("/wp-content/uploads/")
          && /\.pdf$/i.test(url.pathname) && !pdfPaths.includes(url.pathname)) pdfPaths.push(url.pathname);
      } catch {}
    }
    return {
      id, editorPostId, status, languages: field ? [String(field.value).trim()] : [],
      editorSourceAvailable: content.trim().length > 0, pdfPaths,
      fieldName: field?.name || "", fieldType: field?.tagName || "",
      content, title
    };
  });

  const before = await inspect();
  const gate = evaluateP03Proof(before);
  assert(gate.provenancePass && before.pdfPaths.includes(EXPECTED_PDF),
    "Wrong post/status/locale/PDF; refuse WordPress write");
  assert(before.fieldName.startsWith("acf["), "Must use native ACF source field");
  assert.equal(before.fieldType, "SELECT", "Unexpected ACF input; cannot safely save");
  assert(await page.locator("form#post").count(), "Classic WordPress post form absent");
  assert(await page.locator("#publish").count(), "Native Update control absent");

  // The latest public WordPress post modification must predate the private
  // 'missing_language' indexer readback, not a new competing CMS edit.
  const modified = await page.evaluate(async () => {
    const r = await fetch("/wp-json/wp/v2/posts/77294?_fields=id,modified,status", {
      credentials: "same-origin", headers: { Accept: "application/json" }
    });
    if (!r.ok) return null;
    const post = await r.json();
    return post.id === 77294 && post.status === "publish" ? post.modified : null;
  });
  assert(modified && Date.parse(modified + (String(modified).endsWith("Z") ? "" : "Z")) <= checkedAt,
    "WordPress was modified after missing_language evidence; refuse stale write");

  // Native WordPress/ACF Update persists the already independently certified
  // VI selection. The source-status audit proved that metadata was missing
  // from the actual RAG get_post_meta() read, despite the editor default.
  console.log("RG2_77294_WRITE_SCOPE=post:77294 acf:product_lang; content_change_requested=false");
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 60000 }),
    page.locator("#publish").click({ timeout: 45000 })
  ]);
  if (!page.url().includes("post=77294")) {
    response = await page.goto(wp.origin + "/wp-admin/post.php?post=" + POST_ID + "&action=edit", {
      waitUntil: "domcontentloaded", timeout: 60000
    });
    assert.equal(response?.status(), 200);
  }
  const after = await inspect();
  assert(evaluateP03Proof(after).provenancePass, "Post no longer published/VI/linked");
  assert.equal(after.content, before.content, "Post body mutated unexpectedly");
  assert.equal(after.title, before.title, "Post title mutated unexpectedly");
  assert.deepEqual(after.pdfPaths, before.pdfPaths, "Public PDF links mutated unexpectedly");
  console.log("RG2_77294_NATIVE_SAVE=PASS published=1 vi_form=1 body_unchanged=1 title_unchanged=1 pdf_links_unchanged=1");
  console.log("RG2_77294_NEXT=WP_Cron_source_sync_then_private_OCR_queue_readback");
} finally {
  await page.close();
  await browser.close();
}
