import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const raw=process.env.ENV_FILE||'';
function origin(key) {
  const all=[...raw.matchAll(new RegExp('^\\s*(?:export\\s+)?'+key+'\\s*=\\s*(.*?)\\s*$','gm'))];
  if(all.length!==1)throw Error('Missing or duplicated '+key);
  const u=new URL(all[0][1].trim().replace(/^["']|["']$/g,''));
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password||
      u.pathname!=='/'||u.search||u.hash)throw Error('Invalid origin');
  return u.origin;
}
const wp=origin('WC_URL'), front=origin('WC_URL_CLIENT');
if(wp!=='https://admin.pse.vn'||front!=='https://pse.vn')throw Error('Incorrect PSE tenant');
const browser=await chromium.launch({headless:true});
const start='<!--PSE_HOME_NEWS_START_V1-->';
const end='<!--PSE_HOME_NEWS_END_V1-->';
try {
  const context=await browser.newContext();
  const page=await context.newPage();
  page.setDefaultTimeout(30000);
  async function fetchPublic(path){
    const res=await context.request.get(front+path+(path.includes('?')?'&':'?')+
      'pse_product_mini_qa='+Date.now(),{headers:{'Cache-Control':'no-store'}});
    if(!res.ok())throw Error('PSE public HTTP '+res.status()+' '+path);
    return res.text();
  }
  function newsFragment(html){
    const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
    if(a<0||b<=a)throw Error('PSE news baseline markers missing');
    return html.slice(a,b+end.length);
  }
  const beforeNews=newsFragment(await fetchPublic('/'));
  const beforeCatalog=await fetchPublic('/san-pham');
  if(!beforeCatalog.includes('pse-product-showcase')) {
    throw Error('PSE public SSR product catalog baseline missing');
  }
  await page.goto(wp+'/wp-login.php',{waitUntil:'domcontentloaded'});
  await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
  await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
  await Promise.all([
    page.waitForURL(u=>u.pathname.includes('/wp-admin/')),
    page.locator('#wp-submit').click(),
  ]);
  await page.goto(wp+'/wp-admin/admin.php?page=vcs-build-trigger',
                  {waitUntil:'domcontentloaded'});
  const card=page.locator('[data-pse-product-mini-admin="true"]');
  await card.waitFor();
  const button=card.getByRole('button',{name:'Cập nhật dữ liệu sản phẩm — Mini Build'});
  if(!await button.isEnabled())throw Error('PSE Product Mini admin button unavailable');
  const started=Date.now();
  await Promise.all([
    page.waitForURL(u=>u.searchParams.get('pse_product_mini')==='queued'),
    button.click(),
  ]);
  let durationMs=null;
  const deadline=Date.now()+6*60*1000;
  while(Date.now()<deadline){
    await page.reload({waitUntil:'domcontentloaded'});
    const current=page.locator('[data-pse-product-mini-admin="true"]');
    const status=await current.getAttribute('data-pse-product-mini-status');
    if(status==='failure')throw Error('Signed Product Mini worker returned failure');
    if(await current.getAttribute('data-pse-product-mini-complete')==='true'
        && status==='success') {
      durationMs=Number(await current.getAttribute('data-pse-product-mini-duration-ms'));
      if(!Number.isFinite(durationMs) || durationMs<=0)throw Error('Invalid signed Product Mini duration');
      break;
    }
    await page.waitForTimeout(3000);
  }
  if(durationMs===null)throw Error('Signed Product Mini completion timed out');
  const afterCatalog=await fetchPublic('/san-pham');
  const afterNews=newsFragment(await fetchPublic('/'));
  if(!afterCatalog.includes('pse-product-showcase')) {
    throw Error('Product Mini removed the published SSR catalog');
  }
  if(afterNews!==beforeNews)throw Error('Product Mini modified unrelated SSG news HTML');
  const result={
    status:'success',target:front,mode:'product-mini',duration_ms:durationMs,
    client_observed_ms:Date.now()-started,news_unchanged:true,
    catalog_visible:true,
    catalog_sha256:createHash('sha256').update(afterCatalog).digest('hex'),
  };
  fs.writeFileSync('pse-product-mini-live-qa.json',JSON.stringify(result,null,2)+'\n');
  console.log('PSE_PRODUCT_MINI_PRODUCTION_QA=PASS '+JSON.stringify(result));
} finally {await browser.close();}
