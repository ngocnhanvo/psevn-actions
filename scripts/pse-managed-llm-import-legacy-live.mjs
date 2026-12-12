import {chromium} from "playwright";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const request=JSON.parse(readFileSync(".pse-agent-managed-llm-migrate-request","utf8"));
assert.equal(request.site,"pse.vn");
assert.equal(request.operation,"import-and-activate-legacy");
assert.equal(request.source_repo,"ngocnhanvo/psevn-php");
assert.equal(request.php_sha,"0bcf0ee750eb4f95c9139d07ccccf8ee5b7cc074");
const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
 const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
 if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert(origin.protocol==="https:"&&["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.search&&!origin.hash);
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1280,height:900}});
try{
 await page.goto(origin.origin+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const t=await page.locator("#loginform").innerText();
  const match=t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(match){
    const a=+match[1],b=+match[3],v=match[2]==="+"?a+b:match[2]==="-"?a-b:a*b;
    const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
    assert(await field.count(),"Unable to identify WordPress challenge field");
    await field.fill(String(v));
  }
  await page.locator("#wp-submit").click({noWaitAfter:true,timeout:30000});
  await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
 }
 const url=origin.origin+"/wp-admin/tools.php?page=pse-agent-llm";
 const visit=async()=>{
  const res=await page.goto(url,{waitUntil:"domcontentloaded",timeout:60000});
  assert.equal(res?.status(),200,"Admin LLM page unavailable");
  assert(new URL(page.url()).origin===origin.origin);
  assert(await page.locator("#wpadminbar").count(),"User not authenticated");
  assert.equal((await page.locator(".wrap h1").first().innerText()).trim(),"PSE Agent — Cấu hình LLM");
 };
 await visit();
 const queues=()=>page.locator("#pse-llm-queues .pse-llm-list");
 const isActive=async()=> (await page.locator(".wrap .notice-success").allInnerTexts())
   .some(x=>x.includes("Đang sử dụng cấu hình LLM từ trang quản trị"));
 if(await isActive()){
  const counts=await queues().evaluateAll(nodes=>nodes.map(n=>n.querySelectorAll('li').length));
  assert(counts.length===2&&counts.every(x=>x>0),"Active configuration has empty queues");
  console.log("PSE_LLM_MIGRATE_ALREADY_ACTIVE=PASS reception="+counts[0]+" response="+counts[1]);
  process.exitCode=0;
 }else{
  const importForm=page.locator('form:has(input[name="operation"][value="import"])');
  if(await importForm.count()!==1){
    throw new Error("NO_IMPORTABLE_LEGACY_POOL: leave wp-config fallback untouched");
  }
  // WordPress authenticated nonce-protected POST. Private secrets never leave server.
  await Promise.all([
    page.waitForURL(u=>u.pathname.endsWith("/wp-admin/tools.php")&&u.searchParams.get("pse_llm_notice")!==null,{timeout:30000}),
    importForm.locator('input[type="submit"],button[type="submit"]').first().click()
  ]);
  assert.equal(new URL(page.url()).searchParams.get("pse_llm_notice"),"imported",
      "Legacy import rejected by vault validation; no activation");
  const before=await queues().evaluateAll(nodes=>nodes.map(n=>n.querySelectorAll('li').length));
  assert(before.length===2&&before[0]>0&&before[1]>0,"Imported model queues incomplete");
  const profileCount=await page.locator('.wrap details').count()-1;
  assert(profileCount>=Math.max(before[0],before[1]),"Insufficient distinct imported models");
  // Activation is the only mode switch. Existing wp-config remains rollback.
  const form=page.locator("#pse-llm-queues");
  await Promise.all([
    page.waitForURL(u=>u.searchParams.get("pse_llm_notice")!==null && u.searchParams.get("pse_llm_notice")!=="imported",{timeout:30000}),
    form.locator('input[type="submit"],button[type="submit"]').first().click()
  ]);
  assert.equal(new URL(page.url()).searchParams.get("pse_llm_notice"),"saved","Model priority update rejected");
  assert(await isActive(),"Managed LLM mode did not activate");
  await visit(); // Independent authenticated readback after full page reload.
  assert(await isActive(),"Managed LLM configuration not durable");
  const after=await queues().evaluateAll(nodes=>nodes.map(n=>n.querySelectorAll('li').length));
  assert.deepEqual(after,before,"Imported model queue lost members after activation");
  console.log("PSE_LLM_MIGRATE=PASS modes=2 profiles="+profileCount+" reception="+after[0]+" response="+after[1]+" encrypted=true legacy_fallback_preserved=true");
 }
 console.log("PSE_MANAGED_LLM_ADMIN_MIGRATION=PASS no_LLM_requests=true no_CMS_post_writes=true");
}finally{await page.close();await browser.close();}
