/** Owner-approved exact 5-image original JPEG marker on existing PSE post 84439. */
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
const marker=(await readFile(".pse-2026-conference-keep-original-request","utf8")).trim();
const event=JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,"utf8"));
if(process.env.GITHUB_REPOSITORY!=="ngocnhanvo/psevn-actions"||
 process.env.GITHUB_REF!=="refs/heads/main"||
 event.head_commit?.message?.split("\n")[0]!=="cms(pse): mark five conference JPEGs to stream unchanged"||
 marker!=="APPLY=POST_84439;IMAGES=5;PRESERVE_JPEG_BYTES=1;BACKUP=YES"||
 process.env.PSE_CONFERENCE_WP_BACKUP_VERIFIED!=="yes")
 throw Error("PSE_ORIGINAL_MARKER_SCOPE_NOT_AUTHORIZED");
const wp="https://admin.pse.vn";
const names=["toan-canh","nguyen-cao-khai","vo-ngoc-phuong","khen-thuong","phat-dong"];
const report={schema:"pse-conference-owner-original-markup-v1",status:"STARTED",post:84439,changed:0,images:0,scope:"one-post"};
const browser=await chromium.launch({headless:true}),page=await browser.newPage();
const normalized=x=>String(x||"").replace(/\s+/g," ").trim();
try{
 await page.goto(wp+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME||"");
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD||"");
  const text=(await page.locator("#loginform").innerText()).slice(0,700);
  const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||
   text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){
   const a=+m[1],b=+m[3],v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
   const input=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
   if(!await input.count())throw Error("WP_UNSUPPORTED_LOGIN_CHALLENGE");
   await input.fill(String(v));
  }
  await page.locator("#wp-submit").click({timeout:90000});
 }
 await page.goto(wp+"/wp-admin/post.php?post=84439&action=edit",{waitUntil:"domcontentloaded",timeout:60000});
 if(page.url().includes("wp-login")||!await page.locator("#adminmenu").count())throw Error("WP_AUTH_UNAVAILABLE");
 const nonce=await page.evaluate(async()=>window.wpApiSettings?.nonce||
  await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"})
   .then(r=>r.ok?r.text():Promise.reject(Error("WP_NONCE_MISSING"))));
 if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error("WP_NONCE_INVALID");
 const api=(path,method="GET",data)=>page.evaluate(async({path,method,data,nonce})=>{
  const r=await fetch(path,{method,credentials:"same-origin",headers:{
    "X-WP-Nonce":nonce,Accept:"application/json",...(data?{"Content-Type":"application/json"}:{})},
    ...(data?{body:JSON.stringify(data)}:{})});
  return{status:r.status,data:await r.json().catch(()=>null)}
 },{path,method,data,nonce});
 const idPath="/wp-json/wp/v2/posts/84439?context=edit&_fields=id,slug,title,categories,content,featured_media,status,acf";
 const read=await api(idPath);const p=read.data;
 if(read.status!==200||p?.id!==84439||p?.status!=="publish"||p?.featured_media!==84447||
 p?.slug!=="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027"||
 !p.categories?.includes(1742)||!p.categories?.includes(1746)||
 p.acf?.action!=="PostDetails"||p.acf?.key!=="ssr-post"||
 (p.acf?.product_lang?.value??p.acf?.product_lang)!=="vi")
   throw Error("WP_POST_ORIGINAL_IDENTITY_CHANGED");
 const initial=String(p.content?.raw||"");
 if(!initial.includes("Ngày 15/12/2026")||!initial.includes("phát triển chung của PVFCCo."))
  throw Error("POST_TEXT_SOURCE_UNEXPECTED");
 const seen=new Set();
 const updated=initial.replace(/<img\b[^>]*>/gi,img=>{
  const match=names.filter(name=>img.includes("pse-hoi-nghi-tong-ket-2026-"+name+".jpeg"));
  if(!match.length)return img;
  if(match.length!==1||seen.has(match[0]))throw Error("AMBIGUOUS_OR_DUPLICATE_IMAGE");
  seen.add(match[0]);
  if(img.includes("data-pse-preserve-original=")){
   if(!img.includes('data-pse-preserve-original="true"'))
    throw Error("PRESERVE_VALUE_UNEXPECTED");
   return img;
  }
  return img.replace(/\s*(\/?)>$/,(_,slash)=>' data-pse-preserve-original="true" '+slash+'>');
 });
 if(seen.size!==5||names.some(n=>!seen.has(n))||
  names.some(n=>updated.includes("pse-hoi-nghi-tong-ket-2026-"+n+".webp"))||
  (updated.match(/data-pse-preserve-original="true"/g)||[]).length!==5)
  throw Error("FIVE_ORIGINAL_MARKERS_INCOMPLETE");
 const plain=x=>normalized(x.replace(/<[^>]*>/g,""));
 if(plain(updated)!==plain(initial))throw Error("ARTICLE_TEXT_CHANGED");
 if(updated!==initial){
  const save=await api("/wp-json/wp/v2/posts/84439","POST",{content:updated});
  if(save.status!==200||save.data?.id!==84439)throw Error("WP_POST_MARKUP_SAVE_FAILED_"+save.status);
  report.changed=1;
 }
 const after=await api(idPath);
 const content=String(after.data?.content?.raw||"");
 if(after.status!==200||after.data?.status!=="publish"||
  after.data?.featured_media!==84447||
  (content.match(/data-pse-preserve-original="true"/g)||[]).length!==5||
  names.some(n=>!content.includes("pse-hoi-nghi-tong-ket-2026-"+n+".jpeg"))||
  !after.data?.categories?.includes(1746)||plain(content)!==plain(initial))
  throw Error("FIVE_MARKERS_POST_SAVE_READBACK_FAILED");
 report.images=5;report.status="PASS";
 console.log("PSE_FIVE_ORIGINAL_JPEG_MARKER_PASS="+JSON.stringify(report));
}catch(e){
 report.status="FAIL";report.error=String(e?.message||e).slice(0,450);
 console.error("PSE_FIVE_ORIGINAL_JPEG_MARKER_FAIL="+report.error);process.exitCode=1;
}finally{
 await mkdir("artifacts/pse-conference-original-markers",{recursive:true});
 await writeFile("artifacts/pse-conference-original-markers/report.json",JSON.stringify(report,null,2)+"\n");
 await browser.close();
}
