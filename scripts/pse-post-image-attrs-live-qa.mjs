import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const marker=(await readFile('.pse-post-image-attrs-live-qa-request','utf8')).trim();
const event=JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,'utf8'));
if(marker!=='MODE=READONLY\nPOLICY=pse-post-image-attrs-v1' ||
   String(event.head_commit?.message||'').split('\n')[0]!=='test(pse): verify live Post image loading policy'){
  throw Error('Missing exact read-only authorization');
}
const lines=String(process.env.ENV_FILE||'').split(/\r?\n/).map(x=>x.trim().replace(/^export\s+/,''));
const values=lines.filter(x=>x.startsWith('WC_URL_CLIENT='));
if(values.length!==1) throw Error('Unique frontend origin missing');
const site=new URL(values[0].slice(14).replace(/^['"]|['"]$/g,''));
if(site.protocol!=='https:'||site.hostname!=='pse.vn'||site.port||site.username||site.password) throw Error('Unapproved frontend');

const cases=[
  {
    slug:'chi-doan-pvfcco-se-va-pvfcco-sbd-phoi-hop-voi-doan-phuong-24-quan-binh-thanh-to-chuc-chuong-trinh-don-xuan-vui',
    first:'protected'
  },
  {
    slug:'tang-10-dat-giai-nhat-pvfcco-se-voi-chien-dich-xanh-sach-dep-nam-2012',
    first:'lazy'
  },
  {
    slug:'phu-my-dong-nam-bo-mot-ngay-thu-bay-day-y-nghia',
    first:'any'
  }
];

const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}});
try{
  for(const item of cases){
    const response=await page.goto(site.origin+'/'+item.slug,{waitUntil:'domcontentloaded',timeout:60000});
    if(response?.status()!==200) throw Error('Article HTTP '+response?.status()+' '+item.slug);
    const images=await page.locator('#article-content img').evaluateAll(nodes=>nodes.map(img=>({
      src:img.getAttribute('src')||'',
      srcset:img.getAttribute('srcset')||'',
      sizes:img.getAttribute('sizes')||'',
      loading:img.getAttribute('loading')||'',
      width:img.getAttribute('width')||'',
      alt:img.getAttribute('alt')||''
    }))).then(items=>items.filter(x=>(x.src.includes('/api/images/')||x.src.includes('/wp-content/uploads/')) &&
      !/^(?:pdf|pdf icon|icon pdf|biểu tượng pdf)$/i.test(x.alt) &&
      !(Number.parseInt(x.width,10)>0&&Number.parseInt(x.width,10)<=96)));
    if(images.length<1) throw Error('No eligible article images '+item.slug);
    if(images.some(x=>!x.sizes)) throw Error('Missing sizes '+item.slug);
    if(images.some(x=>!x.srcset)) throw Error('Missing srcset '+item.slug);
    if(images.some(x=>!x.srcset.includes('/api/images/'))) throw Error('Unexpected srcset origin '+item.slug);
    if(item.first==='protected' && images[0].loading==='lazy') throw Error('Near-top first image was lazied '+item.slug);
    if(item.first==='lazy' && images[0].loading!=='lazy') throw Error('Below-fold first image is not lazy '+item.slug);
    if(item.first!=='any' && images.slice(1).some(x=>x.loading!=='lazy')) throw Error('Later article image is not lazy '+item.slug);
    console.log('PSE_POST_IMAGE_POLICY_LIVE_PASS='+JSON.stringify({
      slug:item.slug,firstPolicy:item.first,firstLoading:images[0].loading||'',images:images.length,
      firstSizes:images[0].sizes,firstSrcset:images[0].srcset
    }));
  }
  console.log('PSE_POST_IMAGE_POLICY_LIVE_QA=PASS');

  // Delay only image proxy requests on the exact reported article so we can
  // observe the pre-load skeleton state, then prove it settles after load.
  const skeletonPage=await browser.newPage({viewport:{width:1280,height:900}});
  await skeletonPage.route('**/api/images/**',async route=>{
    await new Promise(resolve=>setTimeout(resolve,1800));
    await route.continue();
  });
  const skeletonSlug='phu-my-dong-nam-bo-mot-ngay-thu-bay-day-y-nghia';
  const skeletonResponse=await skeletonPage.goto(site.origin+'/'+skeletonSlug,{
    waitUntil:'domcontentloaded',timeout:60000
  });
  if(skeletonResponse?.status()!==200) throw Error('Skeleton article HTTP '+skeletonResponse?.status());

  const firstSkeleton=skeletonPage.locator('#article-content img.pse-article-image-skeleton').first();
  if(await firstSkeleton.count()!==1) throw Error('Skeleton image marker missing '+skeletonSlug);
  const before=await firstSkeleton.evaluate(img=>{
    const style=getComputedStyle(img);
    const parent=img.parentElement;
    const parentStyle=parent?getComputedStyle(parent):null;
    const rect=img.getBoundingClientRect();
    return {
      loaded:img.classList.contains('is-loaded'),
      error:img.classList.contains('is-error'),
      animationName:style.animationName,
      backgroundImage:style.backgroundImage,
      backgroundPosition:style.backgroundPosition,
      width:img.getAttribute('width')||'',
      height:img.getAttribute('height')||'',
      className:img.className,
      inlineStyle:img.getAttribute('style')||'',
      float:style.float,
      parentTextAlign:parentStyle?.textAlign||'',
      boxWidth:rect.width,
      boxHeight:rect.height,
      left:rect.left,
      right:rect.right,
      center:(rect.left+rect.right)/2
    };
  });
  if(before.loaded||before.error) throw Error('Skeleton settled before delayed image request');
  if(!before.animationName.includes('pse-article-image-shimmer')) throw Error('Skeleton shimmer missing before load');
  if(!before.backgroundImage.includes('linear-gradient')) throw Error('Skeleton background missing before load');
  if(before.boxWidth<=0||before.boxHeight<=0) throw Error('Skeleton has no visible reserved box before load');
  if(before.boxWidth>961) throw Error('Skeleton placeholder is too wide before load');
  if(before.boxHeight<150||before.boxHeight>321) throw Error('Skeleton placeholder height outside compact bounds');

  await skeletonPage.waitForTimeout(350);
  const movingPosition=await firstSkeleton.evaluate(img=>getComputedStyle(img).backgroundPosition);
  if(movingPosition===before.backgroundPosition) throw Error('Skeleton shimmer position did not move');

  await skeletonPage.waitForFunction(()=>{
    const img=document.querySelector('#article-content img.pse-article-image-skeleton');
    return img instanceof HTMLImageElement && img.classList.contains('is-loaded');
  },null,{timeout:30000});
  const after=await firstSkeleton.evaluate(img=>{
    const style=getComputedStyle(img);
    const rect=img.getBoundingClientRect();
    return {
      loaded:img.classList.contains('is-loaded'),
      error:img.classList.contains('is-error'),
      animationName:style.animationName,
      backgroundImage:style.backgroundImage,
      boxWidth:rect.width,
      boxHeight:rect.height,
      left:rect.left,
      right:rect.right,
      center:(rect.left+rect.right)/2
    };
  });
  if(!after.loaded||after.error) throw Error('Skeleton did not settle as loaded');
  if(after.animationName!=='none') throw Error('Skeleton animation still running after load');
  if(after.backgroundImage!=='none') throw Error('Skeleton background still present after load');

  const classes=String(before.className||'').split(/\s+/);
  const parentAlign=String(before.parentTextAlign||'').toLowerCase();
  const floatValue=String(before.float||'').toLowerCase();
  const alignment=
    classes.includes('aligncenter')||parentAlign==='center' ? 'center' :
    classes.includes('alignright')||floatValue==='right'||parentAlign==='right'||parentAlign==='end' ? 'right' :
    'left';
  const anchorBefore=before[alignment];
  const anchorAfter=after[alignment];
  if(Math.abs(anchorBefore-anchorAfter)>3){
    throw Error('Skeleton alignment differs from loaded image: '+alignment+' '+anchorBefore+' vs '+anchorAfter);
  }
  console.log('PSE_POST_IMAGE_SKELETON_LIVE_PASS='+JSON.stringify({
    slug:skeletonSlug,alignment,before,after
  }));
  await skeletonPage.close();
}finally{
  await browser.close();
}
