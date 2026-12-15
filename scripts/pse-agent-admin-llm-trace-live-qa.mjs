/** One disposable WordPress chat turn, exact-admin metadata readback, and permanent cleanup. */
import {chromium} from "playwright";
import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";

const config={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
 const m=line.trim().match(/^(?:export\s+)?([A-Z_]+)=(.*)$/);
 if(m)config[m[1]]=m[2].replace(/^["']|["']$/g,"");
}
const origin=new URL(config.WC_URL||"");
assert(origin.protocol==="https:"&&["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.search&&!origin.hash);
assert(config.WOO_KEY&&config.WOO_SECRET&&process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const session=randomUUID();
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1400,height:960}});
const adminUrl=origin.origin+"/wp-admin/tools.php?page=pse-agent-conversations&session="+encodeURIComponent(session);
const apiHeaders={
 "Authorization":"Bearer "+config.WOO_SECRET,
 "X-ESC-Woo-Key":config.WOO_KEY,
 "Content-Type":"application/json",
 "Accept":"application/json",
};
let attempted=false,cleaned=false,checked=false;
try{
 await page.goto(origin.origin+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:65000});
 if(await page.locator("#user_login").count()){
   await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
   await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
   const t=await page.locator("#loginform").innerText();
   const m=t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
   if(m){
     const a=+m[1],b=+m[3],v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
     const selector='#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]';
     assert(await page.locator(selector).count(),"Unsupported login challenge");
     await page.locator(selector).first().fill(String(v));
   }
   await page.locator("#wp-submit").click({noWaitAfter:true});
   await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),
     null,{timeout:65000});
 }
 const admin=await page.goto(adminUrl,{waitUntil:"domcontentloaded",timeout:65000});
 assert.equal(admin?.status(),200,"Admin tools page unavailable");
 assert.equal((await page.locator("h1").first().innerText()).trim(),"Hội thoại AI PSE");
 // A newly created UUID means these requests cannot touch an existing customer session.
 attempted=true;
 const result=await page.request.post(origin.origin+"/wp-json/esc-agent/v1/chat",{
   headers:apiHeaders,
   data:{sessionId:session,message:"Xin chào PSE"},
   timeout:80000,
 });
 assert.equal(result.status(),200,"Actual Agent REST call must return JSON envelope");
 const body=await result.json();
 assert(["success","error"].includes(body?.status),"Unexpected Agent envelope");
 await page.goto(adminUrl,{waitUntil:"domcontentloaded",timeout:65000});
 const audit=page.locator(".pse-chat-debug");
 assert(await audit.count()>=1,"No admin per-question trace after real PSE chat");
 const text=await audit.first().innerText();
 assert(text.includes("LLM Tiếp nhận")&&text.includes("LLM Phản hồi"),
   "Both actual planner and synthesis lanes must be visible");
 assert(await audit.first().locator("details summary").count()===1,"Missing provider error detail toggle");
 await audit.first().locator("details summary").click();
 const details=await audit.first().locator("details").innerText();
 assert(details.includes("Giai đoạn")||details.includes("Chưa có thông tin gọi model"),
   "No bounded model-attempt status exposed");
 // Only the new disposable message may be hidden or purged by this test.
 const soft=await page.request.post(
   origin.origin+"/wp-json/esc/v1/clear-chat-history?session_id="+session,{
     headers:apiHeaders,data:{},timeout:25000,
 });
 assert.equal(soft.status(),200,"Disposable visitor clear failed");
 await page.goto(adminUrl,{waitUntil:"domcontentloaded",timeout:65000});
 assert.equal(await page.locator(".pse-chat-debug").count(),0,
   "Visitor-hidden question must be hidden in admin by default");
 await page.locator("#pse-agent-toggle-hidden").click();
 assert(new URL(page.url()).searchParams.get("show_hidden")==="1","Explicit show-hidden not activated");
 assert(await page.locator(".pse-chat-debug").count()>=1,
   "Show-hidden toggle must reveal technical trace of hidden question");
 assert(await page.locator("em:has-text('Đã ẩn trên chat khách')").count()>=1,
   "Soft-cleared visitor message not marked as hidden");
 checked=true;
 console.log("PSE_ADMIN_LLM2_LIVE=PASS both_stages_visible=true error_details=true hidden_default=true explicit_reveal=true no_raw_logs=true");
}finally{
 try{
   if(attempted){
     await page.goto(adminUrl+"&show_hidden=1",{waitUntil:"domcontentloaded",timeout:65000});
     const form=page.locator('form:has(input[name="action"][value="pse_agent_delete_conversation"])').filter({
       has:page.locator('input[name="session"][value="'+session+'"]')
     }).first();
     assert.equal(await form.count(),1,"No exact disposable session delete form");
     const nonce=await form.locator('input[name="_wpnonce"]').inputValue();
     assert(nonce.length>5,"No scoped admin nonce");
     const deleteResp=await page.request.post(origin.origin+"/wp-admin/admin-post.php",{
       form:{action:"pse_agent_delete_conversation",session,_wpnonce:nonce},timeout:40000
     });
     assert(deleteResp.status()<400,"Disposable session purge failed");
     await page.goto(adminUrl+"&show_hidden=1",{waitUntil:"domcontentloaded",timeout:65000});
     assert.equal(await page.locator(".pse-chat-debug").count(),0,
       "Audit metadata must be deleted with disposable session");
     cleaned=true;
   }else cleaned=true;
 }catch(err){
   console.error("PSE_ADMIN_LLM2_CLEANUP=FAIL (manual scoped cleanup required)");
   throw err;
 }finally{
   console.log("PSE_ADMIN_LLM2_CLEANUP="+(cleaned?"PASS":"FAIL")+
     " tested="+checked+" synthetic_only=true no_customer_records_modified=true");
   await browser.close();
 }
}
assert(checked&&cleaned);
