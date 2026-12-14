/**
 * One-time scoped PSE large-PDF recheck: ONE existing published source owner.
 * Uses authenticated WP administrator form with nonce and capabilities.
 * Does not update post content, media, ACF, or rebuild the entire RAG index.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";

const request=JSON.parse(readFileSync(".pse-rag-one-owner-rescan-request","utf8"));
assert.equal(request.project,"pse.vn");
const approval=request.scope==="one_legacy_large_pdf_owner"
  ? {inventory:49319689491,owners:[82428,82529,82560,82562,82564]}
  : request.scope==="one_public_proxy_pdf_owner"
    ? {inventory:49320499791,owners:[82410,82548,82777]}
  : request.scope==="one_original_sha_ocr_ready_owner"
    ? {inventory:49344119152,owners:[77825,82508]} : null;
assert(approval,"Unapproved RAG source rescan scope");
assert.equal(request.verified_inventory_run,approval.inventory);
assert.equal(request.no_full_rebuild,true);
assert(approval.owners.includes(request.source_post_id),"Owner outside the approved RAG audit scope");
const IDS=[request.source_post_id];
const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
  const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.port&&!origin.search&&!origin.hash&&origin.pathname==="/");
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
assert.equal(IDS.length,1);

const browser=await chromium.launch({
  headless:true,
  ...(process.env.PSE_RAG_PW_BROWSER_CHANNEL==="chrome" ? {channel:"chrome"} : {}),
});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1200,height:800}});
try{
  const resp=await page.goto(origin.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  assert(resp&&resp.status()<400,"WordPress administrator login unavailable");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const form=await page.locator("#loginform").innerText();
    const m=form.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)
        ||form.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){
      const a=Number(m[1]),b=Number(m[3]);
      const answer=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      assert(await field.count(),"Unknown WordPress login challenge");
      await field.fill(String(answer));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:35000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")
      && !document.querySelector("#loginform"),null,{timeout:60000});
  }
  assert(new URL(page.url()).pathname.startsWith("/wp-admin/"),"No authenticated WP admin");
  const admin=await page.goto(origin.origin+"/wp-admin/tools.php?page=pse-rag",
    {waitUntil:"domcontentloaded",timeout:60000});
  assert(admin&&admin.status()===200,"RAG administrator page unavailable");
  assert(new URL(page.url()).pathname==="/wp-admin/tools.php","Wrong admin origin");
  const form=page.locator('form').filter({
    has:page.locator('input[name="action"][value="pse_rag_requeue_sources"]')
  });
  assert.equal(await form.count(),1,"Exact scoped RAG requeue form missing");
  assert.equal(await form.locator('input[name="pse_rag_source_ids"]').count(),1);
  const nonce=await form.locator('input[name="_wpnonce"]').inputValue();
  assert(/^[a-f0-9]{8,15}$/i.test(nonce),"Invalid WordPress requeue nonce");
  const before=await page.locator('h1').first().innerText();
  assert(before.includes("PSE RAG"),"Wrong WordPress management page");
  const queueText=await page.locator(".wrap").first().innerText();
  const queueBefore=queueText.match(/Tác vụ chờ:\s*(\d+)/);
  assert(queueBefore&&Number(queueBefore[1])===0,
    "RAG Cron is not idle; refuse overlapping owner rescan");
  // Exactly one bounded owner; browser-bound authenticated submit, no model or
  // WP REST mutation endpoint. The source PHP validates all three owners
  // before scheduling any work and redirects only if accepted.
  const requestAt=new Date().toISOString();
  const response=await page.request.post(origin.origin+"/wp-admin/admin-post.php",{
    form:{
      "action":"pse_rag_requeue_sources",
      "_wpnonce":nonce,
      "_wp_http_referer":"/wp-admin/tools.php?page=pse-rag",
      "pse_rag_source_ids":IDS.join(","),
    },
    maxRedirects:0,
    timeout:40000,
    failOnStatusCode:false,
  });
  assert.equal(response.status(),302,"Source recheck was not accepted by WP");
  const loc=response.headers()["location"]||"";
  const destination=new URL(loc,origin.origin);
  assert.equal(destination.origin,origin.origin);
  assert.equal(destination.pathname,"/wp-admin/tools.php");
  assert.equal(destination.searchParams.get("page"),"pse-rag");
  assert.equal(destination.searchParams.get("rescan_queued"),String(IDS.length),
    "Missing exact requeue receipt");
  // The redirect is only an admin receipt. Verify the exact scheduled
  // post IDs on the protected Cron diagnostics page before claiming queue PASS.
  const queueResponse=await page.goto(destination.toString(),{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert(queueResponse?.status()===200,"RAG Cron diagnostic readback failed");
  const queued=await page.locator(".wrap table.widefat.striped tbody tr").evaluateAll(rows=>
    rows.map(row=>{
      const cells=row.querySelectorAll("td");
      const kind=(cells[0]?.textContent||"").trim();
      const content=cells[1]?.textContent||"";
      const match=content.match(/#(\d+)/);
      return kind==="Đồng bộ bài viết"&&match?Number(match[1]):0;
    }).filter(n=>n>0));
  const observed=IDS.filter(id=>queued.includes(id));
  console.log("RG2_001_SCOPED_SOURCE_CRON_READBACK="+
    (observed.length===IDS.length?"PASS":"INCOMPLETE")+
    " requested="+IDS.length+" scheduled="+observed.length+
    " no_full_rebuild=1");
  assert.deepEqual(observed,IDS,"Redirect receipt did not prove the exact persisted source job");
  writeFileSync("pse-rag-rescan-one-owner-proof.json",JSON.stringify({owner:IDS[0],requested_at:requestAt}),{mode:0o600});
  console.log("RG2_001_SCOPED_SOURCE_RESCHEDULE=PASS owners="+IDS.join(",")+
    " receipt="+IDS.length+" no_wp_post_write=1 no_full_rebuild=1");
}finally{
  await browser.close();
}
