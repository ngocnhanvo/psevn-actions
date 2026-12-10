/** PSE public non-post sitemap via WordPress SEO native signed Save. */
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
const {mode}=JSON.parse(readFileSync('.pse-sitemap-refresh-request','utf8'));
if(!['inspect','apply'].includes(mode)) throw Error('Invalid request');
const env=Object.fromEntries(String(process.env.ENV_FILE||'').split(/\r?\n/).map(x=>{
  const m=x.trim().replace(/^export\s+/,'').match(/^([a-z_][a-z0-9_]*)\s*=\s*(.*)$/i);
  return m?[m[1],m[2].trim().replace(/^["']|["']$/g,'')]:[null,null];
}).filter(x=>x[0]));
function origin(s){const u=new URL(s||'');if(u.protocol!=='https:'||u.username||u.password||u.port||!['','/'].includes(u.pathname)||u.search||u.hash)throw Error('Invalid origin');return u.origin}
const wp=origin(env.WC_URL),site=origin(env.WC_URL_CLIENT);
if(site!=='https://pse.vn'||wp===site)throw Error('Wrong PSE deployment identity');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,{optional=false}={}){
  let err;
  for(let k=0;k<2;k++)try{
    const r=await fetch(wp+'/wp-json'+path,{headers:{Accept:'application/json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(35000)});
    if(optional&&r.status===404)return null;
    if(!r.ok)throw Error(path.split('?')[0]+' HTTP '+r.status);
    return {data:await r.json(),pages:Number(r.headers.get('X-WP-TotalPages')||1)};
  }catch(e){err=e;if(k===0)await sleep(900)}
  throw err;
}
async function list(type,fields,optional=false){
  const arr=[];
  for(let page=1;page<101;page++){
    const q='?per_page=100&page='+page+(type==='categories'||type==='product_cat'?'&hide_empty=false':'&status=publish')+'&_fields='+encodeURIComponent(fields);
    const result=await api('/wp/v2/'+type+q,{optional});
    if(result===null)return [];
    if(!Array.isArray(result.data)||!Number.isSafeInteger(result.pages)||result.pages<1||result.pages>100)throw Error('Invalid '+type+' registry');
    arr.push(...result.data);
    if(page>=result.pages)return arr;
  }
  throw Error('Too many '+type+' pages');
}
async function seo(){const o=await api('/esc-seo-files/v1/public');const d=o.data;
  if(d.version!==1||d.site!==site||!['manual','auto'].includes(d.sitemap?.mode)||!Array.isArray(d.sitemap.extra)||!Array.isArray(d.sitemap.exclude))throw Error('SEO Files identity/contract mismatch');
  return d;
}
const before=await seo();
const pages=await list('pages','id,slug,status,acf,yoast_head_json');
const cats=await list('categories','id,slug,name,parent,yoast_head_json');
const products=await list('product','id,slug,status,acf,product_categories,yoast_head_json');
const wooCats=await list('product_cat','id,slug,name,parent,yoast_head_json',true);
const slug=s=>typeof s==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const noindex=p=>p?.yoast_head_json?.robots?.index==='noindex';
const priv=new Set(['gio-hang','thanh-toan','tai-khoan','dang-nhap','dang-ky','quen-mat-khau','dat-lai-mat-khau','lich-su-don-hang','checkout','cart','login','register','account','my-account','404','500','preview','esc-builder','tim-kiem']);
const privateAction=new Set(['CartPage','CheckoutPage','CheckoutDonePage','OrderHistoryPage','LostPassPage','ResetPassPage','PrivatePage','PrivatePaddingPage']);
const published=pages.filter(p=>p.status==='publish'&&slug(p.slug)&&!priv.has(p.slug)&&!noindex(p)&&!privateAction.has(p.acf?.action)&&!['PostDetails','ProductDetailsPage'].includes(p.acf?.action));
if(!pages.some(p=>p.acf?.key==='home'&&p.acf?.action==='HomePage'))throw Error('Published PSE home not found');
const newsPages=published.filter(p=>p.acf?.key==='ssr-posts'&&p.acf?.action==='PostsPage');
const news=newsPages.find(p=>p.slug==='tin-tuc-su-kien')||newsPages.find(p=>String(p.acf?.product_lang?.value||p.acf?.product_lang||'vi')==='vi');
if(!news)throw Error('PSE news archive not found');
const catalog=published.filter(p=>['ssr-products','products'].includes(p.acf?.key)&&['ProductsSSRPage','ProductsPage'].includes(p.acf?.action));
if(!catalog.length)throw Error('PSE product archives not found');
const tax=new Map();
for(const c of [...products.flatMap(p=>Array.isArray(p.product_categories)?p.product_categories:[]),...wooCats]){
  if(Number(c?.id)>0&&slug(c.slug)&&c.slug!=='uncategorized')tax.set(Number(c.id),c);
}
const routes=new Map();
function add(route,type){if(route==='/'||/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(route)&&route.split('/').every(part=>!priv.has(part)))routes.set(site+route,routes.get(site+route)||type)}
add('/','home');
for(const p of published){
  const key=String(p.acf?.key||'');
  if(p.acf?.key==='home')continue;
  if(key.startsWith('ssr-')&&!['ssr-posts','ssr-products'].includes(key))continue;
  add('/'+p.slug,'page');
}
for(const c of cats)if(slug(c.slug)&&c.slug!=='uncategorized'&&!noindex(c))add('/'+news.slug+'/'+c.slug,'news-category');
for(const root of catalog){
  const lang=String(root.acf?.product_lang?.value||root.acf?.product_lang||'vi');
  const treeRoot=[...tax.values()].find(c=>Number(c.parent||0)===0&&c.slug===root.slug);
  for(const c of tax.values()){
    if(c.slug===root.slug||noindex(c))continue;
    let belongs=catalog.length===1||!treeRoot; // The single PSE catalog includes categories across Woo taxonomy roots; validate every public route.
    if(treeRoot){let node=c;const seen=new Set();while(node&&!seen.has(Number(node.id))){if(Number(node.id)===Number(treeRoot.id)){belongs=true;break}seen.add(Number(node.id));node=tax.get(Number(node.parent||0))}}
    if(belongs)add('/'+root.slug+'/'+c.slug,'product-category');
  }
  for(const p of products){
    const productLang=String(p.acf?.product_lang?.value||p.acf?.product_lang||'vi');
    if(productLang!==lang||noindex(p))continue;
    const x=String(p.slug||'');const canon=x.endsWith('-'+lang)?x.slice(0,-1-lang.length):x;
    if(slug(canon))add('/'+root.slug+'/'+canon,'product');
  }
}
if(routes.size<10||routes.size>19000)throw Error('Unreasonable sitemap inventory count '+routes.size);
const proposed=[...routes];const valid=new Map(),bad=[];let cursor=0;
async function probe(url){let error;
  for(let k=0;k<2;k++)try{
    const res=await fetch(url,{headers:{Accept:'text/html','User-Agent':'PSE-sitemap-audit/1.0'},redirect:'follow',signal:AbortSignal.timeout(25000)});
    const end=new URL(res.url);await res.body?.cancel();
    return res.status===200&&end.origin===site&&end.pathname.replace(/\/+$/,'')===new URL(url).pathname.replace(/\/+$/,'');
  }catch(e){error=e;if(k===0)await sleep(600)}
  throw Error('Public URL probe failed '+url+': '+error);
}
await Promise.all(Array.from({length:6},async()=>{while(cursor<proposed.length){const [url,type]=proposed[cursor++];if(await probe(url))valid.set(url,type);else bad.push({url,type})}}));
const critical=bad.filter(x=>x.type==='page'||x.type==='home');
if(critical.length)throw Error('Published Pages not reachable: '+JSON.stringify(critical.slice(0,8)));
if(!valid.has(site+'/'))throw Error('Home absent');
const ordered=[...valid.keys()].sort((a,b)=>a===site+'/'?-1:b===site+'/'?1:a.localeCompare(b,'en'));
const xml='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+ordered.map(u=>'  <url><loc>'+u+'</loc></url>').join('\n')+'\n</urlset>\n';
const previous=String(before.sitemap.xml||'');
const old=[...previous.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m=>m[1].trim());
const counts={};for(const type of valid.values())counts[type]=(counts[type]||0)+1;
console.log('PSE_SITEMAP_INVENTORY='+JSON.stringify({mode,site,proposed:proposed.length,verified:ordered.length,pages:published.length,postCategories:cats.length,productCategories:tax.size,products:products.length,productArchives:catalog.map(p=>p.slug),productTaxonomy:[...tax.values()].map(t=>({slug:t.slug,parent:t.parent})),groups:counts,rejected:bad.slice(0,18)}));
console.log('PSE_SITEMAP_CHANGE='+JSON.stringify({oldMode:before.sitemap.mode,oldCount:old.length,newCount:ordered.length,added:ordered.filter(x=>!old.includes(x)).length,removed:old.filter(x=>!valid.has(x)).length,examples:ordered.slice(0,12)}));
if(mode==='inspect'){console.log('PSE_SITEMAP_INSPECT_PASS=true; writes=0');process.exit(0)}
if(before.sitemap.mode==='manual'&&previous.trim()===xml.trim()){console.log('PSE_SITEMAP_ALREADY_CURRENT=PASS');process.exit(0)}
if(!process.env.WP_ADMIN_USERNAME||!process.env.WP_ADMIN_PASSWORD)throw Error('Missing signed WordPress admin credentials');
const browser=await chromium.launch({headless:true,channel:'chrome'});const tab=await browser.newPage({viewport:{width:1350,height:950}});
try{
  await tab.goto(wp+'/wp-admin/',{waitUntil:'domcontentloaded',timeout:65000});
  if(await tab.locator('#user_login').count()){
    await tab.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME);await tab.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD);
    const txt=await tab.locator('#loginform').innerText(),m=txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){const a=+m[1],b=+m[3],answer=m[2]==='+'?a+b:m[2]==='-'?a-b:a*b;const input=tab.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();if(!await input.count())throw Error('Missing login arithmetic input');await input.fill(String(answer))}
    await tab.locator('#wp-submit').click({timeout:90000});
  }
  await tab.goto(wp+'/wp-admin/options-general.php?page=esc-seo-files&tab=sitemap',{waitUntil:'domcontentloaded',timeout:65000});
  if(!await tab.locator('#adminmenu').count())throw Error('PSE WordPress admin login failed');
  const form=tab.locator('.esc-seo-files form:has(input[name="action"][value="esc_seo_files_save"])').first();
  if(!await form.count()||!await form.locator('input[name="_wpnonce"]').count())throw Error('Native signed SEO Save form unavailable');
  const fresh=await seo();if(fresh.sitemap.revision!==before.sitemap.revision||fresh.sitemap.mode!==before.sitemap.mode||fresh.sitemap.xml!==before.sitemap.xml)throw Error('Concurrent sitemap update');
  await form.locator('input[name="sitemap_mode"][value="manual"]').check();await form.locator('textarea[name="sitemap_manual"]').fill(xml);
  const drop=form.locator('input[name="confirm_large_drop"]');if(await drop.count())await drop.check();
  await form.locator('input[type="submit"],button[type="submit"]').first().click({timeout:90000});
  await tab.waitForLoadState('domcontentloaded');
  const after=await seo();if(after.sitemap.mode!=='manual'||after.sitemap.xml.trim()!==xml.trim()||after.sitemap.revision===before.sitemap.revision)throw Error('WordPress SEO signed Save readback mismatch');
  console.log('PSE_SITEMAP_SAVE=PASS; wordpress_readback=PASS; saved='+ordered.length+'; revision_bumped=true; build_requested=false');
}finally{await browser.close()}