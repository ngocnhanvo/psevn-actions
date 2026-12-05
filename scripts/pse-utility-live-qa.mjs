import fs from "node:fs";
/** Read-only live Astro utility section + WordPress search SSR smoke. */
const env=String(process.env.ENV_FILE||"").split(/\r?\n/).map(x=>x.trim().replace(/^export\s+/,""));
function origin(name){
 const match=env.filter(x=>x.startsWith(name+"="));
 if(match.length!==1)throw Error("Missing "+name);
 const u=new URL(match[0].slice(name.length+1).replace(/^['"]|['"]$/g,""));
 if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||!["","/"].includes(u.pathname))
  throw Error("Invalid configured URL "+name);
 return u.origin;
}
const front=origin("WC_URL_CLIENT"),wp=origin("WC_URL");
if(front===wp)throw Error("WP and client origins cannot be identical");
async function request(url,label){
 const started=Date.now();
 const r=await fetch(url,{headers:{"Cache-Control":"no-cache","User-Agent":"PSE-Utilities-SSR-Smoke/1"},signal:AbortSignal.timeout(25000)});
 const result={status:r.status,body:await r.text(),contentType:r.headers.get("content-type")||""};
 console.log("PSE_UTILITY_HTTP_MS label="+label+" ms="+(Date.now()-started)+" status="+r.status);
 return result;
}
function httpError(label,status){
 const error=new Error(label+" HTTP "+status);
 error.httpStatus=status;
 return error;
}
function transientRetry(error){
 const status=Number(error?.httpStatus||0);
 return [429,502,503,504].includes(status)||["AbortError","TimeoutError"].includes(error?.name)||error instanceof TypeError;
}
const qaStarted=Date.now();
const localHome=String(process.env.PSE_QA_HOME_FILE||"").trim();
if(localHome&&(!localHome.startsWith("/")||!localHome.endsWith("/dist/client/index.html")))
 throw Error("Invalid PSE_QA_HOME_FILE");
let homepage,searchPage,err="";
for(let attempt=0;attempt<3;attempt++){
 try{
  if(localHome){
   homepage={status:200,body:fs.readFileSync(localHome,"utf8"),contentType:"text/html"};
   if(attempt===0)console.log("PSE_UTILITY_HOME_SOURCE=local_build_artifact");
  }else{
   homepage=await request(front+"/","homepage_"+attempt);
  }
  if(homepage.status!==200)throw httpError("Homepage",homepage.status);
  const html=homepage.body;
  const articleSlugs=[...html.matchAll(/<article\b[\s\S]*?<a\b[^>]*\bhref="\/([^"?#]+)"/gi)]
   .map(m=>String(m[1]||"").replace(/^\/+|\/+$/g,""))
   .filter(value=>!value.includes("/")&&/^[-a-z0-9]{2,220}$/i.test(value));
  const slug=articleSlugs[0]||"";
  if(!slug)throw Error("No canonical homepage article slug");
  searchPage=await request(front+"/tim-kiem?q="+encodeURIComponent(slug),"search_"+attempt);
  if(searchPage.status!==200)throw httpError("Live search",searchPage.status);
  const s=searchPage.body;
  // Text and destinations belong to live WordPress ESC Table pse_03_vi.
  // Old organization-name snapshots are not valid after authorized CMS edits.
  const start=html.indexOf('data-pse-section="utilities"');
  const utilityHtml=start<0?"":html.slice(start,start+30000);
  const listMarkup=utilityHtml.match(/<ul\b[^>]*class="pse-tools__links"[^>]*>([\s\S]*?)<\/ul>/)?.[1]||"";
  const rows=[...listMarkup.matchAll(/<li\b[^>]*data-esc-builder-row="(\d+)"[^>]*>([\s\S]*?)<\/li>/g)]
   .map(m=>({row:Number(m[1]),href:m[2].match(/<a\b[^>]*href="([^"]+)"/)?.[1]||"",
    // Public Astro omits authenticated Builder cell attributes by design.
    // Extract the displayed first link label, not an admin-only source marker.
    label:(m[2].match(/<a\b[^>]*>[\s\S]*?<span\b[^>]*>([\s\S]*?)<\/span>/i)?.[1]||"")
     .replace(/<[^>]+>/g,"").replace(/\s+/g," ").trim()}));
  const validLinks=rows.length>=6&&new Set(rows.map(x=>x.row)).size===rows.length&&rows.every(x=>{
   if(!x.label||!x.href)return false;
   try{return ["http:","https:"].includes(new URL(x.href.replaceAll("&amp;","&")).protocol)}
   catch{return false}
  });
  if(start<0||!html.includes('action="/tim-kiem"')||
     (utilityHtml.match(/class="pse-tools__panel"/g)||[]).length!==2||
     !validLinks||html.includes("Thống kê truy cập"))
    throw Error("Homepage utility ESC Table layout/links invalid: panels="+
      (utilityHtml.match(/class="pse-tools__panel"/g)||[]).length+"; links="+rows.length);
  console.log("PSE_UTILITY_CMS_RENDERED="+JSON.stringify(rows.map(x=>({row:x.row,label:x.label,href:x.href}))).slice(0,3000));
  if(!s.includes("Tìm kiếm bài viết")||!s.includes("Tìm thấy")||!s.includes(slug))
    throw Error("Live search SSR did not render the published homepage post");
  console.log("PSE_UTILITIES_LIVE=PASS; esc_table=pse_03_vi; rendered_links="+rows.length+"; visitor_stats_removed=true");
  console.log("PSE_SEARCH_SSR_LIVE=PASS; real_homepage_post=true; request=GET_ONLY");
  console.log("PSE_UTILITY_QA_MS="+(Date.now()-qaStarted));
  process.exit(0);
 }catch(e){
  err=String(e instanceof Error?e.message:e).slice(0,200);
  if(attempt>=2||!transientRetry(e))break;
  const delay=attempt===0?500:1000;
  console.log("PSE_UTILITY_RETRY_MS="+delay+" reason="+err);
  await new Promise(r=>setTimeout(r,delay));
 }
}
throw Error("PSE live utility QA failed: "+err);
