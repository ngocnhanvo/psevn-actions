#!/usr/bin/env node
// PSE SSG Home Mini public artifact parity check. No credentials or writes.
const origin='https://pse.vn';
const endpoints=['/','/trang-chu/'];
const start='<!--PSE_HOME_NEWS_START_V1-->';
const end='<!--PSE_HOME_NEWS_END_V1-->';
const parts=[];
for (const route of endpoints) {
  const url=origin+route+'?pse_home_mini_qa='+Date.now();
  const response=await fetch(url,{headers:{Accept:'text/html','Cache-Control':'no-store'},signal:AbortSignal.timeout(20000)});
  if (!response.ok || !(response.headers.get('content-type')||'').includes('text/html')) {
    throw Error('PSE_HOME_BASELINE_BAD_HTTP route='+route+' status='+response.status);
  }
  const html=await response.text();
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  if(a<0||b<a||html.indexOf(start,a+1)!==-1||html.indexOf(end,b+1)!==-1){
    throw Error('PSE_HOME_BASELINE_MISSING_NEWS_FRAGMENT route='+route);
  }
  const fragment=html.slice(a,b+end.length);
  const panels=[...fragment.matchAll(/data-pse-mini-category-id="([0-9]+)"/g)];
  if(panels.length!==3 || panels.some(x=>Number(x[1])<1) ||
     !fragment.includes('role="tablist"') || !fragment.includes('pse-news__featured')){
    throw Error('PSE_HOME_BASELINE_INVALID_LANES route='+route);
  }
  parts.push(fragment);
  console.log('PSE_HOME_BASELINE_ROUTE=PASS route='+route+' bytes='+Buffer.byteLength(html)+' lanes=3');
}
if(parts[0]!==parts[1])throw Error('PSE_HOME_BASELINE_ALIAS_NEWS_MISMATCH');
console.log('PSE_SSG_HOME_MINI_BASELINE=PASS aliases=2 locale=vi');
