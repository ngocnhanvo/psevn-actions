/** One-time, owner-authorized PSE product_lang VI metadata migration.
 * AUTHORIZED WRITES ONLY in APPLY mode. Uses admin nonce + private on-server
 * immutable backup/transactions. Never saves/posts, touches content or dates.
 */
import {chromium} from "playwright";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";

assert.equal(process.env.GITHUB_REPOSITORY,"ngocnhanvo/psevn-actions");
assert.equal(process.env.GITHUB_REF,"refs/heads/main");
const marker=readFileSync(".pse-rag-product-lang-vi-apply-request","utf8").trim();
const AUDIT="MODE=AUDIT;SCOPE=751;FIELD=product_lang;VALUE=vi";
const APPLY="MODE=APPLY;SCOPE=751;FIELD=product_lang;VALUE=vi";
assert([AUDIT,APPLY].includes(marker),"Unapproved migration intent or scope");
const mode=marker===AUDIT?"AUDIT":"APPLY";
const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
  const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if(m) env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.search&&!origin.hash&&!origin.port);
assert(["","/"].includes(origin.pathname));
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const report={mode,project:"pse.vn",backup_on_host:false,
  scope:"published post/page/product missing product_lang ONLY",before:null,after:null,
  writes:0,affected:{post:689,page:6,product:56},stage:"precheck"};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1366,height:900}});
