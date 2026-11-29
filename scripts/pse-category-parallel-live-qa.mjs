import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const lines=String(process.env.ENV_FILE||'').split(/\r?\n/).map(x=>x.trim());
function origin(key){
  const rows=lines.filter(x=>x.startsWith(key+'='));assert.equal(rows.length,1);
  const url=new URL(rows[0].slice(key.length+1).replace(/^['"]|['"]$/g,''));
  assert.equal(url.protocol,'https:');assert(!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&['','/'].includes(url.pathname));return url.origin;
}
const wp=origin('WC_URL'),site=origin('WC_URL_CLIENT');
const browser=await chromium.launch({headless:true});
const rows=[];mkdirSync('artifacts/pse-category-live',{recursive:true});
try{
  const context=await browser.newContext();
  const registryResponse=await context.request.get(wp+'/wp-json/wp/v2/categories?per_page=100&hide_empty=false&_fields=id,name,slug,parent',{timeout:25000});
  assert.equal(registryResponse.status(),200);assert.equal(registryResponse.headers()['x-wp-totalpages'],'1');
  const registry=await registryResponse.json();
  for(const [slug,pageNumber,search] of [['tin-tong-hop',1,''],['tin-tong-hop',2,''],['tin-tong-hop',1,'phu my'],['bao-cao-thuong-nien',2,''],['tin-cong-ty',1,'']]){
    const term=registry.find(t=>t.slug===slug);assert(term,'verified term '+slug);
    const params=new URLSearchParams({status:'publish',orderby:'date',order:'desc',per_page:'12',page:String(pageNumber),categories:String(term.id),_fields:'id,slug,title'});
    if(search)params.set('search',search);
    if(slug==='tin-cong-ty'){
      const ids=new Set([Number(term.id)]);let changed;
      do{changed=false;for(const t of registry)if(ids.has(Number(t.parent))&&!ids.has(Number(t.id))){ids.add(Number(t.id));changed=true;}}while(changed);
      ids.delete(Number(term.id));if(ids.size)params.set('categories_exclude',[...ids].join(','));
    }
    const response=await context.request.get(wp+'/wp-json/wp/v2/posts?'+params,{timeout:25000});assert.equal(response.status(),200);
    const expected=await response.json();
    const path='/tin-tuc-su-kien/'+slug+(pageNumber>1?'/'+pageNumber:'');
    for(const width of [1440,390]){
      const page=await context.newPage({viewport:{width,height:900}});
      try{
        const loaded=await page.goto(site+path+(search?'?q='+encodeURIComponent(search):''),{waitUntil:'domcontentloaded',timeout:45000});assert.equal(loaded.status(),200);
        const actual=await page.evaluate(()=>({
          slugs:[...document.querySelectorAll('#posts-grid h2')].map(h=>new URL(h.closest('a').href).pathname.replace(/^\/+|\/+$/g,'')),
          h1:document.querySelector('#main-content h1')?.textContent?.trim(),
          canonical:document.querySelector('link[rel="canonical"]')?.href,
          pages:[...document.querySelectorAll('nav[aria-label="Phân trang"] a[href]')].map(a=>a.href),
          lang:document.documentElement.lang,overflow:document.documentElement.scrollWidth>window.innerWidth+1,
        }));
        assert.deepEqual(actual.slugs,expected.map(p=>p.slug),'public ordered Post identities '+path);
        const termName=await page.evaluate(name=>{const e=document.createElement('textarea');e.innerHTML=name;return e.value;},term.name);
        assert.equal(actual.h1,termName);assert.equal(actual.canonical,site+path);assert.equal(actual.lang,'vi');assert.equal(actual.overflow,false);
        for(const href of actual.pages){const url=new URL(href);assert(url.pathname.startsWith('/tin-tuc-su-kien/'+slug));if(search)assert.equal(url.searchParams.get('q'),search);}
        if(slug==='tin-tong-hop'&&pageNumber===1&&!search)await page.screenshot({path:'artifacts/pse-category-live/category-'+width+'.png',fullPage:true});
        const row={slug,page:pageNumber,search:!!search,width,items:actual.slugs.length,total:response.headers()['x-wp-total'],pass:true};rows.push(row);console.log('PSE_CATEGORY_LIVE_QA='+JSON.stringify(row));
      }finally{await page.close();}
    }
  }
  const old=await context.request.get(site+'/tin-tuc-su-kien?cat=tin-tong-hop&q=phu%20my',{maxRedirects:0,timeout:25000});
  assert.equal(old.status(),301);const dest=new URL(old.headers().location);assert.equal(dest.pathname,'/tin-tuc-su-kien/tin-tong-hop');assert.equal(dest.searchParams.get('q'),'phu my');
  const missing=await context.request.get(site+'/tin-tuc-su-kien/pse-missing-category-regression',{maxRedirects:0,timeout:25000});assert.equal(missing.status(),404);
  console.log('PSE_CATEGORY_PARALLEL_BROWSER=PASS views='+rows.length+' redirect=301 missing=404 NO_CMS_WRITES=PASS');
}finally{writeFileSync('artifacts/pse-category-live/results.json',JSON.stringify({checkedAt:new Date().toISOString(),rows},null,2)+'\n');await browser.close();}
