import { chromium } from 'playwright';
const expectedRepo='ngocnhanvo/psevn-actions';
if(process.env.GITHUB_REPOSITORY!==expectedRepo||process.env.GITHUB_REF!=='refs/heads/main')throw Error('Wrong project/ref');
if(!process.env.WP_ADMIN_USERNAME||!process.env.WP_ADMIN_PASSWORD)throw Error('No configured admin login');
const config=String(process.env.ENV_FILE||'').split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/,'')).filter(s=>s.startsWith('WC_URL='));
if(config.length!==1)throw Error('Missing unique PSE WordPress origin');
const wp=new URL(config[0].slice(7).trim().replace(/^['"]|['"]$/g,''));
if(wp.protocol!=='https:'||!['admin-pse.webnvn.com','admin.pse.vn'].includes(wp.hostname)||wp.username||wp.password||wp.port||wp.search||wp.hash||!['','/'].includes(wp.pathname))throw Error('Unexpected WordPress origin');
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1280,height:800}});
async function visit(path){
 const r=await page.goto(wp.origin+path,{waitUntil:'domcontentloaded',timeout:60000});
 if(new URL(page.url()).origin!==wp.origin)throw Error('Unexpected WordPress redirect origin');
 return r?.status();
}
try{
 await visit('/wp-login.php');
 if(await page.locator('#user_login').count()){
  await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME);
  await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD);
  const t=await page.locator('#loginform').innerText();
  const m=t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){
   const a=+m[1],b=+m[3],v=m[2]==='+'?a+b:m[2]==='-'?a-b:a*b;
   const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
   if(!await field.count())throw Error('Unsupported login arithmetic field');
   await field.fill(String(v));
  }
  await page.locator('#wp-submit').click({noWaitAfter:true,timeout:90000});
  await page.waitForFunction(()=>location.pathname.startsWith('/wp-admin/')&&!document.querySelector('#loginform'),null,{timeout:65000});
 }
 await visit('/wp-admin/');
 if(!await page.locator('#adminmenu').count())throw Error('Admin login not verified');
 const registry=await page.evaluate(async()=>{
  const r=await fetch('/wp-json/pse/v1/contact-form-id',{cache:'no-store'});
  return{status:r.status,data:await r.json().catch(()=>null)};
 });
 const id=Number(registry.data?.id);
 console.log('PSE_CONTACT_REGISTRY='+JSON.stringify({http:registry.status,formId:Number.isSafeInteger(id)&&id>0?id:null}));
 if(registry.status===200&&Number.isSafeInteger(id)&&id>0){
  const http=await visit('/wp-admin/admin.php?page=wpcf7&post='+id+'&action=edit');
  const forms=await page.evaluate(()=>{
   const list=[...document.querySelectorAll('textarea,input[type="text"],input[type="email"]')].map(el=>({name:el.name||'',id:el.id||'',value:el.value||''}));
   const mailFields=list.filter(x=>/(?:wpcf7-mail|wpcf7-mail-2|mail.*(?:subject|sender|recipient|additional_headers))/i.test(x.name+' '+x.id));
   return mailFields.map(x=>({field:x.name||x.id,content:x.value.slice(0,1500)}));
  });
  const cf7Status=await page.evaluate(()=>({
  mail2Checked:[...document.querySelectorAll('input[type="checkbox"]')].filter(e=>/mail.?2|active/i.test((e.name||'')+' '+(e.id||''))).map(e=>({field:e.name||e.id,checked:e.checked,value:e.value})),
  heading:document.title
 }));
 console.log('PSE_CONTACT_CF7_MAIL='+JSON.stringify({http,formId:id,mailFields:forms.map(f=>({field:f.field,content:/(recipient|sender|additional_headers|subject)/.test(f.field)?f.content:'[omitted]'})),cf7Status}));
 }
 const settingsHttp=await visit('/wp-admin/admin.php?page=wp-mail-smtp&tab=general');
 const smtp=await page.evaluate(()=>{
  const inputs=[...document.querySelectorAll('input,select')];
  return inputs.filter(el=>{
   const n=(el.name||'')+' '+(el.id||'');
   if(/pass|secret|token|key|oauth|client_id|client_secret|auth_code/i.test(n))return false;
   return /from.email|from.name|smtp.*user|smtp.*host|smtp.*port|mailer|smtp.*auth|smtp.*encryption|force.from/i.test(n);
  }).map(el=>({field:el.name||el.id,value:el.type==='checkbox'||el.type==='radio'?(el.checked?String(el.value):''):String(el.value||'').slice(0,220)})).filter(x=>x.value);
 });
 const diagnostics=await page.evaluate(()=>({
  title:document.title,
  headings:[...document.querySelectorAll('h1,h2,h3')].map(e=>e.textContent.trim()).filter(Boolean).slice(0,15),
  url:location.pathname+location.search,
  inputNames:[...document.querySelectorAll('input,select')].map(e=>e.name||e.id).filter(Boolean).filter(n=>!/pass|secret|token|key|oauth|client_id/i.test(n)).slice(0,100),
  notices:[...document.querySelectorAll('.notice,.error')].map(e=>e.textContent.trim().slice(0,180)).slice(0,5)
 }));
 console.log('PSE_CONTACT_SMTP_SETTINGS='+JSON.stringify({http:settingsHttp,fields:smtp,diagnostics}));
 const generalHttp=await visit('/wp-admin/options-general.php');
 const adminEmail=await page.evaluate(()=>document.querySelector('#new_admin_email')?.value||document.querySelector('#admin_email')?.value||null);
 console.log('PSE_CONTACT_SITE_ADMIN='+JSON.stringify({http:generalHttp,adminEmail}));
 console.log('PSE_CONTACT_READONLY=PASS no_email_sent=true no_cms_writes=true');
}finally{await browser.close();}
