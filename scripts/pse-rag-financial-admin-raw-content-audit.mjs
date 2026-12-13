/** Read-only inspect whether published 2026 Q3 source PDFs are hidden behind WordPress shortcodes. */
import {chromium} from "playwright";
import assert from "node:assert/strict";
const env={};
for (const line of String(process.env.ENV_FILE||"").split(/\r?\n/)) {
 const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/);
 if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900},locale:"en-US"});
const page=await context.newPage();
try {
 await page.goto(origin.origin+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const form=await page.locator("#loginform").innerText();
  const m=form.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||form.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){
   const a=Number(m[1]), b=Number(m[3]), n=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
   const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
   assert(await field.count());await field.fill(String(n));
  }
  await page.locator("#wp-submit").click({noWaitAfter:true,timeout:40000});
  await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
 }
 for(const id of [82558,76977]){
  const res=await page.goto(origin.origin+"/wp-admin/post.php?post="+id+"&action=edit",{waitUntil:"domcontentloaded",timeout:60000});
  assert(res&&res.status()===200);
  assert(new URL(page.url()).origin===origin.origin);
  assert(await page.locator("#adminmenu").count(),"Not logged in");
  const info=await page.evaluate(()=>{
    const field=document.querySelector("#content");
    const raw=field&&"value" in field?field.value:"";
    const tags=[...raw.matchAll(/\[([a-zA-Z][a-zA-Z0-9_-]*)\b/g)].map(m=>m[1]).slice(0,30);
    const pdfUrls=raw.match(/(?:https?:\/\/|\/)\S+?\.pdf/gi)||[];
    return {length:raw.length,hasPdf:pdfUrls.length,shortcodeNames:[...new Set(tags)],htmlFileBlock:raw.includes("wp:file"),htmlPdf:raw.includes(".pdf"),editorKind:!!field,linkHostKnown:/admin-pse\.webnvn\.com|admin\.pse\.vn|pse\.vn/.test(raw),contentValueType:typeof raw};
  });
  console.log("PSE_ADMIN_FINANCE_RAW_POST id="+id+" result="+JSON.stringify(info));
 }
 console.log("PSE_ADMIN_FINANCE_RAW_SOURCE_AUDIT=PASS read_only=true");
}finally{await context.close();await browser.close();}
