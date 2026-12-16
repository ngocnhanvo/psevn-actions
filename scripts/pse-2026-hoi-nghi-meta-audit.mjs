import {chromium} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";
const m=JSON.parse(await readFile("requests/pse-2026-hoi-nghi-tong-ket.json","utf8"));
const lines=String(process.env.ENV_FILE||"").split(/\r?\n/).map(x=>x.trim().replace(/^export\s+/,""));
const x=lines.find(x=>x.startsWith("WC_URL="));if(!x)throw Error("WC_URL_MISSING");
const wp=new URL(x.slice(7).replace(/^['"]|['"]$/g,"")).origin;
if(wp!=="https://admin.pse.vn")throw Error("WRONG_WP_ORIGIN");
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
const report={schema:"pse-conference-post-meta-audit-v1",readOnly:true,id:0,slug:m.slug,acf:{},meta:{},audit:null,ui:[],success:false};
try{
 await page.goto(wp+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const t=(await page.locator("#loginform").innerText()).slice(0,700);
  const q=t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(q){const a=+q[1],b=+q[3],value=q[2]==="+"?a+b:q[2]==="-"?a-b:a*b;
    const input=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
    if(!await input.count())throw Error("CHALLENGE_UNKNOWN");await input.fill(String(value))}
  await page.locator("#wp-submit").click();
 }
 await page.goto(wp+"/wp-admin/edit.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(!await page.locator("#adminmenu").count())throw Error("WP_LOGIN_UNAVAILABLE");
 const nonce=await page.evaluate(async()=>window.wpApiSettings?.nonce||
  await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"}).then(r=>r.text()));
 const response=await page.evaluate(async({slug,nonce})=>{
  const r=await fetch("/wp-json/wp/v2/posts?context=edit&status=any&slug="+
    encodeURIComponent(slug)+"&_fields=id,slug,status,acf,meta,featured_media,categories,link,content,title",
    {credentials:"same-origin",headers:{"X-WP-Nonce":nonce}});
  return{http:r.status,data:await r.json().catch(()=>null)};
 },{slug:m.slug,nonce});
 if(response.http!==200||!Array.isArray(response.data)||response.data.length!==1)throw Error("SLUG_NOT_FOUND_UNIQUELY");
 const p=response.data[0];report.id=p.id;report.status=p.status;report.link=p.link;
 report.acf={action:p.acf?.action,key:p.acf?.key,product_lang:p.acf?.product_lang};
 report.meta={product_lang:p.meta?.product_lang,metaExposed:typeof p.meta==="object"};
 report.featured=p.featured_media;report.imageCount=(p.content?.raw?.match(/<figure\b/g)||[]).length;
 for(let n=1;n<=18;n++){
  await page.goto(wp+"/wp-admin/admin.php?page=pse-agent-knowledge-audit&rag_source_page="+n,
   {waitUntil:"domcontentloaded",timeout:65000});
  const loc=page.locator("#pse-rag-source-coverage-json");
  if(!(await loc.count()))break;
  const data=JSON.parse(await loc.textContent()||"{}");
  const row=(data.items||[]).find(x=>x.id===p.id);
  if(row){report.audit={page:n,lang:row.lang,type:row.type};break}
  if(n>=Number(data.pages||0))break;
 }
 await page.goto(wp+"/wp-admin/post.php?post="+p.id+"&action=edit",
  {waitUntil:"domcontentloaded",timeout:60000});
 report.ui=await page.locator('input[name*="product_lang"],select[name*="product_lang"],[data-name="product_lang"]')
  .evaluateAll(els=>els.slice(0,10).map(e=>({tag:e.tagName,name:e.getAttribute("name"),
   dataName:e.getAttribute("data-name"),value:e.value||null})));
 report.success=true;
 console.log("PSE_CONFERENCE_META_AUDIT="+JSON.stringify(report));
}catch(e){report.error=String(e?.message||e).slice(0,300);console.error("PSE_CONFERENCE_META_AUDIT_FAIL="+report.error);process.exitCode=1}
finally{await mkdir("artifacts/pse-2026-hoi-nghi",{recursive:true});
 await writeFile("artifacts/pse-2026-hoi-nghi/meta-audit.json",JSON.stringify(report,null,2)+"\n");
 await browser.close()}