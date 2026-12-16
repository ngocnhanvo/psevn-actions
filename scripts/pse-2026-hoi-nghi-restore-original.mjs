/**
 * Replace the 5 compressed conference WebP images with the exact original JPEG
 * bytes extracted from the owner-supplied Word file.
 * Only native WordPress Post 84439, its 5 original Media records, and its
 * featured_media may be written. No unrelated content, no automatic Astro build.
 */
import {chromium,request} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";

const repo="ngocnhanvo/psevn-actions";
const marker=(await readFile(".pse-2026-hoi-nghi-restore-original-request","utf8")).trim();
const event=JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,"utf8"));
if(process.env.GITHUB_REPOSITORY!==repo||
   process.env.GITHUB_REF!=="refs/heads/main"||
   event.head_commit?.message?.split("\n")[0]!=="cms(pse): restore five original conference JPEGs"||
   marker.split("\n")[0]!=="PUBLISH=RESTORE_ORIGINAL_JPEG;POST=84439;MEDIA=5;BACKUP=REQUIRED"||
   process.env.PSE_CONFERENCE_JPEG_BACKUP_VERIFIED!=="yes")
  throw Error("PSE_CONFERENCE_ORIGINAL_MEDIA_WRITE_NOT_AUTHORIZED");

const manifest=JSON.parse(await readFile("requests/pse-2026-hoi-nghi-tong-ket.json","utf8"));
if(manifest.schema!=="pse-owner-2026-conference-v1"||manifest.images?.length!==5||
 JSON.stringify(manifest.categories)!==JSON.stringify([1742,1746])||
 manifest.slug!=="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027")
 throw Error("PSE_CONFERENCE_MANIFEST_MISMATCH");

const defs=[
 ["toan-canh",1527,709,438854,"32283939956cc191c5feeeb85f5018f701900eb0b6b493b0934b7f1a176e736e"],
 ["nguyen-cao-khai",1232,822,338274,"6f50fecbabf64a7a3fb0647168fe4f40c26fed03e895b620323ed1dc043e5fe8"],
 ["vo-ngoc-phuong",1289,859,365050,"5a33c1ae665f04297129008626c295e13f411f8cc880e52c900aa6d575a4f4af"],
 ["khen-thuong",1382,921,433805,"52952740ac5bb6a56a9a556a006c4dee8b0ee10d3f639a8c913859a746c1a260"],
 ["phat-dong",1527,981,601305,"543c41fdbd517c9b30147f03e208a0b5b64183196610760835967993e9b3097e"]
];
const images=[];
for(let i=0;i<defs.length;i++){
 const [key,width,height,size,sha256]=defs[i];
 const name="pse-hoi-nghi-tong-ket-2026-"+key+".jpeg";
 const bytes=await readFile("assets/pse-hoi-nghi-2026-original/"+name);
 if(bytes.length!==size||!bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))||
  createHash("sha256").update(bytes).digest("hex")!==sha256)
   throw Error("ORIGINAL_JPEG_BYTES_DIFFER_FROM_WORD_"+name);
 if(manifest.images[i].file!=="pse-hoi-nghi-tong-ket-2026-"+key+".webp")
  throw Error("IMAGE_ORDER_IDENTITY_MISMATCH_"+key);
 images.push({key,name,width,height,size,sha256,bytes,alt:manifest.images[i].alt,
 caption:manifest.images[i].caption,compressed:manifest.images[i].file});
}

