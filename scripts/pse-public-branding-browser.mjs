import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const base='http://127.0.0.1:4321';
const custom={avatar:'https://admin.pse.vn/wp-content/uploads/fixture-icon.webp',vi:{title:'Trợ lý thử',launcher:'Hỏi thử',greeting:'Chào PSE',resetGreeting:'Chào PSE'},en:{title:'PSE helper',launcher:'Ask PSE',greeting:'Hello PSE',resetGreeting:'Hello PSE'}};
try{
 for(const mode of ['custom','unavailable','history','late']){
  const context=await browser.newContext();const p=await context.newPage();let calls=[];let errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin==='https://admin.pse.vn' && url.pathname.endsWith('fixture-icon.webp')) return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')});
   if(url.origin!==base)return route.abort();
   if(!url.pathname.startsWith('/api/agent/'))return route.continue();
   calls.push(url.pathname);
   if(url.pathname.endsWith('/branding')){
     await new Promise(r=>setTimeout(r,mode==='late'?1400:450));
     return route.fulfill({status:mode==='unavailable'?503:200,json:custom});
   }
   if(url.pathname.endsWith('/history'))return route.fulfill({json:mode==='history'?[{sender:'bot',message:'Historical original message'}]:[]});
   if(url.pathname.endsWith('/history-clear'))return route.fulfill({json:{ok:true}});
   throw new Error('Unexpected AI call '+url.pathname);
  });
  await p.goto(base+'/');const button=p.locator('#pse-agent-open');assert.match(await button.innerText(),/Hỏi PSE/);
  if(mode!=='late'){
   await p.waitForTimeout(1200);assert(!calls.some(x=>x!=='/api/agent/branding'));
   if(mode!=='unavailable')await button.getByText('Ask PSE').waitFor();
  }
  await button.click();
  const header=p.locator('.pse-agent-header strong'), welcome=p.locator('.pse-agent-message-body').first();
  await header.waitFor();await welcome.waitFor();
  if(mode==='unavailable'){
    assert.equal(await header.innerText(),'Trợ lý AI PSE');assert.match(await welcome.innerText(),/Xin chào! Tôi có thể hỗ trợ/);
  }else{
    await p.waitForFunction(()=>document.querySelector('.pse-agent-header strong')?.textContent==='PSE helper');
    assert.equal(await welcome.innerText(),mode==='history'?'Historical original message':'Hello PSE');
    await p.locator('#pse-agent-avatar').waitFor({state:'visible'});
    await p.locator('.pse-agent-header img.pse-agent-avatar').waitFor({state:'visible'});
    assert.equal(await p.locator('#pse-agent-default-icon').isVisible(),false);
  }
  assert.equal(calls.filter(x=>x.endsWith('/branding')).length,1);
  if(mode!=='history'){
    assert.match(await p.locator('.pse-agent-messages').innerText(),/Tài liệu mới nhất dành cho cổ đông/);
    p.once('dialog',dialog=>dialog.accept());
    await p.getByRole('button',{name:'Xóa',exact:true}).click();
    assert(calls.some(x=>x.endsWith('/history-clear')));
    await p.waitForFunction(()=>!document.querySelector('.pse-agent-messages')?.hasAttribute('aria-busy'));
    assert.equal(await welcome.innerText(),mode!=='unavailable'?'Hello PSE':'Xin chào! Bạn có thể hỏi về bất kỳ thông tin PSE nào đã được công bố.');
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PSE_LAUNCHER_REAL_ASTRO_BROWSER_NO_PRECLICK_CHAT_FALLBACK_LOCALE_CTA_HISTORY_PASS');
}finally{await browser.close();}
