import {chromium} from "playwright";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
 const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
 if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const wp=new URL(env.WC_URL||"");
assert(wp.protocol==="https:"&&["admin.pse.vn","admin-pse.webnvn.com"].includes(wp.hostname));
assert(!wp.search&&!wp.hash&&!wp.username&&!wp.password);
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1366,height:900}});
try{
 let r=await page.goto(wp.origin+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 assert(r&&r.status()<400,"Login page unavailable");
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const formText=await page.locator("#loginform").innerText();
  const match=formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||
              formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(match){
   const a=+match[1],b=+match[3];
   const value=match[2]==="+"?a+b:match[2]==="-"?a-b:a*b;
   const selector='#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]';
   assert(await page.locator(selector).count(),"Unknown login challenge");
   await page.locator(selector).first().fill(String(value));
  }
  await page.locator("#wp-submit").click({noWaitAfter:true,timeout:30000});
  await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
 }
 r=await page.goto(wp.origin+"/wp-admin/tools.php?page=pse-agent-llm",{waitUntil:"domcontentloaded",timeout:60000});
 assert.equal(r?.status(),200,"Managed LLM WordPress page not accessible");
 assert(new URL(page.url()).origin===wp.origin,"Unexpected external redirect");
 assert.equal(await page.locator("#wpadminbar").count(),1,"Not an authenticated WP Admin");
 const title=(await page.locator(".wrap h1").first().innerText()).trim();
 assert.equal(title,"PSE Agent — Cấu hình LLM");
 const lanes=await page.locator("#pse-llm-queues .pse-llm-list").count();
 assert.equal(lanes,3,"Two public LLM lanes plus isolated admin lane must be present");
 const phases=await page.locator("#pse-llm-queues .pse-llm-list").evaluateAll(nodes=>nodes.map(n=>n.dataset.phase));
 assert.deepEqual(phases,["reception","response","admin"],"Public stages remain independent of admin lane");
 const modelLabels=await page.locator("#pse-llm-queues h2").allInnerTexts();
 assert(modelLabels.includes("Tiếp nhận")&&modelLabels.includes("Phản hồi"),"Missing real model stage UI");
 const notice=await page.locator(".wrap .notice-info,.wrap .notice-success").allInnerTexts();
 const legacy=notice.some(x=>x.includes("wp-config.php"));
 const active=notice.some(x=>x.includes("Đang sử dụng cấu hình LLM từ trang quản trị"));
 assert(legacy||active,"No verified active/fallback mode");
 assert(await page.locator('form input[name="operation"][value="pause"]').count()===1,"Fallback control missing");
 assert(await page.locator('#pse-llm-new input[type="password"][name="api_key"]').count()===1,"Secure key form missing");
 assert(await page.locator(".wrap").count()===1,"Page not rendered");
 const visible=await page.locator(".wrap").innerText();
 assert(!/(?:sk-[a-zA-Z0-9]{18,}|gsk_[a-zA-Z0-9]{18,}|AIza[a-zA-Z0-9_-]{20,})/.test(visible),
  "Credential leaked in visible UI");
 const queues=await page.locator("#pse-llm-queues .pse-llm-list").evaluateAll(nodes=>
   nodes.map(list=>({phase:list.dataset.phase,models:[...list.querySelectorAll("li select")].map(s=>{
     const selected=s.selectedOptions?.[0];
     const label=selected?.textContent||"";
     const m=label.match(/\((openai|groq|gemini|cloudflare|cerebras|cohere|openrouter)\s*\/\s*([^)]+)\)/i);
     return m ? {provider:m[1].toLowerCase(),model:m[2].trim()} : {provider:"unknown",model:"unreadable"};
   })})));
 const safeProfiles=await page.locator(".wrap details > summary").evaluateAll(nodes=>
   nodes.map(node=>{
     const txt=node.textContent||"";
     const m=txt.match(/\b(openai|groq|gemini|cloudflare|cerebras|cohere|openrouter)\s*\/\s*([^)]+)\)/i);
     return m?{provider:m[1].toLowerCase(),model:m[2].trim(),keyRegistered:txt.includes("Đã có khóa")} : null;
   }).filter(Boolean));
 const available=await page.locator('.wrap details > summary').count();
 const imported=await page.locator('input[name="operation"][value="import"]').count();
 console.log("PSE_MANAGED_LLM_LIVE_ADMIN="+JSON.stringify({http:200,title,lanes,phases,legacy,active,profiles:Math.max(available-1,0),queues,safeProfiles,importButton:imported>0}));
 console.log("PSE_MANAGED_LLM_ADMIN_QA=PASS authorized=true no_secret_readback=true CMS_WRITE=false");
}finally{
 await page.close();await browser.close();
}
