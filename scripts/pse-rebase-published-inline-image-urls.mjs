import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
if(process.env.GITHUB_REPOSITORY!=='ngocnhanvo/psevn-actions'||process.env.GITHUB_REF!=='refs/heads/main')throw Error('Wrong repo/ref');
if(!process.env.WP_ADMIN_USERNAME||!process.env.WP_ADMIN_PASSWORD)throw Error('WordPress credentials unavailable');
const wc=String(process.env.ENV_FILE||'').split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/,'')).filter(s=>s.startsWith('WC_URL='));
if(wc.length!==1)throw Error('Unique WC_URL missing');
const origin=new URL(wc[0].slice(7).replace(/^['"]|['"]$/g,''));
if(origin.protocol!=='https:'||!['admin-pse.webnvn.com','admin.pse.vn'].includes(origin.hostname)||origin.port||origin.username||origin.password||origin.search||origin.hash||!['','/'].includes(origin.pathname))throw Error('Unapproved PSE WordPress origin');
const old='https://admin-pse.webnvn.com/';
const upload=old+'wp-content/uploads/';
const dest='/wp-content/uploads/';
const report={schema:'pse-published-inline-uploads-rebase-v1',origin:origin.hostname,startedAt:new Date().toISOString(),status:'STARTED',changed:[],skipped:0,matchedReferences:0,backupCount:0,verified:0,failed:null};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1366,height:900}});
let nonce='';
async function api(route,method='GET',body){
 return page.evaluate(async ({route,method,body,nonce})=>{
  const r=await fetch(route,{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','X-WP-Nonce':nonce,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return{status:r.status,headers:{total:r.headers.get('x-wp-total'),pages:r.headers.get('x-wp-totalpages')},data:await r.json().catch(()=>null)};
 },{route,method,body,nonce});
}
function rewrite(html){
 let count=0;
 // Restrict replacement to image-related HTML: img/source attributes and CSS url() only.
 const out=html.replace(/<(?:img|source)\b[^>]*>/gi,tag=>tag.replace(/(?:src|srcset|data-src|data-srcset|data-lazy-src|data-lazy-srcset|data-original)\s*=\s*(["'])(.*?)\1/gi,attr=>attr.replaceAll(upload,dest).replace(old+'wp-content/uploads/',dest)))
 .replace(/url\(\s*(?:["']?)(https:\/\/admin-pse\.webnvn\.com\/wp-content\/uploads\/[^)'"]+)(?:["']?)\s*\)/gi,m=>m.replaceAll(upload,dest));
 // Count actual image URL occurrences changed (also srcset).
 count=(html.split(upload).length-1)-(out.split(upload).length-1);
 if(out.replaceAll(dest,upload)===html){/* Same base paths may already exist; compare exact edits below. */}
 return {out,count};
}
async function read(id){return api('/wp-json/wp/v2/posts/'+id+'?context=edit&_fields=id,type,status,slug,content,modified');}
try{
 await page.goto(origin.origin+'/wp-login.php',{waitUntil:'domcontentloaded',timeout:60000});
 if(await page.locator('#user_login').count()){
  await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME);
  await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD);
  const text=await page.locator('#loginform').innerText();
  const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){
   const a=+m[1],b=+m[3],ans=m[2]==='+'?a+b:m[2]==='-'?a-b:a*b;
   const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
   if(!await field.count())throw Error('Unsupported arithmetic login field');
   await field.fill(String(ans));
  }
  await page.locator('#wp-submit').click({noWaitAfter:true,timeout:90000});
  await page.waitForFunction(()=>location.pathname.startsWith('/wp-admin/')&&!document.querySelector('#loginform'),null,{timeout:60000});
 }
 await page.goto(origin.origin+'/wp-admin/options-general.php',{waitUntil:'domcontentloaded',timeout:60000});
 if(!await page.locator('#adminmenu').count()||new URL(page.url()).origin!==origin.origin)throw Error('WordPress admin login not verified');
 nonce=await page.evaluate(async()=>globalThis.wpApiSettings?.nonce||await fetch('/wp-admin/admin-ajax.php?action=rest-nonce',{credentials:'same-origin'}).then(r=>r.text()));
 if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error('No valid WordPress REST nonce');
 const base='/wp-json/wp/v2/posts?status=publish&context=edit&per_page=100&_fields=id,type,status,slug,content,modified';
 const first=await api(base+'&page=1');
 const total=Number(first.headers.total),pages=Number(first.headers.pages);
 if(first.status!==200||!Array.isArray(first.data)||total<700||total>1000||pages<7||pages>12)throw Error('Unexpected Post inventory '+total);
 const posts=[...first.data];
 for(let i=2;i<=pages;i++){
  const result=await api(base+'&page='+i);
  if(result.status!==200||!Array.isArray(result.data)||+result.headers.total!==total)throw Error('Inventory page '+i+' failed');
  posts.push(...result.data);
 }
 if(posts.length!==total||new Set(posts.map(x=>x.id)).size!==total)throw Error('Incomplete inventory');
 const plan=[];
 for(const p of posts){
  if(p.type!=='post'||p.status!=='publish'||typeof p.content?.raw!=='string')throw Error('Unexpected Post row '+p.id);
  const original=p.content.raw,{out,count}=rewrite(original);
  if(count>0)plan.push({id:p.id,slug:p.slug,modified:p.modified,original,next:out,count});
  else report.skipped++;
 }
 report.matchedReferences=plan.reduce((n,p)=>n+p.count,0);
 report.backupCount=plan.length;
 await mkdir('artifacts/pse-image-url-rebase',{recursive:true});
 // Durable rollback artifact is generated BEFORE the first CMS write.
 await writeFile('artifacts/pse-image-url-rebase/backup.json',JSON.stringify({schema:'pse-image-rebase-backup-v1',source:origin.origin,records:plan.map(({id,slug,modified,original})=>({id,slug,modified,content:original}))},null,2)+'\n');
 await writeFile('artifacts/pse-image-url-rebase/plan.json',JSON.stringify({posts:plan.map(p=>({id:p.id,slug:p.slug,count:p.count,shaBefore:hash(p.original),shaAfter:hash(p.next)})),total,matchedReferences:report.matchedReferences},null,2)+'\n');
 console.log('PSE_REBASE_PREFLIGHT='+JSON.stringify({total,postsToChange:plan.length,matches:report.matchedReferences,backupCreated:true}));
 report.status='APPLYING';
 for(const item of plan){
  const before=await read(item.id),p=before.data;
  if(before.status!==200||p?.id!==item.id||p?.status!=='publish'||p?.slug!==item.slug||p?.modified!==item.modified||p?.content?.raw!==item.original)throw Error('Concurrent edit or identity mismatch post '+item.id);
  const save=await api('/wp-json/wp/v2/posts/'+item.id,'POST',{content:item.next});
  if(save.status!==200||save.data?.id!==item.id)throw Error('Write failed post '+item.id+' HTTP '+save.status);
  const after=await read(item.id);
  if(after.status!==200||after.data?.content?.raw!==item.next||after.data?.slug!==item.slug||after.data?.status!=='publish')throw Error('Readback failed post '+item.id);
  report.changed.push({id:item.id,count:item.count,shaBefore:hash(item.original),shaAfter:hash(item.next)});
  report.verified++;
  console.log('PSE_REBASE_POST_PASS='+JSON.stringify({id:item.id,count:item.count}));
 }
 // Verify all posts again, not merely the changed ones.
 for(let i=1;i<=pages;i++){
  const r=await api(base+'&page='+i);
  if(r.status!==200||!Array.isArray(r.data))throw Error('Final inventory inaccessible');
  for(const p of r.data){
   if(rewrite(String(p.content?.raw||'')).count!==0)throw Error('Old image URL remains in post '+p.id);
  }
 }
 report.status='PASS';
 console.log('PSE_REBASE_DONE='+JSON.stringify({changedPosts:report.changed.length,verified:report.verified,replacedReferences:report.matchedReferences,remaining:0}));
}catch(e){report.status='FAILED';report.failed=String(e?.message||e).slice(0,600);console.error('PSE_REBASE_FAILED='+report.failed);process.exitCode=1;}
finally{
 report.finishedAt=new Date().toISOString();
 await mkdir('artifacts/pse-image-url-rebase',{recursive:true});
 await writeFile('artifacts/pse-image-url-rebase/result.json',JSON.stringify(report,null,2)+'\n');
 await browser.close();
}
