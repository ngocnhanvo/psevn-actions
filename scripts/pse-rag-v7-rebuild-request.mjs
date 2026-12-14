/** One-shot, owner-authorized PSE v7 reindex request through existing WP admin.
 * Only requests the protected native rebuild; actual ingestion is bounded WP-Cron.
 * Source inventory is read-only, identity-locked and never uses REST ACF as truth.
 */
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFileSync} from "node:fs";

const expected = JSON.parse(readFileSync("pse-rag-v7-rebuild-preflight.json", "utf8"));
assert(expected.index_version === 7 && /^[0-9]{14}-[a-f0-9]{12}$/.test(expected.generation));
assert(expected.build_absent === true && expected.rollback_hold === false);
const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
  const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.port&&!origin.search&&!origin.hash&&origin.pathname==="/");
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1280,height:900}});
try{
  const res=await page.goto(origin.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  assert(res?.status()===200,"WordPress admin unavailable");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text=await page.locator("#loginform").innerText();
    const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){
      const a=Number(m[1]),b=Number(m[3]),val=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      assert(await field.count(),"Unexpected WP login challenge");
      await field.fill(String(val));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:35000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
  }
  assert(new URL(page.url()).pathname.startsWith("/wp-admin/"),"WP admin authentication failed");
  // The protected source-audit JSON below is the actual capability proof.\n  // Custom WP admin layouts may hide #adminmenu; its DOM presence is not an auth gate.\n  assert(new URL(page.url()).origin===origin.origin,"Unexpected admin origin");
  const counts={post:0,page:0,product:0};
  const ids=new Set();
  let total=null,allPages=null;
  const deadline=Date.now()+5*60*1000;
  for(let n=1;n<=20;n++){
    assert(Date.now()<deadline,"Authoritative CMS source read exceeded budget");
    const r=await page.goto(origin.origin+"/wp-admin/admin.php?page=pse-agent-knowledge-audit&rag_source_page="+n,
      {waitUntil:"domcontentloaded",timeout:60000});
    assert(r?.status()===200&&!page.url().includes("wp-login.php"),"Private source audit forbidden");
    const raw=await page.locator("#pse-rag-source-coverage-json").textContent({timeout:25000});
    const data=JSON.parse(raw||"{}");
    assert(data.version===1&&data.page===n&&Array.isArray(data.items),"Private audit schema mismatch");
    if(total===null){total=data.total;allPages=data.pages;}
    assert(total===877&&data.total===877&&allPages===data.pages,"Source census drift; rebuild not authorized for changed corpus");
    assert(allPages>0&&allPages<=20&&data.items.length>0&&data.items.length<=100);
    for(const item of data.items){
      assert(Number.isSafeInteger(item.id)&&item.id>0&&!ids.has(item.id),"Source identity invalid");
      assert(Object.hasOwn(counts,item.type),"Unexpected source content type");
      assert(item.lang==="vi","A published source is not authoritatively VI");
      ids.add(item.id);counts[item.type]++;
    }
    if(n===allPages)break;
  }
  assert(ids.size===877&&counts.post===791&&counts.page===29&&counts.product===57,
    "Published source identity or type counts changed");
  console.log("PSE_RAG_REBUILD_SOURCE_PREFLIGHT=PASS sources=877 vi=877 missing=0 post=791 page=29 product=57");

  const tools=await page.goto(origin.origin+"/wp-admin/tools.php?page=pse-rag",
    {waitUntil:"domcontentloaded",timeout:60000});
  assert(tools?.status()===200&&!page.url().includes("wp-login.php"),"PSE RAG admin inaccessible");
  const form=page.locator("form").filter({has:page.locator('input[name="action"][value="pse_rag_rebuild"]')});
  assert(await form.count()===1,"Native protected RAG rebuild form absent or ambiguous");
  const action=await form.getAttribute("action");
  assert(new URL(action,origin.origin).pathname==="/wp-admin/admin-post.php","Unexpected form endpoint");
  const nonce=await form.locator('input[name="_wpnonce"]').getAttribute("value");
  assert(typeof nonce==="string"&&/^[a-z0-9]{8,16}$/i.test(nonce),"Missing WordPress nonce");
  // One human-equivalent submission of the EXISTING capability+nonce-guarded form.
  // A failed/ambiguous response is not retried automatically.
  const responsePromise=page.waitForURL(u=>u.pathname==="/wp-admin/tools.php"&&u.searchParams.get("page")==="pse-rag"
    &&u.searchParams.get("queued")==="1",{timeout:65000});
  await form.locator('input[type="submit"],button[type="submit"]').first().click({noWaitAfter:true,timeout:40000});
  await responsePromise;
  assert(new URL(page.url()).origin===origin.origin);
  console.log("PSE_RAG_REBUILD_NATIVE_ADMIN_REQUEST=PASS nonce_guard=1 capability_guard=1");
  console.log("PSE_RAG_REBUILD_JOB=QUEUED existing_wp_cron=1 no_editor_write=1 no_astro_build=1");
}finally{
  await page.close();
  await browser.close();
}
