import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base='https://pse.vn', wp='https://admin.pse.vn';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const question='can you help me?';
function sse(text){
 const frames=text.split(/\r?\n\r?\n/).map(frame=>{
  const lines=frame.split(/\r?\n/);
  const e=lines.find(x=>x.startsWith('event:'))?.slice(6).trim();
  const d=lines.find(x=>x.startsWith('data:'))?.slice(5).trim();
  return {e,d:d?JSON.parse(d):null};
 });
 const final=frames.find(x=>x.e==='done');
 if(!final)throw new Error('Production model did not return authoritative final; cache cannot warm');
 return {reply:final.d.reply,delta:frames.filter(x=>x.e==='delta').length};
}
try{
 const pub=await browser.newContext();
 const ask=(ctx,route,msg=question)=>ctx.request.post(base+'/api/agent/'+route,{headers:{Origin:base},data:{message:msg,locale:'vi'},timeout:80000});
 const first=await ask(pub,'chat-stream');assert.equal(first.status(),200);
 const answer=sse(await first.text());assert.equal(typeof answer.reply,'string');assert(answer.reply.trim());
 const second=await ask(pub,'chat');assert.equal(second.status(),200);assert.equal((await second.json()).reply,answer.reply);
 const third=await ask(pub,'chat-stream');assert.equal(third.status(),200);const replay=sse(await third.text());assert.equal(replay.reply,answer.reply);assert.equal(replay.delta,0);
 const hist=await pub.request.get(base+'/api/agent/history');assert.equal(hist.status(),200);
 const body=await hist.json(),rows=Array.isArray(body)?body:body.history??body.messages;
 assert.equal(rows.length,6);
 const cookie=(await pub.cookies(base)).find(c=>c.name==='pse_agent_session');assert(cookie&&cookie.value.length===36);
 const prefix=cookie.value.slice(0,8);
 const spam=await browser.newContext();const blocked=await ask(spam,'chat','aaaaaaaaaaaa');assert.equal(blocked.status(),429);assert(!('reply'in await blocked.json()));await spam.close();
 // Production exact response and empty delta prove the native SSE final path;
 // independent authorized admin audit proves no reception or response model call.
 const admin=await browser.newContext();
 await admin.route('**/*',r=>new URL(r.request().url()).origin===wp?r.continue():r.abort());
 const page=await admin.newPage();
 await page.goto(wp+'/wp-login.php');await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');await page.locator('#wp-submit').click();await page.waitForURL(/wp-admin/);
 await page.goto(wp+'/wp-admin/tools.php?page=pse-agent-conversations');
 await page.getByRole('heading',{name:/LLM Abuse Protection/}).waitFor();
 assert(await page.getByText(/Lượt gọi model thực tế hôm nay/).count()>0);
 const row=page.getByRole('row').filter({hasText:prefix});assert.equal(await row.count(),1);
 await row.getByRole('link',{name:'Xem hội thoại'}).click();
 await page.getByText('Cache HIT · 0 lần gọi LLM',{exact:true}).first().waitFor();
 const hits=await page.getByText('Cache HIT · 0 lần gọi LLM',{exact:true}).count();
 assert(hits>=2&&hits<=3);
 console.log('PSE_PUBLIC_GATEWAY_CACHE=PASS same_session_JSON_SSE=PASS history_pairs=3 cache_audit_hits='+hits+' spam_block=PASS database_budget_dashboard=PASS');
}finally{await browser.close();}
