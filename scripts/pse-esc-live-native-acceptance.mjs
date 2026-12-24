import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
const WP='https://admin.pse.vn', PUBLIC='https://pse.vn', PAGE=79311,TABLE='pse_awards_vi', SHA='2fd71322326e03885f82ad407a21b100198c5f15';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let ctx,page,enabledByUs=false;
try {
 ctx=await browser.newContext({viewport:{width:1440,height:900}});
 page=await ctx.newPage();
 await page.goto(WP+'/wp-login.php',{waitUntil:'domcontentloaded'});
 await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
 await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
 await page.locator('#wp-submit').click();
 await page.waitForURL(u=>u.pathname.startsWith('/wp-admin'));
 async function marker(){
  let r=await ctx.request.get(PUBLIC+'/esc-live-release.json?qa='+Date.now(),{headers:{'Cache-Control':'no-cache'}});
  assert.equal(r.status(),200,'Full Build marker HTTP');
  let j=await r.json(); assert.equal(j.commit,SHA); assert.match(j.release_id,/^[a-f0-9]{32}$/);return j;
 }
 async function live(){
  const raw=JSON.stringify({action:'image_manifest',host:'pse.vn',target:'/domains/pse.vn/public_html/',allow_override:false});
  const token=process.env.SOURCE_REPO_PAT||'';assert.ok(token.length>=20);
  for(let attempt=1;attempt<=3;attempt++){
   const ts=String(Math.floor(Date.now()/1000));
   let response;
   try{
    response=await fetch(WP+'/pse-unzip.php',{method:'POST',body:raw,headers:{'Content-Type':'application/json','X-Esc-Deploy-Timestamp':ts,'X-Esc-Deploy-Signature':createHmac('sha256',token).update(ts+'\n'+raw).digest('hex')},signal:AbortSignal.timeout(45000),redirect:'error'});
   }catch{
    console.log('PSE_SIGNED_PREFLIGHT_TRANSPORT_RETRY attempt='+attempt);
    if(attempt===3)throw Error('Signed manifest transport unavailable');
    await new Promise(r=>setTimeout(r,2500));continue;
   }
   assert.equal(response.status,200,'Signed manifest HTTP');
   let j=await response.json();assert.equal(j.protocol,2);assert.equal(j.host,'pse.vn');assert.ok(j.live&&Array.isArray(j.live.tables));return j.live;
  }
 }
 const builder=await ctx.newPage();
 await builder.goto(WP+'/wp-admin/edit.php?post_type=page&page=esc-visual-builder&esc_vb_page='+PAGE,{waitUntil:'domcontentloaded'});
 await builder.waitForFunction(()=>typeof window.escVBGetTicket==='function',null,{timeout:30000});
 const nonce=(await (await ctx.request.get(WP+'/wp-admin/admin-ajax.php?action=rest-nonce')).text()).trim();
 assert.match(nonce,/^[a-z0-9]{8,20}$/i);
 async function read(route,params={}){
   const ticket=await builder.evaluate(()=>window.escVBGetTicket(false));
   assert.match(ticket,/^[a-f0-9]{64}$/i);
   const resp=await ctx.request.post(WP+'/wp-json/esc-builder/v1/'+route,{headers:{'X-WP-Nonce':nonce},data:{page_id:PAGE,ticket,...params}});
   assert.equal(resp.status(),200,route+' HTTP '+resp.status());return resp.json();
 }
 const guest=await browser.newContext();
 const prod=await guest.newPage();
 const year=x=>String(x).match(/(?:19|20)\d{2}/)?.[0]||'invalid';
 async function publicYears(){
   const resp=await prod.goto(PUBLIC+'/thanh-tuu?liveqa='+Date.now(),{waitUntil:'domcontentloaded'});
   assert.equal(resp.status(),200);
   await prod.locator('[data-pse-award-year]').first().waitFor();
   return {years:(await prod.locator('[data-pse-award-year]').evaluateAll(xs=>xs.map(x=>x.getAttribute('data-pse-award-year')))).map(year),cache:resp.headers()['cache-control']};
 }
 const baseline=await marker(),source=await read('item-schema',{table_id:TABLE});
 assert.equal(source.table_id,TABLE); const cms=source.items.map(x=>year(x.year));
 assert.ok(cms.length>=8&&cms.every(x=>x!=='invalid'));assert.deepEqual((await publicYears()).years,cms);
 console.log('PSE_FULL_BASELINE_ORDER=PASS '+cms.join(','));
 const before=await live();
 // Activate through the same validated WP settings form as administrators.
 await page.goto(WP+'/wp-admin/options-general.php?page=esc-live-build',{waitUntil:'domcontentloaded'});
 const checkbox=page.locator('input[type=checkbox][name=esc_live_build_enabled]');
 await checkbox.waitFor();
 if(!await checkbox.isChecked()){
   enabledByUs=true;
   await checkbox.check();
   await Promise.all([page.waitForLoadState('domcontentloaded'),page.locator('#submit').click()]);
   await page.goto(WP+'/wp-admin/options-general.php?page=esc-live-build',{waitUntil:'domcontentloaded'});
 }
 assert.equal(await checkbox.isChecked(),true,'Live Build enabled');
 console.log('PSE_ESC_LIVE_SETTINGS=ON; fenced_marker=PASS');
 // WordPress TablePress native save of unchanged content; never alter any cell.
 await page.goto(WP+'/wp-admin/admin.php?page=tablepress&action=edit&table_id='+TABLE,{waitUntil:'domcontentloaded'});
 const button=page.getByRole('button',{name:/^(Save Changes|Lưu thay đổi|Lưu các thay đổi)$/i}).first();
 await button.waitFor({state:'visible',timeout:30000});
 const prior=await read('changes',{since:0});
 const start=Date.now();
 const savePromise=page.waitForResponse(r=>r.url().includes('admin-ajax.php')&&(r.request().postData()||'').includes('action=tablepress_save_table'),{timeout:40000});
 await button.click();
 const save=await (await savePromise).json();
 assert.equal(save.success,true,'Native save success');
 assert.equal(save.table_id,TABLE);
 let proof=null;
 for(let i=0;i<24;i++){
   await new Promise(r=>setTimeout(r,2000));
   const log=await read('changes',{since:0});
   const pending=log.pending.filter(x=>x.table_id===TABLE||x.id===80912);
   const out=await publicYears();
   if(pending.length===0 && out.years.join(',')===cms.join(',') && out.cache?.includes('must-revalidate')){
     const after=await live();
     if(after.epoch!==before.epoch && after.tables.some(x=>String(x).toLowerCase()===TABLE)){
       proof={ms:Date.now()-start,epoch_changed:true,ordered:cms,full_release_unchanged:(await marker()).release_id===baseline.release_id};break;
     }
   }
 }
 assert.ok(proof&&proof.full_release_unchanged,'No new exact Live Build overlay observed');
 const sourceAfter=await read('item-schema',{table_id:TABLE});
 assert.deepEqual(sourceAfter.items,source.items,'No-op preserved CMS values');
 console.log('PSE_ESC_LIVE_NATIVE_SAVE=PASS '+JSON.stringify(proof));
} catch(e){
 console.error('PSE_ESC_LIVE_ACCEPTANCE_FAILED '+String(e.message||e.name).split('\n')[0].slice(0,220));
 if(enabledByUs){
  // Revert only the setting changed by this acceptance test; leave CMS and Full Build untouched.
  await page.goto(WP+'/wp-admin/options-general.php?page=esc-live-build',{waitUntil:'domcontentloaded'}).catch(()=>{});
  const cb=page.locator('input[type=checkbox][name=esc_live_build_enabled]');
  if(await cb.count()&&await cb.isChecked()){await cb.uncheck();await page.locator('#submit').click();console.log('PSE_ESC_LIVE_DISABLED_AFTER_FAILED_QA');}
 }
 process.exitCode=1;
}finally{
 try{
  if(page&&ctx){await page.goto(WP+'/wp-admin/',{waitUntil:'domcontentloaded',timeout:15000});const link=page.locator('#wp-admin-bar-logout a');if(await link.count()){const href=await link.getAttribute('href');if(href&&new URL(href,WP).origin===WP){await ctx.request.get(href,{timeout:15000});console.log('PSE_QA_SESSION_LOGOUT=PASS');}}}
 }catch{ console.log('PSE_QA_SESSION_LOGOUT_UNCONFIRMED'); }
 await browser.close();
}
