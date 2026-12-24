import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const wp='https://admin.pse.vn';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});
 let writes=0;
 await ctx.route('**/wp-json/esc-builder/v1/**',route=>{
   const p=new URL(route.request().url()).pathname;
   if(/\/(?:save-|insert-|delete-|swap-|remove-|duplicate-)/.test(p)){
     let data={};try{data=route.request().postDataJSON()||{};}catch{}
     // Existing Builder probes section capabilities by calling only these
     // validated dry-run routes; their native PHP handlers return no_write.
     const dryProbe=['remove-section','duplicate-section-shared','duplicate-section-independent'].includes(p.split('/').pop())&&data.dry_run===true;
     if(!dryProbe){writes++;console.log('Unexpected actual mutation route '+p);return route.abort();}
   }
   return route.continue();
 });
 const page=await ctx.newPage();
 await page.goto(wp+'/wp-login.php',{waitUntil:'domcontentloaded'});
 await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
 await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
 await page.locator('#wp-submit').click();
 await page.waitForURL(u=>u.pathname.startsWith('/wp-admin'));
 await page.goto(wp+'/wp-admin/edit.php?post_type=page&page=esc-visual-builder',{waitUntil:'domcontentloaded'});
 await page.locator('#esc-vb-page').waitFor();
 await page.getByRole('button',{name:'Mở trang'}).click();
 const frame=page.frameLocator('#esc-vb-frame');
 await frame.locator('#main-header').waitFor({timeout:90000});
 const hero=frame.locator('.pse-hero');
 const image=hero.locator('img[data-esc-builder-image-row][data-esc-builder-image-field]:visible').first();
 await image.waitFor({timeout:30000});
 const table=await image.evaluate(el=>el.closest('[data-tablepress-preview]')?.getAttribute('data-tablepress-preview'));
 assert.ok(table,'Missing real table source');
 const observed=[];
 page.on('response',r=>{
   if(r.url().includes('/esc-builder/v1/item-schema')&&r.status()===200)
     void r.json().then(data=>observed.push(data)).catch(()=>{});
 });
 await image.click({force:true});
 await page.locator('#esc-vb-item-new').waitFor({state:'visible',timeout:30000});
 const dialog=page.locator('#esc-vb-item-dialog');
 for(const mode of ['new','duplicate']){
   await page.locator('#esc-vb-item-'+mode).click();
   await dialog.waitFor({state:'visible'});
   await page.waitForFunction(()=>!!document.querySelector('#esc-vb-item-fields > .esc-vb-item-field')&&!document.querySelector('#esc-vb-item-confirm')?.disabled,null,{timeout:30000});
   const schema=observed.find(d=>d.table_id===table);
   assert.ok(schema?.fields?.length,'Actual authenticated item schema missing');
   const fields=await dialog.locator('#esc-vb-item-fields > .esc-vb-item-field').evaluateAll(nodes=>nodes.map(n=>({label:n.querySelector(':scope > span')?.textContent,key:n.querySelector('[data-esc-item-field]')?.dataset.escItemField||null})));
   assert.deepEqual(fields.map(f=>f.label),schema.fields.map(f=>f.label));
   for(let i=0;i<fields.length;i++)if(fields[i].key)assert.equal(fields[i].key,schema.fields[i].name);
   const described=schema.fields.filter(f=>f.label!==f.name).length;
   assert.ok(described>0,'Actual published banner table has no descriptive labels');
   console.log('PSE_ITEM_LABEL_UI_PASS mode='+mode+' table='+table+' fields='+fields.length+' descriptions='+described+' keys=preserved');
   await page.locator('#esc-vb-item-dismiss').click();
   await dialog.waitFor({state:'hidden'});
 }
 assert.equal(writes,0,'Unexpected write attempt');
 console.log('PSE_ITEM_LABEL_PRODUCTION=PASS native_add=PASS native_duplicate=PASS writes=0');
}finally{await browser.close();}