const env=Object.fromEntries(String(process.env.ENV_FILE||"").split(/\r?\n/)
 .map(s=>s.trim().replace(/^export\s+/,""))
 .filter(s=>/^(WC_URL|WC_URL_CLIENT)=/.test(s))
 .map(s=>{const i=s.indexOf("=");return[s.slice(0,i),s.slice(i+1).trim().replace(/^['"]|['"]$/g,"")]}));
function origin(v){
 const u=new URL(v);
 if(u.protocol!=="https:"||!u.hostname||u.username||u.password||u.port||
   u.search||u.hash||!["","/"].includes(u.pathname))throw Error("WP_ORIGIN_MALFORMED");
 return u.origin;
}
const wp=origin(env.WC_URL),site=origin(env.WC_URL_CLIENT);
if(wp!=="https://admin.pse.vn"||site!=="https://pse.vn")
 throw Error("PSE_PRODUCTION_ORIGIN_CHANGED");
if(!process.env.WP_ADMIN_USERNAME||!process.env.WP_ADMIN_PASSWORD)
 throw Error("WORDPRESS_AUTH_MISSING");

const report={schema:"pse-2026-conference-original-jpeg-restore-v1",
 status:"STARTED",postId:84439,images:[],mediaCreated:0,mediaReused:0,
 postChanged:false,featuredChanged:false,originalShaVerified:5,
 categories:[1742,1746],wordpress:wp,site,
 started:new Date().toISOString(),phase:"PREFLIGHT"};
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1366,height:900}});
const admin=await ctx.newPage();
let upload;
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
const normalize=s=>String(s||"").replace(/\s+/g," ").trim();
const plain=s=>normalize(String(s||"").replace(/<[^>]+>/g," ").replace(/&nbsp;/g," ")
  .replace(/&amp;/g,"&").replace(/&quot;/g,'"'));
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;");
try{
 await admin.goto(wp+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await admin.locator("#user_login").count()){
  await admin.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await admin.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const text=(await admin.locator("#loginform").innerText()).slice(0,850);
  const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||
   text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){
   const a=+m[1],b=+m[3],v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
   const field=admin.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
   if(!await field.count())throw Error("UNSUPPORTED_WORDPRESS_LOGIN_CHALLENGE");
   await field.fill(String(v));
  }
  await admin.locator("#wp-submit").click({timeout:90000});
 }
 await admin.goto(wp+"/wp-admin/post.php?post=84439&action=edit",
  {waitUntil:"domcontentloaded",timeout:60000});
 if(admin.url().includes("wp-login")||!(await admin.locator("#adminmenu").count()))
  throw Error("WP_ADMIN_LOGIN_NOT_VERIFIED");
 const nonce=await admin.evaluate(async()=>window.wpApiSettings?.nonce||
  await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"})
   .then(r=>r.ok?r.text():Promise.reject(Error("NONCE_UNAVAILABLE"))));
 if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error("WP_REST_NONCE_MALFORMED");
 const api=async(path,method="GET",data)=>admin.evaluate(async({path,method,data,nonce})=>{
  const r=await fetch(path,{method,cache:"no-store",credentials:"same-origin",
   headers:{"X-WP-Nonce":nonce,Accept:"application/json",...(data?{"Content-Type":"application/json"}:{})},
   ...(data?{body:JSON.stringify(data)}:{})});
  return {status:r.status,data:await r.json().catch(()=>null)};
 },{path,method,data,nonce});
 const postPath="/wp-json/wp/v2/posts/84439?context=edit&_fields=id,slug,title,content,categories,status,acf,featured_media,link";
 const prior=await api(postPath);
 const p=prior.data;
 if(prior.status!==200||p?.id!==84439||p.status!=="publish"||
  p.slug!==manifest.slug||
  !p.categories?.includes(1742)||!p.categories?.includes(1746)||
  normalize(p.title?.raw||p.title?.rendered)!==normalize(manifest.title)||
  p.acf?.action!=="PostDetails"||p.acf?.key!=="ssr-post"||
  (p.acf?.product_lang?.value??p.acf?.product_lang)!=="vi")
  throw Error("WP_CONFERENCE_ARTICLE_IDENTITY_CHANGED");
 const original=String(p.content?.raw||"");
 if(!original.includes("Ngày 15/12/2026")||
    !original.includes("phát triển chung của PVFCCo"))
   throw Error("CONFERENCE_BODY_SOURCE_MISMATCH");
 if(images.some(i=>!original.includes(i.compressed)&&!original.includes(i.name)))
   throw Error("EXISTING_ARTICLE_PHOTO_MISSING");
 const [c,parent]=await Promise.all([
   api("/wp-json/wp/v2/categories/1746?_fields=id,slug,parent"),
   api("/wp-json/wp/v2/categories/1742?_fields=id,slug")
 ]);
 if(c.status!==200||c.data?.slug!=="tin-tong-hop"||c.data?.parent!==1742||
  parent.status!==200||parent.data?.slug!=="tin-cong-ty")
  throw Error("CATEGORY_BOUNDARY_CHANGED");
 report.phase="PREFLIGHT_PASS";

 upload=await request.newContext({storageState:await ctx.storageState(),timeout:70000});
 async function mediaFind(filename){
  const r=await api("/wp-json/wp/v2/media?context=edit&search="+
   encodeURIComponent(filename.replace(/\.jpeg$/,""))+
   "&per_page=100&_fields=id,source_url,media_details,mime_type,alt_text");
  if(r.status!==200||!Array.isArray(r.data))throw Error("WP_MEDIA_LOOKUP_FAILED_"+filename);
  const exact=r.data.filter(m=>String(m.media_details?.file||"").split("/").at(-1)===filename);
  if(exact.length>1)throw Error("WP_MEDIA_DUPLICATE_FILENAME_"+filename);
  return exact[0]||null;
 }
 for(const image of images){
  let media=await mediaFind(image.name);
  if(!media){
   let response;
   try{
    response=await upload.post(wp+"/wp-json/wp/v2/media",{
     data:image.bytes,timeout:70000,headers:{
      "X-WP-Nonce":nonce,"Accept":"application/json",
      "Content-Disposition":'attachment; filename="'+image.name+'"',
      "Content-Type":"image/jpeg","Origin":wp,"Referer":wp+"/wp-admin/"}
    });
   }catch(e){
    console.warn("ORIGINAL_JPEG_UPLOAD_TRANSPORT_UNCERTAIN="+image.name);
    for(let attempt=1;attempt<=6&&!media;attempt++){
      await sleep(attempt*2000);
      media=await mediaFind(image.name);
    }
    if(!media)throw Error("ORIGINAL_JPEG_UPLOAD_UNVERIFIED_"+image.name);
   }
   if(response){
    const data=await response.json().catch(()=>null);
    if(response.status()!==201||!Number.isSafeInteger(Number(data?.id))||Number(data.id)<1)
      throw Error("ORIGINAL_JPEG_UPLOAD_FAILED_"+image.name+"_HTTP_"+response.status());
    media=await mediaFind(image.name);
    if(Number(media?.id)!==Number(data.id))
      throw Error("ORIGINAL_JPEG_MEDIA_READBACK_MISSING_"+image.name);
   }
   report.mediaCreated++;
  }else report.mediaReused++;
  if(media.mime_type!=="image/jpeg")throw Error("WP_MEDIA_NOT_JPEG_"+image.name);
  const url=new URL(String(media.source_url||""),wp);
  if(url.origin!==wp||!url.pathname.startsWith("/wp-content/uploads/"))
   throw Error("WP_MEDIA_URL_NOT_NATIVE_"+image.name);
  const downloaded=await upload.get(url.href,{timeout:50000,failOnStatusCode:false});
  if(downloaded.status()!==200||
   createHash("sha256").update(await downloaded.body()).digest("hex")!==image.sha256)
   throw Error("WP_IMAGE_ORIGINAL_SHA_MISMATCH_"+image.name);
  if(media.alt_text!==image.alt){
   const update=await api("/wp-json/wp/v2/media/"+media.id,"POST",{alt_text:image.alt});
   if(update.status!==200||update.data?.alt_text!==image.alt)
    throw Error("WP_MEDIA_ALT_UPDATE_FAILED_"+image.name);
  }
  image.id=Number(media.id);
  image.url=url.href;
  report.images.push({name:image.name,id:image.id,originalWidth:image.width,
   originalHeight:image.height,size:image.size,sha256:image.sha256,
   source_url:image.url,reused:!!media});
  console.log("PSE_ORIGINAL_JPEG_MEDIA_PASS="+JSON.stringify({
   file:image.name,id:image.id,sourceBytesVerified:image.size,
   originalDimensions:image.width+"x"+image.height}));
 }
 if(report.images.length!==5)throw Error("PSE_FIVE_JPEG_MEDIA_NOT_COMPLETE");
 report.phase="FIVE_SOURCE_JPEGS_MEDIA_VERIFIED";

 const replaced=new Set();
 const content=original.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi,figure=>{
  const img=images.filter(i=>figure.includes(i.compressed)||figure.includes(i.name));
  if(img.length===0)return figure;
  if(img.length!==1||replaced.has(img[0].name))
   throw Error("CONFERENCE_FIGURE_BOUNDARY_AMBIGUOUS");
  const image=img[0];replaced.add(image.name);
  if(!/<img\b[^>]*>/i.test(figure)||!/<figcaption\b/i.test(figure))
   throw Error("CONFERENCE_FIGURE_MISSING_IMG_OR_CAPTION_"+image.name);
  // Native pixel data can be used up to its original dimensions. A 900px
  // article width is intentionally below all five original image widths and
  // below the PSE frontend's 1024px optimized image request size.
  const maxWidth=Math.min(image.width,900);
  return figure
   .replace(/<figure\b[^>]*>/i,
    '<figure class="wp-block-image" style="width:100%;max-width:'+maxWidth+'px;margin:1.5rem auto;">')
   .replace(/<img\b[^>]*>/i,
    '<img src="'+esc(image.url)+'" alt="'+esc(image.alt)+
    '" width="'+image.width+'" height="'+image.height+
    '" loading="lazy" decoding="async" style="width:100%;max-width:'+maxWidth+
    'px;height:auto;object-fit:contain;" />');
 });
 if(replaced.size!==5||images.some(i=>!replaced.has(i.name))||
  images.some(i=>content.includes(i.compressed)))
  throw Error("CONFERENCE_FIVE_FIGURES_NOT_EXACTLY_REPLACED");
 if(plain(content)!==plain(original))throw Error("CONFERENCE_ARTICLE_TEXT_CHANGED");
 const newFeatured=images[0].id;
 if(content!==original||Number(p.featured_media)!==newFeatured){
  const updated=await api("/wp-json/wp/v2/posts/84439","POST",{
   content,featured_media:newFeatured});
  if(updated.status!==200||updated.data?.id!==84439||
   Number(updated.data.featured_media)!==newFeatured)
   throw Error("WP_POST_JPEG_REPLACE_FAILED_HTTP_"+updated.status);
  report.postChanged=content!==original;
  report.featuredChanged=Number(p.featured_media)!==newFeatured;
 }
 const after=await api(postPath);
 const saved=String(after.data?.content?.raw||"");
 if(after.status!==200||after.data?.id!==84439||
  after.data?.status!=="publish"||
  after.data?.slug!==manifest.slug||
  normalize(after.data?.title?.raw||after.data?.title?.rendered)!==normalize(manifest.title)||
  after.data?.acf?.action!=="PostDetails"||
  after.data?.acf?.key!=="ssr-post"||(after.data?.acf?.product_lang?.value??after.data?.acf?.product_lang)!=="vi"||
  !after.data?.categories?.includes(1742)||!after.data?.categories?.includes(1746)||
  Number(after.data?.featured_media)!==newFeatured||
  images.some(i=>!saved.includes(i.url)||!saved.includes('max-width:900px')))
  throw Error("PSE_CONFERENCE_ORIGINAL_PUBLICATION_READBACK_FAILED");
 if(plain(saved)!==plain(original))throw Error("WP_CONFERENCE_TEXT_DIFFERENT_AFTER_REWRITE");
 report.status="PASS";report.phase="FIVE_ORIGINAL_JPEGS_PUBLISHED";
 report.post={id:84439,url:after.data.link,status:after.data.status,
  featured_media:newFeatured,categories:after.data.categories};
 console.log("PSE_ORIGINAL_JPEG_RESTORE_PASS="+JSON.stringify({
  postId:84439,images:5,mediaCreated:report.mediaCreated,mediaReused:report.mediaReused,
  originalSHA256Verified:true,articleUnchanged:true,featuredChanged:report.featuredChanged,
  postReadback:true,allMaxDisplayPx:900}));
}catch(e){
 report.status="FAIL";report.error=String(e?.message||e).slice(0,600);
 console.error("PSE_ORIGINAL_JPEG_RESTORE_FAILED="+report.error);
 process.exitCode=1;
}finally{
 await mkdir("artifacts/pse-conference-original-jpegs",{recursive:true});
 await writeFile("artifacts/pse-conference-original-jpegs/report.json",
  JSON.stringify(report,null,2)+"\n");
 await upload?.dispose();
 await browser.close();
}
