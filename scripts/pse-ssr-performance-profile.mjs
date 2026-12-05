/**
 * PSE public SSR / WordPress REST performance profile.
 * GET-only, 20 sequential samples/route; curl phase breakdown includes network.
 * All hosts come exclusively from validated production ENV_FILE origins.
 */
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';

const lines=String(process.env.ENV_FILE||'').split(/\r?\n/).map(x=>x.trim());
function origin(key){
  const values=lines.filter(x=>x.startsWith(key+'='));
  if(values.length!==1)throw Error('Expected one '+key+' in ENV_FILE');
  const v=values[0].slice(key.length+1).trim().replace(/^['"]|['"]$/g,'');
  const u=new URL(v);
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.port||
     !['','/'].includes(u.pathname)||u.search||u.hash)throw Error('Invalid origin '+key);
  return u.origin;
}
const wp=origin('WC_URL'),site=origin('WC_URL_CLIENT');
if(wp===site)throw Error('Expected separate WordPress and frontend origins');
const mk=(base,path)=>new URL(path,base);

async function discoverCompanyParentOnlyPostsUrl(){
  const headers={'Accept':'application/json','User-Agent':'PSE-bounded-performance-profiler/1.0'};
  const [registryResponse,selectedResponse]=await Promise.all([
    fetch(mk(wp,'/wp-json/wp/v2/categories?per_page=100&page=1&hide_empty=false&_fields=id,name,slug,parent&pse_perf=1'),{headers,signal:AbortSignal.timeout(25000)}),
    fetch(mk(wp,'/wp-json/wp/v2/categories?slug=tin-cong-ty&_fields=id,name,slug,parent&pse_perf=1'),{headers,signal:AbortSignal.timeout(25000)})
  ]);
  if(!registryResponse.ok||!selectedResponse.ok)throw Error('Unable to discover company category filter');
  const registry=await registryResponse.json(), selectedRows=await selectedResponse.json();
  if(!Array.isArray(registry)||!Array.isArray(selectedRows)||selectedRows.length!==1)throw Error('Invalid company category discovery');
  const selected=selectedRows[0], parentId=Number(selected?.id);
  if(!Number.isSafeInteger(parentId)||parentId<=0||selected?.slug!=='tin-cong-ty')throw Error('Invalid company category identity');
  const visited=new Set([parentId]), descendants=[];
  let frontier=new Set([parentId]);
  while(frontier.size){
    const next=new Set();
    for(const row of registry){
      const id=Number(row?.id), parent=Number(row?.parent||0);
      if(Number.isSafeInteger(id)&&id>0&&frontier.has(parent)&&!visited.has(id)){
        visited.add(id);next.add(id);descendants.push(id);
      }
    }
    frontier=next;
  }
  const url=mk(wp,'/wp-json/wp/v2/posts');
  url.searchParams.set('_embed','wp:featuredmedia');
  url.searchParams.set('status','publish');
  url.searchParams.set('orderby','date');
  url.searchParams.set('order','desc');
  url.searchParams.set('per_page','12');
  url.searchParams.set('page','1');
  url.searchParams.set('categories',String(parentId));
  if(descendants.length)url.searchParams.set('categories_exclude',descendants.sort((a,b)=>a-b).join(','));
  url.searchParams.set('pse_perf','1');
  return url;
}
const companyParentOnlyPostsUrl=await discoverCompanyParentOnlyPostsUrl();

const endpoints=[
  ['WP minimal posts',mk(wp,'/wp-json/wp/v2/posts?status=publish&orderby=date&order=desc&per_page=12&page=1&_fields=id,slug,title,date&pse_perf=1'),true],
  ['WP full category posts',mk(wp,'/wp-json/wp/v2/posts?status=publish&orderby=date&order=desc&per_page=12&page=1&_embed=wp%3Afeaturedmedia&pse_category_slug=tin-tong-hop&pse_perf=1'),true],
  // Exact same query, with only the fields the Astro post mapper consumes.
  // Keep content for existing body-image/PDF fallback, _links for REST embedding,
  // and _embedded for featured media. This is a read-only comparison, not a release.
  ['WP full category posts projected',mk(wp,'/wp-json/wp/v2/posts?status=publish&orderby=date&order=desc&per_page=12&page=1&_embed=wp%3Afeaturedmedia&pse_category_slug=tin-tong-hop&pse_perf=1&_fields=id,slug,date,date_gmt,title,content,acf,yoast_head_json,categories_detail,pse_joomla_source_title,_links,_embedded'),true],
  // Measure the cost of native REST embedding separately; do not change public cards.
  ['WP full category posts without embed',mk(wp,'/wp-json/wp/v2/posts?status=publish&orderby=date&order=desc&per_page=12&page=1&pse_category_slug=tin-tong-hop&pse_perf=1'),true],
  ['WP category registry',mk(wp,'/wp-json/wp/v2/categories?per_page=100&page=1&hide_empty=false&_fields=id,name,slug,parent&pse_perf=1'),true],
  ['WP selected category',mk(wp,'/wp-json/wp/v2/categories?slug=tin-tong-hop&_fields=id,name,slug,parent,description,yoast_head_json&pse_perf=1'),true],
  ['WP company selected category',mk(wp,'/wp-json/wp/v2/categories?slug=tin-cong-ty&_fields=id,name,slug,parent,description,yoast_head_json&pse_perf=1'),true],
  ['WP company parent-only posts',companyParentOnlyPostsUrl,true],
  ['WP post search',mk(wp,'/wp-json/pse/v1/post-search?q=phu%20my&page=1&per_page=12&pse_perf=1'),true],
  ['WP related article',mk(wp,'/wp-json/custom/v1/related-posts-by-slug?slug=trao-tang-200-phan-qua-tet-cho-nguoi-ngheo&relate=true&pse_perf=1'),true],
  ['WP article critical',mk(wp,'/wp-json/custom/v1/related-posts-by-slug?slug=trao-tang-200-phan-qua-tet-cho-nguoi-ngheo&pse_perf=1'),true],
  ['WP article navigation',mk(wp,'/wp-json/custom/v1/related-posts-by-slug?slug=trao-tang-200-phan-qua-tet-cho-nguoi-ngheo&navigation=true&pse_perf=1'),true],
  ['Astro article SSR',mk(site,'/trao-tang-200-phan-qua-tet-cho-nguoi-ngheo'),false],
  ['Astro category SSR',mk(site,'/tin-tuc-su-kien/tin-tong-hop'),false],
  ['Astro company SSR',mk(site,'/tin-tuc-su-kien/tin-cong-ty'),false],
  ['Astro search SSR',mk(site,'/tim-kiem?q=phu%20my'),false],
];
const requestFile='.pse-ssr-performance-profile-request';
const requestLabel=existsSync(requestFile)
  ? readFileSync(requestFile,'utf8').split(/\r?\n/).find(x=>x.startsWith('PSE_PERF_ONLY='))?.slice(14)
  : '';
const onlyLabel=String(process.env.PSE_PERF_ONLY||requestLabel||'').trim();
const requestedLabels=onlyLabel?onlyLabel.split(',').map(x=>x.trim()):[];
const activeEndpoints=onlyLabel?endpoints.filter(([label])=>requestedLabels.includes(label)):endpoints;
if(onlyLabel && (activeEndpoints.length!==requestedLabels.length || requestedLabels.length===0))throw Error('Unknown or duplicate profiler endpoint label');
const count=20;
const samples=[];
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const numeric=(value)=>Number.isFinite(Number(value))?Math.round(Number(value)*1000):null;
function measure([label,url,wpApi],trial) {
  const args=['--silent','--show-error','--location','--proto','=https','--proto-redir','=https',
    '--connect-timeout','12','--max-time','25','--output','/dev/null',
    '--dump-header','-','--write-out','\nPSE_CURL_METRICS=%{json}\n',
    '--header','Accept: application/json, text/html;q=0.9',
    '--header','User-Agent: PSE-bounded-performance-profiler/1.0',
    String(url)];
  const start=Date.now();
  const res=spawnSync('curl',args,{encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  const match=(res.stdout||'').match(/PSE_CURL_METRICS=(\{[^\n]+\})/);
  let metrics={};
  try{if(match)metrics=JSON.parse(match[1])}catch{}
  const headers=(res.stdout||'').split('PSE_CURL_METRICS=')[0];
  const getHeader=(key)=>{
    const re=new RegExp('^'+key+':\\s*(.*)$','gim');
    const vals=[...headers.matchAll(re)];
    return vals.length?vals.at(-1)[1].trim():'';
  };
  const timing=getHeader('Server-Timing');
  const row={label,trial,status:Number(metrics.http_code||0),exit:res.status,
    ttfbMs:numeric(metrics.time_starttransfer),totalMs:numeric(metrics.time_total),
    dnsMs:numeric(metrics.time_namelookup),
    tcpMs:numeric((metrics.time_connect||0)-(metrics.time_namelookup||0)),
    tlsMs:numeric((metrics.time_appconnect||0)-(metrics.time_connect||0)),
    bytes:Math.round(Number(metrics.size_download||0)),
    serverTiming:timing,cacheControl:getHeader('Cache-Control'),age:getHeader('Age'),
    cacheStatus:getHeader('CF-Cache-Status')||getHeader('X-Cache'),wpApi,
    error:res.status===0?'':String(res.error?.name||res.stderr||'curl failed').slice(0,100),
    elapsedWallMs:Date.now()-start
  };
  // Never output URL, response body, credentials, or public site internals beyond safe timings.
  console.log('PSE_PERF_SAMPLE='+JSON.stringify(row));
  return row;
}
function percentile(values,p){
  const a=values.filter(Number.isFinite).sort((x,y)=>x-y);
  return a.length?a[Math.max(0,Math.ceil(p*a.length)-1)]:null;
}
for(const ep of activeEndpoints){
  for(let n=1;n<=count;n++){
    samples.push(measure(ep,n));
    await sleep(140);
  }
}
const summary=Object.fromEntries(activeEndpoints.map(([label,,wpApi])=>{
  const rows=samples.filter(s=>s.label===label);
  const successful=rows.filter(s=>s.status===200&&s.exit===0);
  const durations=successful.map(s=>s.ttfbMs);
  const phase=(key)=>successful.map(s=>s[key]);
  const parseDur=(metric)=>{
    const values=successful.map(s=>Number(s.serverTiming.match(new RegExp('(?:^|, )'+metric+';dur=([0-9.]+)'))?.[1]));
    return values.filter(Number.isFinite);
  };
  return [label,{count:rows.length,success:successful.length,
    ttfbP50Ms:percentile(durations,.50),ttfbP95Ms:percentile(durations,.95),
    ttfbMinMs:percentile(durations,0),ttfbMaxMs:percentile(durations,1),
    dnsP50Ms:percentile(phase('dnsMs'),.5),tcpP50Ms:percentile(phase('tcpMs'),.5),
    tlsP50Ms:percentile(phase('tlsMs'),.5),
    wpTimingSamples:successful.filter(s=>s.serverTiming.includes('wp_php;dur=')).length,
    wpBootstrapP50Ms:percentile(parseDur('wp_boot'),.5),
    wpBootPhasesP50Ms:Object.fromEntries(['wp_before_probe','wp_mu_tail','wp_plugins','wp_theme','wp_init','wp_loaded','wp_rest_init','wp_dispatch_gap'].map(key=>[key,percentile(parseDur(key),.5)])),
    wpCallbackP50Ms:percentile(parseDur('wp_callback'),.5),
    wpPHPp50Ms:percentile(parseDur('wp_php'),.5),
    wpPHPp95Ms:percentile(parseDur('wp_php'),.95),
    wpRestEncodeP50Ms:percentile(parseDur('wp_rest_encode'),.5),
    wpApi}];
}));
mkdirSync('artifacts/pse-ssr-performance',{recursive:true});
writeFileSync('artifacts/pse-ssr-performance/measurements.json',
  JSON.stringify({checkedAt:new Date().toISOString(),origin:'GitHub-hosted runner',samples,summary,
  caution:'curl each request uses a new connection. Network/TLS and hosting queue included in TTFB. wp_query_count is not SQL duration. Not a stress/load test.'},null,2)+'\n');
console.log('PSE_PERF_SUMMARY='+JSON.stringify(summary));
if(samples.some(s=>s.status!==200||s.exit!==0))process.exitCode=1;
if(activeEndpoints.some(([label,,wpApi])=>wpApi&&summary[label].wpTimingSamples<count)) {
  console.error('PSE_PERF_MISSING_SERVER_TIMING=1 (PHP release/proxy header needs investigation)');
  process.exitCode=1;
}

