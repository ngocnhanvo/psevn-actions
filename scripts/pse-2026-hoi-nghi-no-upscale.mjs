/**
 * Correct owner-approved PSE 2026 conference article, without stretching
 * previously-published 650px WebP derivatives beyond their intrinsic width.
 *
 * This does NOT transcode, regenerate, upscale, replace or modify image bytes.
 * A separate native-media correction is required to restore exact DOCX JPEGs.
 * Scope: WP Post 84439 content only; source body and title unchanged.
 */
import {chromium} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";

const event=JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,"utf8"));
if(process.env.GITHUB_REPOSITORY!=="ngocnhanvo/psevn-actions"||
   process.env.GITHUB_REF!=="refs/heads/main"||
   event.head_commit?.message?.split("\n")[0]!=="cms(pse): prevent upscaling five conference photos"||
   (await readFile(".pse-2026-hoi-nghi-photo-sizing-request","utf8")).trim()!=="FIX=POST_84439;MAX_WIDTH=650;IMAGES=5;NO_SOURCE_REENCODE=1")
  throw Error("PSE_2026_PHOTO_SIZING_UNAUTHORIZED");
const settings=String(process.env.ENV_FILE||"").split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/,""));
const urls=Object.fromEntries(settings.filter(s=>/^(WC_URL|WC_URL_CLIENT)=/.test(s)).map(s=>{
 const i=s.indexOf("=");return[s.slice(0,i),s.slice(i+1).trim().replace(/^['"]|['"]$/g,"")]}));
const valid=s=>{
 const u=new URL(s);
 if(u.protocol!=="https:"||!u.hostname||u.port||u.username||u.password||u.search||u.hash||
   !["","/"].includes(u.pathname))throw Error("UNTRUSTED_ORIGIN");
 return u.origin;
};
const wp=valid(urls.WC_URL),front=valid(urls.WC_URL_CLIENT);
if(wp!=="https://admin.pse.vn"||front!=="https://pse.vn")
 throw Error("PSE_PRODUCTION_ORIGIN_UNEXPECTED");
const photos=[
 {file:"pse-hoi-nghi-tong-ket-2026-toan-canh.webp",width:650,height:302},
 {file:"pse-hoi-nghi-tong-ket-2026-nguyen-cao-khai.webp",width:650,height:434},
 {file:"pse-hoi-nghi-tong-ket-2026-vo-ngoc-phuong.webp",width:650,height:433},
 {file:"pse-hoi-nghi-tong-ket-2026-khen-thuong.webp",width:650,height:433},
 {file:"pse-hoi-nghi-tong-ket-2026-phat-dong.webp",width:650,height:418}
];
const report={schema:"pse-conference-no-upscale-fix-v1",
 status:"STARTED",post:84439,source:"wp_content",photos:5,changed:0,unchanged:0,
 originalsRestored:false,noImageReencoding:true,phase:"PREFLIGHT"};
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1366,height:900}});
 await page.goto(wp+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME||"");
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD||"");
  const t=(await page.locator("#loginform").innerText()).slice(0,850);
  const match=t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(match){
   const a=+match[1],b=+match[3],v=match[2]==="+"?a+b:match[2]==="-"?a-b:a*b;
   const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
   if(!await field.count())throw Error("UNKNOWN_LOGIN_CHALLENGE");
   await field.fill(String(v));
  }
  await page.locator("#wp-submit").click({timeout:90000});
 }
 await page.goto(wp+"/wp-admin/post.php?post=84439&action=edit",{waitUntil:"domcontentloaded",timeout:60000});
 if(page.url().includes("wp-login")||!(await page.locator("#adminmenu").count()))
  throw Error("PSE_WORDPRESS_ADMIN_AUTH_FAILED");
 const nonce=await page.evaluate(async()=>window.wpApiSettings?.nonce||
    await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"})
     .then(r=>r.ok?r.text():Promise.reject(Error("NO_REST_NONCE"))));
 if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error("NONCE_UNAVAILABLE");
 const api=async(path,method="GET",body)=>page.evaluate(async({path,method,body,nonce})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",headers:{
   "X-WP-Nonce":nonce,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json().catch(()=>null)};
 },{path,method,body,nonce});
 const get=()=>api("/wp-json/wp/v2/posts/84439?context=edit&_fields=id,title,slug,status,content,categories,acf,featured_media");
 const before=await get();
 const post=before.data;
 if(before.status!==200||post?.id!==84439||post?.status!=="publish"||
  post?.slug!=="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027"||
  !post?.categories?.includes(1746)||!post?.categories?.includes(1742)||
  !String(post?.title?.raw||post?.title?.rendered).includes("Hội nghị tổng kết công tác Đảng")||
  post?.acf?.action!=="PostDetails"||post?.acf?.key!=="ssr-post")
  throw Error("POST_IDENTITY_OR_CATEGORY_CHANGED");
 const original=String(post.content?.raw||"");
 if(!original.includes("Ngày 15/12/2026")||
  !original.includes("phát triển chung của PVFCCo"))
  throw Error("ARTICLE_SOURCE_TEXT_UNEXPECTED");
 const photoByName=new Map(photos.map(p=>[p.file,p]));
 const found=new Set();
 const changed=original.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi,figure=>{
  const matches=photos.filter(x=>figure.includes(x.file));
  if(!matches.length)return figure;
  if(matches.length!==1||found.has(matches[0].file))throw Error("PHOTO_FIGURE_BOUNDARY_AMBIGUOUS");
  const p=matches[0];found.add(p.file);
  if(/<img\b[^>]*\bstyle\s*=/.test(figure))throw Error("PHOTO_ALREADY_HAS_STYLE_REQUIRES_REVIEW_"+p.file);
  return figure
   .replace(/<figure\b([^>]*)>/i,(_,attrs)=>{
     if(/\bstyle\s*=/.test(attrs))throw Error("FIGURE_ALREADY_HAS_STYLE_"+p.file);
     return '<figure'+attrs+' style="width:100%;max-width:650px;margin:1.5rem auto;">';
   })
   .replace(/<img\b([^>]*)>/i,(_,attrs)=>{
     if(!attrs.includes(p.file))throw Error("PHOTO_IMG_IDENTITY_MISMATCH_"+p.file);
     if(/\bwidth\s*=|\bheight\s*=/.test(attrs))throw Error("EXISTING_DIMENSIONS_REVIEW_"+p.file);
     const slash=/\/\s*$/.test(attrs)?" /":"";
     return '<img'+attrs.replace(/\/\s*$/,"")+
       ' width="'+p.width+'" height="'+p.height+
       '" style="width:100%;max-width:'+p.width+'px;height:auto;object-fit:contain;"'+slash+'>';
   });
 });
 if(found.size!==5||photos.some(x=>!found.has(x.file)))
  throw Error("PHOTO_COUNT_OR_IDENTITY_MISMATCH_"+found.size);
 report.phase="SOURCE_READBACK_VERIFIED";
 if(changed!==original){
  const saved=await api("/wp-json/wp/v2/posts/84439","POST",{content:changed});
  if(saved.status!==200||saved.data?.id!==84439)
   throw Error("TARGETED_CONTENT_UPDATE_FAILED_"+saved.status);
  report.changed=1;
 }else report.unchanged=1;
 const after=await get();
 const content=String(after.data?.content?.raw||"");
 if(after.status!==200||after.data?.status!=="publish"||
  after.data?.slug!==post.slug||
  after.data?.featured_media!==post.featured_media||
  JSON.stringify(after.data?.categories)!==JSON.stringify(post.categories)||
  (after.data?.title?.raw||after.data?.title?.rendered)!==
   (post.title?.raw||post.title?.rendered)||
  photos.some(x=>!content.includes('max-width:'+x.width+'px')||!content.includes(x.file))||
  !content.includes("Ngày 15/12/2026")||!content.includes("phát triển chung của PVFCCo"))
  throw Error("UPDATED_CONTENT_OR_OWNERSHIP_READBACK_FAILED");
 // Compare every non-image text node before and after: no article copy changes.
 const extract=html=>html.replace(/<[^>]+>/g,"").replace(/&(?:nbsp|amp|lt|gt|quot);/g," ").replace(/\s+/g," ").trim();
 if(extract(original)!==extract(content))throw Error("ARTICLE_TEXT_CHANGED");
 report.status="PASS";report.phase="WP_POST_NO_UPSCALE_UPDATED";
 console.log("PSE_CONFERENCE_NO_UPSCALE_PASS="+JSON.stringify(report));
}catch(e){
 report.status="FAIL";report.error=String(e?.message||e).slice(0,500);
 console.error("PSE_CONFERENCE_NO_UPSCALE_FAIL="+report.error);
 process.exitCode=1;
}finally{
 await mkdir("artifacts/pse-conference-no-upscale",{recursive:true});
 await writeFile("artifacts/pse-conference-no-upscale/report.json",JSON.stringify(report,null,2)+"\n");
 await browser?.close();
}