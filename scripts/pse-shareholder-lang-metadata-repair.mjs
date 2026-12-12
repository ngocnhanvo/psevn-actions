/** PSE-only, owner-scoped repair of exact three investor post language ACF fields.
 * AUDIT is strictly read-only. APPLY writes only ACF product_lang for vetted IDs,
 * with before-state artifact and rollback on any verification error.
 */
import { chromium } from "playwright";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { URL } from "node:url";
const repo = "ngocnhanvo/psevn-actions";
if (process.env.GITHUB_REPOSITORY !== repo || process.env.GITHUB_REF !== "refs/heads/main") {
  throw Error("Repository/branch guard");
}
const marker = (await readFile(".pse-agent-shareholder-meta-request", "utf8")).trim();
const mode = marker === "MODE=AUDIT;SCOPE=82508,82480,82558;FIELD=product_lang" ? "AUDIT"
  : marker === "MODE=APPLY;SCOPE=82508,82480,82558;FIELD=product_lang;VALUE=vi" ? "APPLY"
  : null;
if (!mode) throw Error("Unauthorized marker");
const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
if (mode === "APPLY" && event.head_commit?.message !== "Restore PSE shareholder article language metadata") {
  throw Error("Apply commit intent does not match guarded request");
}
const vals = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const found = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (found) vals[found[1]] = found[2].trim().replace(/^["']|["']$/g, "");
}
const wpUrl = new URL(vals.WC_URL || "");
if (wpUrl.protocol !== "https:" || !["admin.pse.vn", "admin-pse.webnvn.com"].includes(wpUrl.hostname) ||
    wpUrl.username || wpUrl.password || wpUrl.search || wpUrl.hash || !["", "/"].includes(wpUrl.pathname)) {
  throw Error("Unverified PSE WordPress origin");
}
const wp = wpUrl.origin;
if (!process.env.WP_ADMIN_USERNAME || !process.env.WP_ADMIN_PASSWORD) throw Error("Missing WordPress credentials");
const records = [
  { id: 82508, slug: "20260813-cbtt-bao-cao-tai-chinh-ban-nien-2026", date: "2026-11-17T12:00:00" },
  { id: 82480, slug: "20261112-cbtt-tiep-nhan-va-bo-nhiem-can-bo", date: "2026-11-12T00:00:00" },
  { id: 82558, slug: "20261105-cbtt-dinh-chinh-thong-tin-da-cong-bo-trong-bctc-quy-3-2026", date: "2026-11-06T00:00:00" },
];
const baseline = { id:76977, slug:"20261019-cbtt-bao-cao-tai-chinh-q3-2026", date:"2026-10-19T15:04:22" };
const browser = await chromium.launch({headless:true});
const context = await browser.newContext({viewport:{width:1366,height:900},locale:"vi-VN"});
const page = await context.newPage();
let nonce = "";
const report = {mode,phase:"START",readOnly:mode==="AUDIT",scope:records.map(x=>x.id),before:[],after:[],rollback:[],failed:null};
async function visit(path){
  const r=await page.goto(wp+path,{waitUntil:"domcontentloaded",timeout:60000});
  if(new URL(page.url()).origin!==wp || !r || r.status()>=400)throw Error("Unexpected WordPress response");
}
async function api(path,method="GET",body){
  return page.evaluate(async({path,method,body,nonce})=>{
    const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",
      headers:{"X-WP-Nonce":nonce,"Accept":"application/json",...(body?{"Content-Type":"application/json"}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    return {http:r.status,data:await r.json().catch(()=>null)};
  },{path,method,body,nonce});
}
async function read(id){
  return api("/wp-json/wp/v2/posts/"+id+"?context=edit&_fields=id,type,status,slug,date,categories,acf,content,title");
}
async function actualViIds(){
  const result=await api("/wp-json/wp/v2/posts?include=82508,82480,82558,76977&per_page=20&lang=vi&_fields=id,slug");
  if(result.http!==200||!Array.isArray(result.data))throw Error("WP filtered language query unavailable");
  return result.data.map(x=>Number(x.id)).sort((a,b)=>a-b);
}
function languageValue(field){
  return field&&typeof field==="object" ? String(field.value??"") : String(field??"");
}
function signature(p){
  return JSON.stringify({id:p.id,type:p.type,status:p.status,slug:p.slug,date:p.date,
    categories:[...(p.categories||[])].sort((a,b)=>a-b),
    title:p.title?.raw??p.title?.rendered,content:p.content?.raw??p.content?.rendered});
}
async function writeReport(){
  await mkdir("artifacts/pse-shareholder-lang", {recursive:true});
  await writeFile("artifacts/pse-shareholder-lang/report.json",JSON.stringify(report,null,2)+"\n");
}
const changed=[];
try{
  await visit("/wp-login.php");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const txt=await page.locator("#loginform").innerText();
    const match=txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
                txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(match){
      const [a,b]=[Number(match[1]),Number(match[3])];
      const result=match[2]==="+"?a+b:match[2]==="-"?a-b:a*b;
      const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
      if(!await field.count())throw Error("WordPress login challenge field not found");
      await field.fill(String(result));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:30000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
  }
  await visit("/wp-admin/options-general.php");
  if(!(await page.locator("#adminmenu").count()))throw Error("Admin authentication not confirmed");
  nonce=await page.evaluate(async()=>globalThis.wpApiSettings?.nonce ??
    await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"}).then(r=>r.text()));
  if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error("Authenticated WordPress REST nonce unavailable");
  const all=[];
  for(const rec of [baseline,...records]){
    const {http,data:p}=await read(rec.id);
    if(http!==200||p?.id!==rec.id||p?.type!=="post"||p?.status!=="publish"||
       p?.slug!==rec.slug||p?.date!==rec.date||!p?.categories?.includes(1744)||
       !p?.acf || typeof p.acf!=="object")throw Error("Post identity or ACF preflight failed "+rec.id);
    const lang=p.acf.product_lang??null;
    report.before.push({id:rec.id,slug:rec.slug,date:rec.date,categories:p.categories,product_lang:lang});
    all.push({rec,p,lang,signature:signature(p)});
    console.log("PSE_SHAREHOLDER_LANG_PREFLIGHT="+JSON.stringify({id:rec.id,lang,verified:true}));
  }
  if(all.some(x=>languageValue(x.lang)!=="vi"))
    throw Error("Unexpected ACF language selection; no overwrite");
  // ACF can DISPLAY its default "vi" without a real stored meta value.
  // WordPress's actual lang=vi query is the authoritative pre-write oracle.
  const beforeVi=await actualViIds();
  report.beforeLocaleQuery=beforeVi;
  if(JSON.stringify(beforeVi)!==JSON.stringify([76977]))
    throw Error("Unexpected real WordPress VI-filter membership; no overwrite");
  console.log("PSE_SHAREHOLDER_LANG_QUERY_PRECHECK="+JSON.stringify(beforeVi));
  report.phase="VERIFIED_PRECHECK";
  await writeReport();
  if(mode==="AUDIT"){
    console.log("PSE_SHAREHOLDER_LANG_AUDIT=PASS readOnly=true");
  } else {
    report.phase="APPLYING";
    for(const record of all.slice(1)){
      const result=await api("/wp-json/wp/v2/posts/"+record.rec.id,"POST",{acf:{product_lang:"vi"}});
      if(result.http!==200||result.data?.id!==record.rec.id)throw Error("ACF update failed "+record.rec.id);
      changed.push(record);
      const {http,data:after}=await read(record.rec.id);
      const newVi=await actualViIds();
      if(http!==200||languageValue(after.acf?.product_lang)!=="vi"||
        signature(after)!==record.signature||!newVi.includes(record.rec.id))
        throw Error("Post update readback, VI query or content parity failed "+record.rec.id);
      report.after.push({id:record.rec.id,product_lang:"vi",verified:true});
      console.log("PSE_SHAREHOLDER_LANG_REPAIRED="+record.rec.id);
    }
    const allVi=await actualViIds();
    if(report.after.length!==3 || JSON.stringify(allVi)!==JSON.stringify([76977,82480,82508,82558].sort((a,b)=>a-b)))
      throw Error("Incomplete three-post edit or final lang=vi query mismatch");
    report.finalViIds=allVi;
    report.phase="DONE";
    await writeReport();
    console.log("PSE_SHAREHOLDER_LANG_REPAIR=PASS posts=3 field=product_lang noOtherContentChanges=true");
  }
}catch(e){
  report.failed=String(e?.message||e).slice(0,250);
  report.phase="FAILED";
  for(const item of changed.reverse()){
    try{
      // Restore query semantics of an originally absent lang field.
      const restore=await api("/wp-json/wp/v2/posts/"+item.rec.id,"POST",{acf:{product_lang:""}});
      const check=await read(item.rec.id);
      const ids=await actualViIds();
      const ok=restore.http===200&&check.http===200&&
        !ids.includes(item.rec.id)&&signature(check.data)===item.signature;
      report.rollback.push({id:item.rec.id,verified:ok});
    }catch{report.rollback.push({id:item.rec.id,verified:false})}
  }
  await writeReport();
  console.error("PSE_SHAREHOLDER_LANG_REPAIR_FAILED="+report.failed+
   " rollbackVerified="+report.rollback.every(x=>x.verified));
  process.exitCode=1;
}finally{
  await context.close();
  await browser.close();
}
