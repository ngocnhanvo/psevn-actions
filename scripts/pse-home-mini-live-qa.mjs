import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const raw=process.env.ENV_FILE||'';
function origin(key) {
  const all=[...raw.matchAll(new RegExp('^\\s*(?:export\\s+)?'+key+'\\s*=\\s*(.*?)\\s*$','gm'))];
  if(all.length!==1)throw Error('Missing or duplicated '+key);
  const u=new URL(all[0][1].trim().replace(/^["']|["']$/g,''));
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Invalid origin');
  return u.origin;
}
const wp=origin('WC_URL'),front=origin('WC_URL_CLIENT');
if(front!=='https://pse.vn'||wp!=='https://admin.pse.vn')throw Error('Wrong PSE tenant');
const start='<!--PSE_HOME_NEWS_START_V1-->',end='<!--PSE_HOME_NEWS_END_V1-->';
const browser=await chromium.launch({headless:true});
try {
  const context=await browser.newContext();
  const page=await context.newPage();
  page.setDefaultTimeout(30000);
  async function getHtml(path){
    const r=await context.request.get(front+path+(path.includes('?')?'&':'?')+'pse_mini_qa='+Date.now(),
      {headers:{'Cache-Control':'no-store'}});
    if(!r.ok())throw Error('PSE public read status='+r.status()+' path='+path);
    return r.text();
  }
  function fragments(html){
    const i=html.indexOf(start),j=html.indexOf(end,i+start.length);
    if(i<0||j<i||html.indexOf(start,i+1)!==-1)throw Error('PSE SSG news markers invalid');
    return {section:html.slice(i,j+end.length),
      shell:html.slice(0,i)+'[[PSE_NEWS]]'+html.slice(j+end.length)};
  }
  const before=await Promise.all([getHtml('/'),getHtml('/trang-chu/')]);
  const pre=before.map(fragments);
  await page.goto(wp+'/wp-login.php',{waitUntil:'domcontentloaded'});
  await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
  await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
  await Promise.all([page.waitForURL(u=>u.pathname.includes('/wp-admin/')),
                     page.locator('#wp-submit').click()]);
  await page.goto(wp+'/wp-admin/admin.php?page=vcs-build-trigger',{waitUntil:'domcontentloaded'});
  const card=page.locator('[data-pse-home-mini-admin="true"]');
  await card.waitFor();
  const button=card.getByRole('button',{name:'Cập nhật trang chủ — Mini Build'});
  if(!await button.isEnabled())throw Error('PSE Home Mini admin button unavailable');
  const started=Date.now();
  await Promise.all([page.waitForURL(u=>u.searchParams.get('pse_home_mini')==='queued'),
                     button.click()]);
  let state='pending',durationMs=null;
  const deadline=Date.now()+5*60*1000;
  while(Date.now()<deadline){
    await page.reload({waitUntil:'domcontentloaded'});
    const current=page.locator('[data-pse-home-mini-admin="true"]');
    const label=(await current.locator('[data-pse-home-mini-status]').innerText()).trim();
    if(label.includes('thất bại'))throw Error('PSE Home Mini signed worker reported failure');
    if(await current.getAttribute('data-pse-home-mini-complete')==='true'){
      durationMs=Number(await current.getAttribute('data-pse-home-mini-duration-ms'));
      if(!Number.isFinite(durationMs)||durationMs<0)throw Error('Invalid signed PSE Mini duration');
      state='success';break;
    }
    await page.waitForTimeout(3000);
  }
  if(state!=='success')throw Error('PSE Mini auto-queue signed terminal result deadline exceeded');
  const indexReady=await page.locator('[data-pse-home-mini-admin="true"]')
    .getAttribute('data-pse-mini-selection-ready');
  if(indexReady!=='true')throw Error('PSE Mini completed without signed published selection registry');
  const after=await Promise.all([getHtml('/'),getHtml('/trang-chu/')]);
  const post=after.map(fragments);
  for(let i=0;i<2;i++){
    if(pre[i].shell!==post[i].shell)throw Error('Mini changed static shell outside bounded news section, alias='+i);
    if((post[i].section.match(/data-pse-mini-category-id="/g)||[]).length!==3)
      throw Error('Mini lost WordPress native category configuration');
  }
  if(post[0].section!==post[1].section)throw Error('Mini home aliases have different news output');
  const result={
    status:'success',duration_ms:durationMs,client_observed_ms:Date.now()-started,
    target:'https://pse.vn',aliases:2,selection_ready:true,
    changed:post[0].section!==pre[0].section,
    news_sha256:createHash('sha256').update(post[0].section).digest('hex'),
  };
  fs.writeFileSync('pse-home-mini-live-qa.json',JSON.stringify(result,null,2)+'\n');
  console.log('PSE_HOME_MINI_PRODUCTION_QA=PASS '+JSON.stringify(result));
} finally {
  await browser.close();
}
