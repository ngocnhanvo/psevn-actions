/**
 * Production PSE SSR performance comparison across static, post, product and search.
 * GET-only, sequential, two samples; never invokes admin, writes or build.
 */
import {mkdirSync,writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';

const entries = String(process.env.ENV_FILE||'').split(/\r?\n/).map(s=>s.trim())
  .filter(s=>/^(WC_URL|WC_URL_CLIENT)=/.test(s));
function origin(key){
  const matches=entries.filter(s=>s.startsWith(key+'='));
  if(matches.length!==1)throw Error('Expected one configured '+key);
  const raw=matches[0].slice(key.length+1).trim().replace(/^['"]|['"]$/g,'');
  const u=new URL(raw);
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.port||
    !['','/'].includes(u.pathname)||u.search||u.hash)throw Error('Invalid origin '+key);
  return u.origin;
}
const site=origin('WC_URL_CLIENT'),wp=origin('WC_URL');
if(site===wp)throw Error('Public frontend and WordPress must be different');
const endpoints=[
  ['Static homepage',new URL('/',site)],
  ['SSR news all',new URL('/tin-tuc-su-kien',site)],
  ['SSR news category',new URL('/tin-tuc-su-kien/tin-cong-ty/tin-tong-hop',site)],
  ['SSR article verified',new URL('/trao-tang-200-phan-qua-tet-cho-nguoi-ngheo',site)],
  ['SSR product listing',new URL('/san-pham',site)],
  ['SSR product category',new URL('/san-pham/huu-co-phu-my',site)],
  ['SSR search',new URL('/tim-kiem?q=phu%20my',site)],
  ['WP post search',new URL('/wp-json/pse/v1/post-search?q=phu%20my&page=1&per_page=12',wp)],
  ['WP selected taxonomy SEO',new URL('/wp-json/wp/v2/categories?slug=tin-tong-hop&_fields=id,name,slug,parent,description,yoast_head_json',wp)],
  ['WP article with related',new URL('/wp-json/custom/v1/related-posts-by-slug?slug=trao-tang-200-phan-qua-tet-cho-nguoi-ngheo&relate=true',wp)],
];
async function sample(label,url,trial){
  const start=performance.now();
  try{
    const response=await fetch(url,{signal:AbortSignal.timeout(25000),redirect:'follow',headers:{
      Accept:'text/html,application/json;q=0.9',
      'User-Agent':'PSE-SSR-performance-readonly/1.0'
    }});
    const header=performance.now(),buffer=await response.arrayBuffer(),end=performance.now();
    const record={label,trial,status:response.status,ttfbMs:Math.round(header-start),
      totalMs:Math.round(end-start),bytes:buffer.byteLength,
      cacheControl:response.headers.get('cache-control')||'',
      age:response.headers.get('age')||'',
      serverTiming:response.headers.get('server-timing')||'',
      contentType:(response.headers.get('content-type')||'').split(';')[0]};
    console.log('PSE_SSR_EXPANDED_SAMPLE='+JSON.stringify(record));
    return record;
  }catch(err){
    const record={label,trial,error:err instanceof Error?err.name+':'+err.message.slice(0,100):String(err),
      elapsedMs:Math.round(performance.now()-start)};
    console.log('PSE_SSR_EXPANDED_SAMPLE='+JSON.stringify(record));
    return record;
  }
}
const results=[];
for(const [label,url] of endpoints)
  for(let trial=1;trial<=2;trial++)
    results.push(await sample(label,url,trial));
const byRoute=Object.fromEntries([...new Set(results.map(x=>x.label))].map(label=>{
  const observed=results.filter(x=>x.label===label&&typeof x.ttfbMs==='number');
  return [label,{statuses:observed.map(x=>x.status),
    ttfbMs:observed.map(x=>x.ttfbMs),totalMs:observed.map(x=>x.totalMs)}];
}));
const report={measuredAt:new Date().toISOString(),source:'GitHub-hosted runner to configured production origins',
  mode:'GET-only, bounded sequential',results,byRoute,
  notes:['TTFB includes network and service time; does not isolate PHP/MySQL SQL execution',
    'HTTP 200 means route accessible, not HTML/canonical parity verified',
    'No cache-busting, no WordPress write, no Astro rebuild']};
mkdirSync('artifacts/pse-ssr-expanded',{recursive:true});
writeFileSync('artifacts/pse-ssr-expanded/report.json',JSON.stringify(report,null,2)+'\n');
console.log('PSE_SSR_EXPANDED_REPORT='+JSON.stringify({count:results.length,byRoute}));
