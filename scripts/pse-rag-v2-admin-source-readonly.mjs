import { chromium } from "playwright";
import assert from "node:assert/strict";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { evaluateP03Proof } from "./pse-rag-v2-source-gate.mjs";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const m = line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const wp = new URL(env.WC_URL || "");
assert.equal(wp.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(wp.hostname));
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
// GitHub runners can resolve IPv4 while Chromium stalls on an IPv6-first
// resolver path. Pin only the already-allowlisted CMS hostname to its
// freshly resolved IPv4 address; preserve HTTPS hostname/SNI and all P0.3
// editor + publication + locale + PDF checks.
const resolved = await lookup(wp.hostname, { family: 4 });
assert.equal(isIP(resolved.address), 4, "Approved WP origin needs a valid IPv4 endpoint");
const browser = await chromium.launch({
  args: [`--host-resolver-rules=MAP ${wp.hostname} ${resolved.address}`],
  headless: true,
  ...(process.env.PSE_RAG_PW_BROWSER_CHANNEL === "chrome" ? { channel: "chrome" } : {}),
});
const page = await browser.newPage({ locale: "vi-VN" });
try {
  let r = await page.goto(wp.origin+"/wp-login.php", { waitUntil:"domcontentloaded", timeout:60000 });
  assert(r && r.status()<400);
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const t = await page.locator("#loginform").innerText();
    const m = t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
      t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (m) {
      const a=+m[1],b=+m[3],v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const sel='#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]';
      assert(await page.locator(sel).count());
      await page.locator(sel).first().fill(String(v));
    }
    await page.locator("#wp-submit").click({ noWaitAfter:true, timeout:30000 });
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
  }
  // The admin toolbar is user-preference/theme-dependent and can be absent
  // even in a legitimate authenticated editor. It is NOT authorization proof.
  // The exact editor page + independent hidden WordPress post_ID + status,
  // locale and linked source PDF form the fail-closed provenance gate instead.
  const navState = await page.evaluate(() => ({
    path: location.pathname,
    loginFormPresent: Boolean(document.querySelector("#loginform")),
    adminToolbarPresent: Boolean(document.querySelector("#wpadminbar"))
  }));
  console.log("RG2_P03_ADMIN_NAV=" + JSON.stringify(navState));
  assert(!navState.loginFormPresent, "WordPress login form still shown; editor not authenticated");
  // P0.3 provenance must target the exact migrated WordPress post ID.
  // A title-search hit or the existence of a PDF on disk is not sufficient.
  const targetId = 77294;
  r=await page.goto(wp.origin+"/wp-admin/post.php?post="+targetId+"&action=edit",{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert.equal(r?.status(),200,"Exact WordPress post must be readable in authenticated admin");
  const targetProof=await page.evaluate(()=>{
    const postId=Number(new URL(location.href).searchParams.get("post")||"0");
    // Verify rendered WordPress editor identity independently from the URL.
    const editorPostId=Number(document.querySelector('input#post_ID')?.value
      || document.querySelector('input[name="post_ID"]')?.value||"0");
    const status=document.querySelector('input#post_status')?.value
      ||document.querySelector('input[name="post_status"]')?.value
      ||document.querySelector('#hidden_post_status')?.value
      ||document.querySelector('#original_post_status')?.value
      ||document.querySelector('select[name="post_status"]')?.value
      ||window.wp?.data?.select?.('core/editor')?.getEditedPostAttribute?.('status')
      ||"";
    const statusFields=[...document.querySelectorAll(
      'input[name*="post_status"],select[name*="post_status"],#hidden_post_status,#original_post_status'
    )].map(x=>({id:x.id||"",name:x.name||"",value:String(x.value||"").slice(0,24)})).slice(0,8);
    // ACF normally gives the field a hashed input name and puts the
    // stable field name on the containing .acf-field[data-name] element.
    const fields=[...new Set([
      ...document.querySelectorAll(
        'input[name*="product_lang"],select[name*="product_lang"],input[id*="product_lang"],select[id*="product_lang"]'
      ),
      ...document.querySelectorAll(
        '.acf-field[data-name="product_lang"] input, .acf-field[data-name="product_lang"] select'
      )
    ])];
    const acfLocaleContainers=document.querySelectorAll('.acf-field[data-name="product_lang"]').length;
    const langs=[...new Set(fields.map(x=>String(x.value||"").trim().toLowerCase()).filter(x=>x==="vi"||x==="en"))];
    const editor=document.querySelector("textarea#content")?.value||"";
    // Only the actual post editor can establish link ownership. Generic admin
    // HTML may contain unrelated media links, menus and cached previews.
    const pageText=editor;
    const matches=[...pageText.matchAll(/(?:https?:\/\/[^\s"'<>]+|\/wp-content\/uploads\/[^\s"'<>]+)\.pdf(?:\?[^\s"'<>]*)?/gi)];
    const pdfs=[];
    for(const m of matches) {
      const raw=m[0].replaceAll("&amp;","&");
      try {
        const u=new URL(raw,location.origin);
        if (!["admin.pse.vn","admin-pse.webnvn.com","pse.vn"].includes(u.hostname)
            || !u.pathname.startsWith("/wp-content/uploads/") || !/\.pdf$/i.test(u.pathname))continue;
        if(!pdfs.includes(u.pathname))pdfs.push(u.pathname);
      } catch {}
    }
    return {id:postId,editorPostId,status:status||"UNKNOWN",statusFields,
      languages:langs,acfLocaleContainers,
      languageFieldCount:fields.length,pdfPaths:pdfs.slice(0,8),pdfCount:pdfs.length,
      editorSourceAvailable:editor.trim().length>0,
      targetPdfInSource:pageText.includes("pse-legacy-a76dc497f143887c")};
  });
  console.log("RG2_P03_AUTH_POST77294="+JSON.stringify(targetProof));
  const gate = evaluateP03Proof(targetProof);
  console.log("RG2_P03_GATE="+JSON.stringify(gate));
  assert(gate.provenancePass,
    "P0.3 source not verified: need published VI post 77294 with linked original PDF in editor");
  console.log("RG2_ADMIN_SOURCE_READONLY=PASS CMS_WRITES=0 LLM_CALLS=0");
} finally { await page.close();await browser.close(); }
