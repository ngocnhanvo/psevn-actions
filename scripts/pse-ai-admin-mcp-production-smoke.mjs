import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base='https://admin.pse.vn';
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD,'PSE project-specific admin credentials missing');
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try {
 const page=await browser.newPage();
 await page.goto(base+'/wp-login.php',{waitUntil:'domcontentloaded'});
 await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME);
 await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD);
 await page.locator('#wp-submit').click();
 await page.waitForURL(/wp-admin/, {timeout:30000});
 await page.goto(base+'/wp-admin/admin.php?page=esc-ai-admin-agent',{waitUntil:'domcontentloaded'});
 assert.equal(new URL(page.url()).hostname,'admin.pse.vn');
 await page.locator('#esc-ai-admin-app').waitFor();
 const nonce=await page.evaluate(()=>document.documentElement.innerHTML.match(/"nonce":"([^"]+)"/)?.[1]);assert(nonce);
 const bootstrap=await page.request.get(base+'/wp-json/esc-ai-agent/v1/bootstrap',{headers:{'X-WP-Nonce':nonce}});assert.equal(bootstrap.status(),200);
 const data=await bootstrap.json();assert.equal(data.ok,true);assert.equal(data.using_admin_queue,data.configured_models>0);
 assert.equal(typeof data.user.id,'number');
 await page.goto(base+'/wp-admin/admin.php?page=esc-ai-admin-models',{waitUntil:'domcontentloaded'});
 await page.getByText('Quy tắc riêng của Trợ lý quản trị PSE',{exact:true}).waitFor();
 await page.goto(base+'/wp-admin/tools.php?page=esc-ai-connector',{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:/Kết nối MCP/i}).first().waitFor();
 console.log('PSE_NATIVE_ADMIN_MENU_AND_LOCAL_BOOTSTRAP_PASS configured_admin_models='+data.configured_models+'; no model call or write');
}finally{await browser.close();}
