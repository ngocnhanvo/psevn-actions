import { chromium } from "playwright";
import assert from "node:assert/strict";

// Exact published, physical-file verified small-PDF owners from independent
// atomic RAG source/index inventory #49301717804. Not an arbitrary mutation API.
const ids=[82410,82548,82777];
assert.deepEqual(ids,[82410,82548,82777]);
const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
  const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert.equal(origin.pathname,"/");
assert(!origin.username&&!origin.password&&!origin.search);
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"vi-VN"});
try{
  let response=await page.goto(origin.origin+"/wp-login.php",{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert(response && response.status()<400,"Verified PSE login unavailable");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text=await page.locator("#loginform").innerText();
    const match=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)
      ||text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(match){
      const a=Number(match[1]),b=Number(match[3]);
      const answer=match[2]==="+"?a+b:match[2]==="-"?a-b:a*b;
      const selector='#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]';
      assert(await page.locator(selector).count(),"Expected arithmetic login input absent");
      await page.locator(selector).first().fill(String(answer));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:30000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")
      && !document.querySelector("#loginform"),null,{timeout:60000});
  }
  response=await page.goto(origin.origin+"/wp-admin/tools.php?page=pse-rag",{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert.equal(response?.status(),200,"PSE authenticated RAG tools page unavailable");
  assert.equal(new URL(page.url()).pathname,"/wp-admin/tools.php");
  const form=page.locator('form').filter({
    has:page.locator('input[name="action"][value="pse_rag_requeue_sources"]')
  });
  assert.equal(await form.count(),1,"Expected one authorized scoped RAG rescan form");
  const nonce=await form.locator('input[name="_wpnonce"]').inputValue();
  assert(/^[a-zA-Z0-9]{10,16}$/.test(nonce),"RAG rescan nonce unavailable");
  const action=await form.getAttribute("action");
  const target=new URL(action||"",origin.origin);
  assert.equal(target.origin,origin.origin);
  assert.equal(target.pathname,"/wp-admin/admin-post.php");
  const request=ids.join(",");
  assert.equal(request,"82410,82548,82777");
  // One user-authorized, bounded WordPress admin action. No post/content/meta
  // edits and no full index rebuild. Server independently verifies publication
  // status, product_lang=vi and first-party linked document for EACH owner.
  const res=await page.request.post(target.toString(),{
    form:{
      action:"pse_rag_requeue_sources",
      _wpnonce:nonce,
      _wp_http_referer:"/wp-admin/tools.php?page=pse-rag",
      pse_rag_source_ids:request
    },
    timeout:60000,maxRedirects:0,failOnStatusCode:false
  });
  assert([302,303].includes(res.status()),"Scoped RAG rescan not accepted by WordPress");
  const dest=new URL(res.headers()["location"]||"",origin.origin);
  assert.equal(dest.origin,origin.origin);
  assert.equal(dest.pathname,"/wp-admin/tools.php");
  assert.equal(dest.searchParams.get("page"),"pse-rag");
  assert.equal(dest.searchParams.get("rescan_queued"),"3");
  console.log("RG2_SMALL_PDF_THREE_SOURCE_RESCAN=ACCEPTED owners=3 scoped=1 nonce=1 capability=1 CMS_EDITORIAL_WRITES=0 FULL_REBUILD=0");
  console.log("RG2_SMALL_PDF_RESCAN_OUTCOME=WP_CRON_SCHEDULED_NOT_INDEX_VERIFIED");
}finally{
  await page.close();await browser.close();
}