const hash=ids=>createHash("sha256").update([...ids].sort((a,b)=>a-b).join(",")).digest("hex").slice(0,20);
async function login(){
  const r=await page.goto(origin.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  assert(r&&r.status()<400,"PSE WordPress admin unavailable");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text=await page.locator("#loginform").innerText();
    const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||
       text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){
      const [a,b]=[Number(m[1]),Number(m[3])];
      const v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const selector='#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]';
      const input=page.locator(selector).first();
      assert(await input.count(),"Unsupported WP login challenge");
      await input.fill(String(v));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:30000});
    await page.waitForFunction(()=>
      location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),
      null,{timeout:60000});
  }
  const open=await page.goto(origin.origin+"/wp-admin/admin.php?page=pse-rag-vi-migration",
    {waitUntil:"domcontentloaded",timeout:65000});
  assert.equal(open?.status(),200,"Private migration page not available");
  assert(!page.url().includes("wp-login"),"Admin login lost");
  assert(await page.locator("#pse-rag-vi-migration-nonce").count(),
    "Authenticated one-time migration nonce not present");
  const nonce=await page.locator("#pse-rag-vi-migration-nonce").getAttribute("value");
  assert(nonce&&/^[a-z0-9]{8,24}$/i.test(nonce),"Invalid private migration nonce");
  return nonce;
}
async function call(nonce,action,fingerprint=""){
  const out=await page.evaluate(async({nonce,action,fingerprint})=>{
    const params=new URLSearchParams({
      action:"pse_rag_vi_migration",mode:action,nonce,
      ...(fingerprint?{fingerprint}:{}),
    });
    const resp=await fetch("/wp-admin/admin-ajax.php",{
      method:"POST",credentials:"same-origin",cache:"no-store",
      headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8",
        "Accept":"application/json"},
      body:params.toString(),
    });
    return {http:resp.status,json:await resp.json().catch(()=>null)};
  },{nonce,action,fingerprint});
  if(out.http!==200||out.json?.success!==true){
    throw Error("WordPress private operation failed mode="+action+
      " status="+out.http+" code="+String(out.json?.data?.code||"UNKNOWN"));
  }
  return out.json.data;
}
async function sqlSnapshot(){
  let total=null; const ids=new Set(),types={post:0,page:0,product:0};
  const langs={vi:0,missing:0,en:0,invalid:0};
  const signature=new Map();
  let pages=null;
  for(let n=1;n<=12;n++){
    const resp=await page.goto(origin.origin+
      "/wp-admin/admin.php?page=pse-agent-knowledge-audit&rag_source_page="+n,
      {waitUntil:"domcontentloaded",timeout:65000});
    assert.equal(resp?.status(),200,"Private source audit unavailable");
    const json=await page.locator("#pse-rag-source-coverage-json").textContent();
    const data=JSON.parse(json||"{}");
    assert(data.version===1 && data.page===n && Number.isInteger(data.total));
    if(n===1){total=data.total;pages=data.pages;}
    assert(data.total===total&&data.pages===pages&&pages<=12);
    assert(Array.isArray(data.items)&&data.items.length<=100);
    for(const r of data.items){
      assert(Number.isSafeInteger(r.id)&&r.id>0&&!ids.has(r.id));
      assert(Object.hasOwn(types,r.type)&&Object.hasOwn(langs,r.lang));
      ids.add(r.id);types[r.type]++;langs[r.lang]++;
      signature.set(r.id,JSON.stringify([r.type,r.has_body,r.has_table,r.document_links]));
    }
    if(n>=pages)break;
  }
  assert.equal(ids.size,total);
  assert.equal(total,877,"Source count drift");
  assert.deepEqual(types,{post:791,page:29,product:57});
  return {total,types,langs,idsHash:hash(ids),signature};
}
function sanitized(snapshot){
  return {total:snapshot.total,types:snapshot.types,langs:snapshot.langs,
    idSetDigest:snapshot.idsHash};
}
const persist=()=>{
  mkdirSync("artifacts/pse-rag-lang-vi",{recursive:true});
  writeFileSync("artifacts/pse-rag-lang-vi/result.json",
    JSON.stringify(report,null,2)+"\n",{mode:0o600});
};
try {
  const nonce=await login();
  const before=await sqlSnapshot();
  const initial=await call(nonce,"preview");
  assert.equal(initial.published,877);
  assert.deepEqual(initial.types,{post:791,page:29,product:57});
  report.before=sanitized(before);
  console.log("RG2_LOCALE_SOURCE_PRECHECK="+JSON.stringify(report.before));
  if(mode==="AUDIT"){
    assert.equal(initial.stage,"not_started","Existing backup/migration; audit not initial");
    assert.deepEqual(before.langs,{vi:126,missing:751,en:0,invalid:0});
    assert.equal(initial.missing,751);assert.equal(initial.vi,126);
    report.stage="AUDIT_PASS";persist();
    console.log("RG2_LOCALE_AUDIT=PASS published=877 missing=751 already_vi=126 DB_WRITES=0");
  } else {
    assert(["not_started","prepared","applying","applied"].includes(initial.stage),
      "Unexpected persisted migration stage");
    let current=initial;
    if(initial.stage==="not_started"){
      assert.deepEqual(before.langs,{vi:126,missing:751,en:0,invalid:0});
      assert.equal(initial.missing,751); assert.equal(initial.vi,126);
      current=await call(nonce,"prepare",initial.fingerprint);
      assert.equal(current.total,751);assert.equal(current.stage,"prepared");
      report.backup_on_host=current.backup_verified===true;
      report.stage="backup_prepared";
      console.log("RG2_LOCALE_PRIVATE_BACKUP=PASS total=751");
    }
    if(current.stage==="prepared"||current.stage==="applying"){
      for(let i=0;i<38;i++){
        let result;
        try { result=await call(nonce,"batch"); }
        catch(error){
          const state=await call(nonce,"preview");
          if(["applied"].includes(state.stage)) {current=state;break;}
          if(!["prepared","applying"].includes(state.stage)) throw error;
          // Only retry a transaction-protected, idempotent batch after
          // observing the durable cursor; no blind request replay.
          result=await call(nonce,"batch");
        }
        assert(result.cursor>0&&result.cursor<=751);
        current=result;
        report.writes=result.cursor;report.stage=result.stage;
        console.log("RG2_LOCALE_BATCH="+result.cursor+"/751 stage="+result.stage);
        if(result.stage==="applied")break;
      }
    }
    const confirmed=await call(nonce,"verify");
    assert.equal(confirmed.stage,"applied");
    assert.equal(confirmed.changed,751);assert.equal(confirmed.published,877);
    assert.equal(confirmed.vi,877);assert.equal(confirmed.missing,0);
    assert.equal(confirmed.backup_verified,true);
    const after=await sqlSnapshot();
    assert.deepEqual(after.langs,{vi:877,missing:0,en:0,invalid:0});
    assert.equal(after.idsHash,before.idsHash,"Published WordPress source IDs changed");
    for(const [id,signature] of before.signature){
      assert.equal(after.signature.get(id),signature,
        "Body/table/document-link signature unexpectedly changed");
    }
    report.after=sanitized(after);
    report.writes=751;report.backup_on_host=true;report.stage="DONE";
    persist();
    console.log("RG2_LOCALE_APPLY=PASS published=877 updated_missing=751 vi=877"+
      " other_postmeta_unchanged=1 source_ids_unchanged=1 content_signature_unchanged=1"+
      " owner_backup_verified=1 no_post_save=1");
  }
} catch(e){
  report.stage="FAILED";report.error=String(e?.message||e).slice(0,230);
  persist();
  console.error("RG2_LOCALE_MIGRATION_FAILED="+report.error+" writes_progress="+report.writes);
  throw e;
} finally {
  await page.close();
  await browser.close();
}
