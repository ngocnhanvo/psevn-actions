import { chromium } from "playwright";
import assert from "node:assert/strict";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const m = line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const wp = new URL(env.WC_URL || "");
assert.equal(wp.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(wp.hostname));
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
const browser = await chromium.launch({ headless: true });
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
  assert(await page.locator("#wpadminbar").count()===1);
  // P0.3 provenance must target the exact migrated WordPress post ID.
  // A title-search hit or the existence of a PDF on disk is not sufficient.
  const targetId = 77294;
  r=await page.goto(wp.origin+"/wp-admin/post.php?post="+targetId+"&action=edit",{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert.equal(r?.status(),200,"Exact WordPress post must be readable in authenticated admin");
  const targetProof=await page.evaluate(()=>{
    const postId=Number(new URL(location.href).searchParams.get("post")||"0");
    const status=document.querySelector('input#post_status')?.value
      ||document.querySelector('input[name="post_status"]')?.value||"";
    const fields=[...document.querySelectorAll(
      'input[name*="product_lang"],select[name*="product_lang"],input[id*="product_lang"],select[id*="product_lang"]'
    )];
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
    return {id:postId,status:status||"UNKNOWN",languages:langs,
      languageFieldCount:fields.length,pdfPaths:pdfs.slice(0,8),pdfCount:pdfs.length,
      editorSourceAvailable:editor.trim().length>0,
      targetPdfInSource:pageText.includes("pse-legacy-a76dc497f143887c")};
  });
  console.log("RG2_P03_AUTH_POST77294="+JSON.stringify(targetProof));
  // A draft/private/future record must never unlock production source ingestion.
  const statusVerified=targetProof.id===targetId && targetProof.status==="publish";
  const langVerified=targetProof.languages.length===1 && targetProof.languages[0]==="vi";
  const pdfVerified=targetProof.editorSourceAvailable && targetProof.pdfPaths.length>0
    && targetProof.targetPdfInSource;
  console.log("RG2_P03_GATE="+JSON.stringify({
    authenticatedPostReadback:targetProof.id===targetId,
    statusVerified,languageVerified:langVerified,pdfLinkVerified:pdfVerified,
    releaseApproved:false
  }));
  assert(statusVerified && langVerified && pdfVerified,
    "P0.3 provenance requires published VI post 77294 and linked original Q3 PDF in editor source");
  const queries=["Báo cáo tài chính Quý 3/2025","20251016"];
  const matches=[];
  for (const q of queries) {
    r=await page.goto(wp.origin+"/wp-admin/edit.php?post_type=post&s="+encodeURIComponent(q),{
      waitUntil:"domcontentloaded",timeout:60000
    });
    assert.equal(r?.status(),200);
    const rows=await page.locator("a.row-title").evaluateAll(nodes=>nodes.map(n=>({title:n.textContent?.trim()||"",href:n.getAttribute("href")||""})));
    console.log("RG2_ADMIN_SEARCH_RESULT_COUNT="+JSON.stringify({query:q,count:rows.length}));
    for (const row of rows) {
      if (/2025/.test(row.title) && /(quý\s*3|quy\s*3|q3|bctc)/i.test(row.title)) {
        const id=new URL(row.href,wp.origin).searchParams.get("post");
        if (id && /^\d+$/.test(id))matches.push({id:Number(id),title:row.title});
      }
    }
    if (matches.length)break;
  }
  const unique=[...new Map(matches.map(x=>[x.id,x])).values()];
  console.log("RG2_ADMIN_MATCHING_POST_IDS="+unique.map(x=>x.id).join(","));
  for (const m of unique.slice(0,4)) {
    r=await page.goto(wp.origin+"/wp-admin/post.php?post="+m.id+"&action=edit",{waitUntil:"domcontentloaded",timeout:60000});
    assert.equal(r?.status(),200);
    const proof=await page.evaluate(()=>{
      const data=document.documentElement.outerHTML;
      const editor=document.querySelector("textarea#content")?.value||"";
      const wpJson=document.querySelector('script[type="application/json"]')?.textContent||"";
      const inputs=[...document.querySelectorAll('input[name*="product_lang"],select[name*="product_lang"],input[id*="product_lang"],select[id*="product_lang"]')];
      return {contentLen:editor.length,
        pdfInEditor:editor.includes("pse-legacy-a76dc497f143887c"),
        pdfLinkCount:(editor.match(/\.pdf/gi)||[]).length,
        pdfAppearsInPage:data.includes("pse-legacy-a76dc497f143887c"),
        languageFieldCount:inputs.length,
        languageValues:inputs.map(x=>String(x.value||"").slice(0,12)),
        pagePostStatus:document.querySelector('input#post_status')?.value||"UNKNOWN"
      };
    });
    console.log("RG2_ADMIN_POST_PROVENANCE="+JSON.stringify({id:m.id,...proof}));
  }
  console.log("RG2_ADMIN_SOURCE_READONLY=PASS CMS_WRITES=0 LLM_CALLS=0");
} finally { await page.close();await browser.close(); }
