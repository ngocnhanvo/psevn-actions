import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const root='https://pse.vn';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const context=await browser.newContext();
 const request=await context.request.get(root+'/api/agent/branding');
 assert.equal(request.status(),200);const data=await request.json();
 assert.equal(typeof data.avatar,'string');for(const [lang,value] of Object.entries(data))if(lang!=='avatar')assert.deepEqual(Object.keys(value).sort(),['greeting','launcher','resetGreeting','title']);
 const p=await context.newPage();let chatRequests=[];
 await p.route('**/api/agent/**',async r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/api/agent/branding')return r.continue();
   chatRequests.push(path);
   if(path==='/api/agent/history')return r.fulfill({json:[]});
   throw new Error('Unexpected production AI request');
 });
 await p.goto(root+'/?pse-public-settings-qa='+Date.now());
 const button=p.locator('#pse-agent-open');await button.waitFor({state:'visible'});
 await p.waitForTimeout(2500);assert.deepEqual(chatRequests,[]);
 const lang=(await p.locator('html').getAttribute('lang')||'vi').toLowerCase();const v=data[lang]||data[lang.split(/[-_]/)[0]]||{title:'Trợ lý AI PSE',launcher:'Hỏi PSE',greeting:'Xin chào! Tôi có thể hỗ trợ tìm hiểu sản phẩm, bài viết, tài liệu cổ đông và thông tin PSE.'};
 await button.getByText(v.launcher,{exact:true}).waitFor();
 await button.click();await p.locator('.pse-agent-header strong').getByText(v.title,{exact:true}).waitFor();
 await p.locator('.pse-agent-message-body').getByText(v.greeting,{exact:true}).waitFor();
 assert.deepEqual(chatRequests,['/api/agent/history']);
 console.log('PSE_PUBLIC_BRANDING_LIVE_BROWSER=PASS NO_REAL_CHAT_OR_HISTORY_CALLS=PASS');
}finally{await browser.close();}
