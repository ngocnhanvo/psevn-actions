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
}finally{
  await browser.close();
}
