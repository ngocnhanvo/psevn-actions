import { chromium } from 'playwright';
import fs from 'node:fs';

const raw=process.env.ENV_FILE||'';
function origin(key){
  const matches=[...raw.matchAll(new RegExp('^\\s*(?:export\\s+)?'+key+'\\s*=\\s*(.*?)\\s*$','gm'))];
  if(matches.length!==1)throw Error('Missing/duplicate configured origin');
  const value=matches[0][1].trim().replace(/^["']|["']$/g,'');
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Invalid origin');
  return url.origin;
}
const wp=origin('WC_URL'),front=origin('WC_URL_CLIENT');
if(front!=='https://pse.vn'||wp===front)throw Error('Wrong PSE tenant');
const browser=await chromium.launch({headless:true});
let result;
try{
  const context=await browser.newContext();
  const page=await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(wp+'/wp-login.php',{waitUntil:'domcontentloaded'});
  await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
  await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
  await Promise.all([page.waitForURL(url=>url.pathname.includes('/wp-admin/')),
                    page.locator('#wp-submit').click()]);
  await page.goto(wp+'/wp-admin/admin.php?page=vcs-build-trigger',{waitUntil:'domcontentloaded'});
  const configured=await page.evaluate(()=>typeof vcsBuild==='object' && !!vcsBuild.nonce);
  if(!configured)throw Error('PSE Build Website configuration missing');
  const initial=await page.evaluate(async()=>{
    const form=new URLSearchParams({action:'vcs_check_build_status',nonce:vcsBuild.nonce});
    return (await fetch(vcsBuild.ajax_url,{method:'POST',body:form,credentials:'same-origin'})).json();
  });
  if(initial.data?.build_active)throw Error('An existing PSE request is still active; refusing duplicate');
  await page.locator('#vcs-force-build').check();
  const responsePromise=page.waitForResponse(r=>r.url().includes('admin-ajax.php') &&
    (r.request().postData()||'').includes('action=vcs_trigger_build'));
  await page.locator('#vcs-build-btn-main').click();
  const trigger=await (await responsePromise).json();
  if(!trigger.success||trigger.data?.transport!=='direct'||!trigger.data?.request_id)throw Error('PSE direct trigger rejected');
  const requestId=trigger.data.request_id;
  console.log('PSE_WORDPRESS_DIRECT_REQUEST='+requestId);
  const deadline=Date.now()+15*60*1000;
  while(Date.now()<deadline){
    const status=await page.evaluate(async()=>{
      const form=new URLSearchParams({action:'vcs_check_build_status',nonce:vcsBuild.nonce});
      return (await fetch(vcsBuild.ajax_url,{method:'POST',body:form,credentials:'same-origin'})).json();
    });
    if(!status.success||status.data?.request_id!==requestId||status.data?.transport!=='direct')throw Error('PSE status correlation mismatch');
    console.log('PSE_WORDPRESS_STATUS='+status.data.status+' active='+status.data.build_active);
    if(status.data.status==='success' && status.data.build_active===false){
      const sourceSha=status.data.source_sha;
      if(!/^[a-f0-9]{40}$/.test(sourceSha||''))throw Error('Signed PSE source SHA unavailable');
      const releaseRequest=JSON.parse(fs.readFileSync("requests/pse-direct-e2e.json","utf8"));
      if(releaseRequest.expected_source_sha && sourceSha!==releaseRequest.expected_source_sha)throw Error("PSE exact requested Astro source mismatch");
      const home=await context.request.get(front+'/?pse-vps-qa='+requestId);
      if(!home.ok()||!(home.headers()['content-type']||'').includes('text/html'))throw Error('PSE published homepage unavailable');
      const homeHtml=await home.text();
      const alias=await context.request.get(front+'/trang-chu/?pse-vps-qa='+requestId);
      if(!alias.ok())throw Error('PSE SSG alias /trang-chu unavailable');
      const aliasHtml=await alias.text();
      for(const [label,html] of [['home',homeHtml],['trang-chu',aliasHtml]]) {
        if(!html.includes('<!--PSE_HOME_NEWS_START_V1-->') ||
           !html.includes('<!--PSE_HOME_NEWS_END_V1-->') ||
           (html.match(/data-pse-mini-category-id="/g)||[]).length!==3) {
          throw Error('PSE SSG Mini render contract missing on '+label);
        }
      }
      console.log('PSE_SSG_HOME_MINI_FULL_BASELINE=PASS');
      const elapsed=status.data.duration_seconds;
      await page.reload({waitUntil:'domcontentloaded'});
      const repeated=await page.evaluate(async()=>{
        const form=new URLSearchParams({action:'vcs_check_build_status',nonce:vcsBuild.nonce});
        return (await fetch(vcsBuild.ajax_url,{method:'POST',body:form,credentials:'same-origin'})).json();
      });
      if(repeated.data?.build_active!==false||repeated.data?.duration_seconds!==elapsed)throw Error('PSE completion timer changed after reload');
      result={request_id:requestId,source_sha:sourceSha,duration_seconds:elapsed,transport:'direct',qa_pass:true,reload_timer_stable:true};
      break;
    }
    if(status.data.status==='error')throw Error('PSE VPS build failed; inspect the matching worker request');
    await page.waitForTimeout(10000);
  }
  if(!result)throw Error('PSE direct request deadline exceeded');
  fs.writeFileSync('pse-direct-e2e-report.json',JSON.stringify(result,null,2)+'\n');
  console.log('PSE_WORDPRESS_VPS_E2E=PASS '+JSON.stringify(result));
}finally{
  await browser.close();
}
