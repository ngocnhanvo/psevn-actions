import {chromium} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";
const manifest=JSON.parse(await readFile("requests/pse-2026-hoi-nghi-tong-ket.json","utf8"));
const lines=String(process.env.ENV_FILE||"").split(/\r?\n/).map(x=>x.trim().replace(/^export\s+/,""));
function env(k){const x=lines.find(s=>s.startsWith(k+"="));return x?.slice(k.length+1).replace(/^['"]|['"]$/g,"")}
const wp=new URL(env("WC_URL")||"https://invalid.invalid").origin;
const front=new URL(env("WC_URL_CLIENT")||"https://invalid.invalid").origin;
if(wp!=="https://admin.pse.vn"||front!=="https://pse.vn")throw Error("PSE_ORIGIN_MISMATCH");
const slug=manifest.slug,phrase="Phú Mỹ – Đông Nam Bộ tổ chức thành công";
const oldRequestId="0839b063-a19f-450f-8079-452f64e1ce9b";
const report={schema:"pse-2026-conference-build-live-qa-v1",build:null,
 checked:[],post:{id:84439,slug},status:"STARTED",start:new Date().toISOString()};
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:"vi-VN"});
const page=await ctx.newPage();
try{
 await page.goto(wp+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const text=(await page.locator("#loginform").innerText()).slice(0,900);
  const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){
   const a=+m[1],b=+m[3],v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
   const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
   if(!await field.count())throw Error("CHALLENGE_FIELD_MISSING");await field.fill(String(v));
  }
  await page.locator("#wp-submit").click({timeout:90000});
 }
 await page.goto(wp+"/wp-admin/edit.php",{waitUntil:"domcontentloaded",timeout:65000});
 if(!(await page.locator("#adminmenu").count()))throw Error("WP_ADMIN_AUTH_FAILED");
 await page.waitForFunction(()=>Boolean(window.vcsBuild?.nonce&&window.vcsBuild?.ajax_url),null,{timeout:30000});
 let done=false;
 for(let i=0;i<43;i++){
  let data;
  try{
   data=await page.evaluate(async()=>{
     const q=new URLSearchParams({action:"vcs_check_build_status",nonce:window.vcsBuild.nonce});
     const response=await fetch(window.vcsBuild.ajax_url,{method:"POST",
       headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},
       credentials:"same-origin",body:q.toString(),signal:AbortSignal.timeout(16000)});
     const js=await response.json();if(response.status!==200||js?.success!==true)throw Error("STATUS_HTTP_"+response.status);
     return js.data;
   });
  }catch(e){console.warn("PSE_CONFERENCE_BUILD_STATUS_READ_RETRY="+i);await page.waitForTimeout(9000);continue}
  const state=String(data.status||"unknown");
  const active=data.build_active===true;
  const requestId=String(data.request_id||"");
  const msg=String(data.last_build_status||"");
  const pending=Number(data.pending_count||0);
  report.build={state,active,requestId,pending,lastBuildStatus:msg.slice(0,180)};
  console.log("PSE_CONFERENCE_BUILD_STATUS="+JSON.stringify({state,active,pending,newRequest:requestId!==oldRequestId,productionDone:/deploy.*production.*thành công/i.test(msg)}));
  if(requestId!==oldRequestId&&!active&&state==="success"&&
    /deploy.*production.*thành công/i.test(msg)){
   done=true;break;
  }
  if(requestId!==oldRequestId&&!active&&["error","failed","failure"].includes(state))
    throw Error("PSE_CONFERENCE_BUILD_FAILED_"+msg.slice(0,130));
  await page.waitForTimeout(9000);
 }
 if(!done)throw Error("PSE_CONFERENCE_BUILD_NOT_VERIFIED");
 for(const x of [
   {label:"home",url:front+"/",needLink:true},
   {label:"archive",url:front+"/tin-tuc-su-kien/tin-tong-hop",needLink:true},
   {label:"article",url:front+"/"+slug,needLink:false}
 ]){
  let good=false,rec=null;
  for(let n=1;n<=4;n++){
   try{
    const publicPage=await ctx.newPage();
    const response=await publicPage.goto(x.url,{waitUntil:"domcontentloaded",timeout:60000});
    const status=response?.status()||0;
    const body=await publicPage.locator("body").innerText();
    const source=await publicPage.content();
    const hasTitle=body.includes(phrase)||body.includes("Hội nghị tổng kết công tác Đảng, hoạt động kinh doanh năm 2026");
    const hrefMatches=await publicPage.locator('a[href*="'+slug+'"]').count();
    const images=x.label==="article"?await publicPage.locator("article img, .prose img, main img").count():null;
    const hasArticle=x.needLink?hrefMatches>0:hasTitle&&source.includes("pse-hoi-nghi-tong-ket-2026-");
    rec={url:x.url,http:status,title:hasTitle,links:hrefMatches,images};
    if(status===200&&(x.needLink?hrefMatches>0:hasArticle)){
      await mkdir("artifacts/pse-2026-hoi-nghi/screenshots",{recursive:true});
      await publicPage.screenshot({path:"artifacts/pse-2026-hoi-nghi/screenshots/"+x.label+".png",
         fullPage:false,timeout:50000});
      good=true;
    }
    await publicPage.close();
    if(good)break;
   }catch(e){rec={url:x.url,error:String(e?.message||e).slice(0,140)}}
   await page.waitForTimeout(2500*n);
  }
  report.checked.push({...rec,pass:good});
  console.log("PSE_CONFERENCE_PUBLIC_"+x.label.toUpperCase()+"="+(good?"PASS ":"FAIL ")+JSON.stringify(rec));
  if(!good)throw Error("PSE_CONFERENCE_PUBLIC_"+x.label.toUpperCase()+"_FAIL");
 }
 report.status="PASS";
 console.log("PSE_CONFERENCE_BUILD_LIVE_QA_PASS="+JSON.stringify(report));
}catch(e){report.status="FAIL";report.error=String(e?.message||e).slice(0,280);
 console.error("PSE_CONFERENCE_BUILD_LIVE_QA_FAIL="+report.error);process.exitCode=1}
finally{await mkdir("artifacts/pse-2026-hoi-nghi",{recursive:true});
 await writeFile("artifacts/pse-2026-hoi-nghi/live-report.json",JSON.stringify(report,null,2)+"\n");
 await browser.close()}