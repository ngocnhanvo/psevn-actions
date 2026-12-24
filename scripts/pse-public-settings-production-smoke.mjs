import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const wp='https://admin.pse.vn';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try {
 const c=await browser.newContext();
 await c.route('**/*',r=>new URL(r.request().url()).origin===wp?r.continue():r.abort());
 const p=await c.newPage();
 await p.goto(wp+'/wp-login.php');
 await p.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
 await p.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
 await p.locator('#wp-submit').click();await p.waitForURL(/wp-admin/);
 await p.goto(wp+'/wp-admin/tools.php?page=pse-agent-llm');
 const adminMenuPresent=await p.locator('#adminmenu a[href*="page=esc-ai-admin-models"]').count()>0;
 const paths=['/wp-admin/tools.php?page=pse-agent-llm'];
 if(adminMenuPresent)paths.push('/wp-admin/admin.php?page=esc-ai-admin-models');
 for(const path of paths){
   await p.goto(wp+path);
   await p.locator('[name=public_reception_prompt]').waitFor();await p.locator('[name=public_response_prompt]').waitFor();
   assert((await p.locator('[name=public_reception_prompt]').inputValue()).length>0);
   assert((await p.locator('[name=public_response_prompt]').inputValue()).length>0);
   await p.locator('#pse-brand-language').waitFor();
   assert(await p.locator('#pse-brand-language option').count()>0);
   await p.waitForFunction(()=>typeof window.wp?.media==='function');
 }
 const pub=await c.request.get(wp+'/wp-json/esc-agent/v1/public-branding');
 assert.equal(pub.status(),200);const data=await pub.json();
 assert.equal(typeof data.avatar,'string');
 for(const [lang,value] of Object.entries(data)) if(lang!=='avatar')assert.deepEqual(Object.keys(value).sort(),['greeting','launcher','resetGreeting','title']);
 console.log('PSE_PRODUCTION_PUBLIC_SETTINGS_NATIVE_READ_ONLY_PASS ESC_AI_MENU='+(adminMenuPresent?'PASS':'PENDING_ADMIN_RELEASE'));
}finally{await browser.close();}
