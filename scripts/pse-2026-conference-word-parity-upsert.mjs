/**
 * PSE 2026 conference post: owner's Word-to-WordPress fidelity repair.
 * Exact existing post 84439, exact 5 original JPEGs, no media creation.
 * Read-only on source changes; apply only via guarded request marker + Updraft backup.
 */
import {chromium,request} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";

const wp="https://admin.pse.vn",front="https://pse.vn",id=84439;
const oldSlug="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027";
const newSlug="diem-tin-hn-tong-ket-2026-pse";
const title="Điểm tin - HN tổng kết 2026 - PSE";
const applyMessage="cms(pse): correct conference Word layout title slug and old URL redirect";
const event=process.env.GITHUB_EVENT_PATH?JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,"utf8")):{};
const apply=String(event?.head_commit?.message||"").split("\n")[0]===applyMessage;
if(process.env.GITHUB_REPOSITORY!=="ngocnhanvo/psevn-actions"||process.env.GITHUB_REF!=="refs/heads/main")throw Error("WRONG_REPO_OR_BRANCH");
const marker=(await readFile(".pse-2026-conference-word-parity-request","utf8")).trim();
if(apply && (marker!=="APPLY=WP_POST_84439;WORD_FILE=Điểm tin - HN tổng kết 2026 - PSE.docx;SLUG=diem-tin-hn-tong-ket-2026-pse;BACKUP=VERIFIED" || process.env.PSE_HOI_NGHI_DB_BACKUP!=="yes"))
  throw Error("OWNER_REQUEST_OR_UPDRAFT_BACKUP_MISSING");
const raw=JSON.parse(await readFile("requests/pse-2026-hoi-nghi-tong-ket.json","utf8"));
if(raw.schema!=="pse-owner-2026-conference-v1"||raw.blocks.length!==29||raw.images.length!==5||
  raw.slug!==oldSlug||raw.product_lang!=="vi"||JSON.stringify(raw.categories)!=="[1742,1746]")throw Error("WORD_SOURCE_MANIFEST_CHANGED");
if(!String(raw.blocks?.[4]?.v||"").includes("ông Nguyễn Ngọc Anh – Ủy viên Ban Thường vụ Đảng ủy, Thành viên HĐQT; bà Võ Thị Thanh Ngọc – Thành viên HĐQT; ông Triệu Quốc Tuấn – Thành viên HĐQT;"))
  throw Error("CORRECTED_LEADERSHIP_GUEST_ORDER_MISSING");
const names=["toan-canh","nguyen-cao-khai","vo-ngoc-phuong","khen-thuong","phat-dong"];
const sha=[
"32283939956cc191c5feeeb85f5018f701900eb0b6b493b0934b7f1a176e736e",
"6f50fecbabf64a7a3fb0647168fe4f40c26fed03e895b620323ed1dc043e5fe8",
"5a33c1ae665f04297129008626c295e13f411f8cc880e52c900aa6d575a4f4af",
"52952740ac5bb6a56a9a556a006c4dee8b0ee10d3f639a8c913859a746c1a260",
"543c41fdbd517c9b30147f03e208a0b5b64183196610760835967993e9b3097e"
];
const size=[[1527,709],[1232,822],[1289,859],[1382,921],[1527,981]];
const mediaNames=names.map(n=>"pse-hoi-nghi-tong-ket-2026-"+n+".jpeg");
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const clean=s=>String(s||"").replace(/<[^>]*>/g,"").replace(/&[^;]+;/g," ").replace(/\s+/g," ").trim();
const acfLang=p=>typeof p?.acf?.product_lang==="object"?p.acf.product_lang.value:p?.acf?.product_lang;
const description="Phú Mỹ – Đông Nam Bộ tổng kết công tác Đảng, hoạt động kinh doanh năm 2026, triển khai nhiệm vụ 2027 và tổ chức Hội nghị Người lao động năm 2027.";
if(description.length>200)throw Error("SEO_DESCRIPTION_TOO_LONG");
const br=raw.blocks, sections=[3,6,15,21];
const paragraphs=[0,1,4,5,7,8,9,11,12,13,16,17,18,19,20,22,23,25,27,28];
const originalBullet=new Set([4,5,7,8,9,11,12,13,18,19,20,23]);
const order=[0,1,3,4,5,6,7,8,9,11,12,13,15,16,17,18,19,20,21,22,23,25,27,28];
if(order.length!==24||order.some((i)=>!sections.includes(i)&&!paragraphs.includes(i)))throw Error("WORD_PARAGRAPH_MAP_BROKEN");
// Keep the exact five <img> sources already attached to native Post 84439.
// Only rearrange Word blocks and align image captions; never create/resize images.
function buildBody(sourceFigures){
 const figure=n=>{
   let source=sourceFigures[n];
   if(!source||!source.includes("<img"))throw Error("MISSING_EXISTING_IMAGE_"+n);
   source=source.replace(/<figure\b[^>]*>/i,'<figure class="wp-block-image pse-word-picture" style="text-align:center;max-width:900px;margin:20px auto 8px;">');
   if(/<figcaption\b[^>]*>/i.test(source)){
     source=source.replace(/<figcaption\b[^>]*>/i,'<figcaption class="pse-caption-text-center" style="text-align:center;margin-top:6px;">');
   }else source=source.replace(/<\/figure>/i,'<figcaption class="pse-caption-text-center" style="text-align:center;margin-top:6px;">'+esc(raw.images[n].caption)+'</figcaption></figure>');
   // Source JPEG and all <img> attributes remain unchanged.
   return source;
 };
 const articleTitle=raw.title;
 const htmlParts=[
 '<p class="pse-word-motto" style="text-align:center;color:#ce1616;font-weight:700;font-size:1.14em;margin:4px 0 18px;">CHỦ ĐỘNG – ĐỔI MỚI – HIỆU QUẢ - PHÁT TRIỂN BỀN VỮNG</p>',
 figure(0),
 '<h2 class="pse-word-original-headline" style="text-align:center;font-weight:700;margin:18px 0 12px;">'+esc(articleTitle)+'</h2>'
 ];
 for(const i of order){
  const b=br[i];
  if(sections.includes(i)){
   if(b.t!=="h")throw Error("WORD_SECTION_TYPE_MISMATCH_"+i);
   htmlParts.push('<h3 class="pse-word-section" style="text-align:center;font-weight:700;margin:12px 0 5px;">'+esc(b.v)+'</h3>');
  }else{
   if(!["p","li"].includes(b.t))throw Error("WORD_PARAGRAPH_TYPE_MISMATCH_"+i);
   const bullet=originalBullet.has(i);
   htmlParts.push('<p class="pse-word-paragraph" style="text-align:justify;margin:0 0 4px;'+(bullet?'padding-left:1.2em;text-indent:-1.2em;':'')+'">'+(bullet?'-&nbsp;&nbsp;':'')+esc(b.v)+'</p>');
  }
 }
 for(const n of [1,2,3,4])htmlParts.push(figure(n));
 return htmlParts.join("\n");
}
const browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:960}});
const page=await context.newPage();const http=await request.newContext({timeout:60000});
const report={schema:"pse-conference-word-parity-2026-v1",mode:apply?"APPLY":"AUDIT",post:id,oldSlug,newSlug,title,photoCount:5,postUpdated:false,redirectCreated:false,before:null,after:null,issues:[],started:new Date().toISOString()};
let nonce="";
const api=(path,method="GET",data)=>page.evaluate(async({path,method,data,nonce})=>{
  const res=await fetch(path,{method,credentials:"same-origin",cache:"no-store",headers:{"X-WP-Nonce":nonce,Accept:"application/json",...(data?{"Content-Type":"application/json"}:{})},...(data?{body:JSON.stringify(data)}:{})});
  return{status:res.status,data:await res.json().catch(()=>null),pages:Number(res.headers.get("X-WP-TotalPages")||1)};
},{path,method,data,nonce});
try{
 if(!process.env.WP_ADMIN_USERNAME||!process.env.WP_ADMIN_PASSWORD)throw Error("WP_ADMIN_AUTH_MISSING");
 await page.goto(wp+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const t=(await page.locator("#loginform").innerText()).slice(0,800);
  const m=t.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||t.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m){const a=+m[1],b=+m[3],v=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
    const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
    if(!await field.count())throw Error("WP_LOGIN_CAPTCHA_UNSUPPORTED");
    await field.fill(String(v));
  }
  await page.locator("#wp-submit").click({timeout:90000});
 }
 await page.goto(wp+"/wp-admin/post.php?post="+id+"&action=edit",{waitUntil:"domcontentloaded",timeout:60000});
 if(page.url().includes("wp-login")||!await page.locator("#adminmenu").count())throw Error("WORDPRESS_AUTH_NOT_AVAILABLE");
 nonce=await page.evaluate(async()=>window.wpApiSettings?.nonce||
   (await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"})).text());
 if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error("INVALID_WP_NONCE");
 const post=await api("/wp-json/wp/v2/posts/"+id+"?context=edit&_fields=id,status,title,slug,content,acf,featured_media,categories,pse_seo_description,date,excerpt,link");
 const p=post.data;
 console.log("PSE_CONF_IDENTITY_READONLY="+JSON.stringify({http:post.status,id:p?.id,slug:p?.slug,status:p?.status,
  cats:p?.categories,lang:p?.acf?.product_lang,key:p?.acf?.key,featured:p?.featured_media,postFields:Object.keys(p||{}).sort()}));
 if(post.status!==200||p?.id!==id||p.status!=="publish"||![oldSlug,newSlug].includes(p.slug)||
   JSON.stringify(p.categories?.slice().sort((a,b)=>a-b))!==JSON.stringify([1742,1746])||
   acfLang(p)!=="vi"||p.acf?.key!=="ssr-post"||!Number(p.featured_media))throw Error("POST_IDENTITY_OR_LOCALE_CHANGED");
 const existingBody=String(p.content?.raw||"");
 if(!existingBody.includes("Ngày 15/12/2026")||!existingBody.includes("phát triển chung của PVFCCo"))throw Error("CURRENT_BODY_NOT_VERIFIED_CONFERENCE");
 const checkCollision=await api("/wp-json/wp/v2/posts?context=edit&status=any&slug="+newSlug+"&per_page=20&_fields=id,slug");
 if(checkCollision.status!==200||!Array.isArray(checkCollision.data)||checkCollision.data.some(x=>x.id!==id))throw Error("NEW_SLUG_ALREADY_USED");
 const currentTitle=clean(p.title?.raw||p.title?.rendered);
 if(p.slug===oldSlug && currentTitle!==clean(raw.title))throw Error("EXISTING_POST_TITLE_CHANGED_UNEXPECTEDLY");
 if(p.slug===newSlug && currentTitle!==title)throw Error("NEW_SLUG_POST_TITLE_MISMATCH");
 report.before={slug:p.slug,title:currentTitle,featured:p.featured_media,categories:p.categories,lang:acfLang(p),chars:existingBody.length,seo:p.pse_seo_description||"",date:p.date};
 const originalFigures=(existingBody.match(/<figure\b[\s\S]*?<\/figure>/gi)||[]);
 console.log("PSE_CONF_SOURCE_PHOTOS="+JSON.stringify(originalFigures.map((fig,i)=>{
   const src=fig.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1]||"";
   const cap=clean(fig.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1]||"");
   return {index:i,filename:src.split("/").at(-1),caption:cap.slice(0,100),preserve:fig.includes('data-pse-preserve-original="true"')};
 })));
 if(originalFigures.length!==5)throw Error("CURRENT_ARTICLE_MUST_HAVE_EXACTLY_FIVE_FIGURES");
 const matched=names.map(name=>originalFigures.filter(fig=>fig.includes("pse-hoi-nghi-tong-ket-2026-"+name)));
 if(matched.some(x=>x.length!==1))throw Error("CURRENT_PUBLISHED_PHOTO_IDENTITY_NOT_UNIQUE");
 const sources=matched.map(x=>x[0]);
 const srcUrls=sources.map(fig=>fig.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1]||"");
 if(srcUrls.some(x=>!x))throw Error("PHOTO_SRC_MISSING");
 const parsedSources=srcUrls.map(x=>new URL(x,wp));
 for(const u of parsedSources)if(u.origin!==wp||!u.pathname.startsWith("/wp-content/uploads/2026/12/")||!/\.jpe?g$/i.test(u.pathname))
   throw Error("CURRENT_IMAGES_NOT_ORIGINAL_WORDPRESS_JPEGS");
 const imageProof=[];
 for(let n=0;n<names.length;n++){
  const res=await http.get(parsedSources[n].href,{failOnStatusCode:false});
  if(res.status()!==200)throw Error("EXISTING_ORIGINAL_PHOTO_MISSING_"+names[n]+"_HTTP_"+res.status());
  const rawBytes=await res.body();
  if(rawBytes.length<10000)throw Error("CURRENT_ORIGINAL_PHOTO_TOO_SMALL_"+names[n]);
  const digest=createHash("sha256").update(rawBytes).digest("hex");
  imageProof.push({name:names[n],filename:parsedSources[n].pathname.split("/").at(-1),sha256:digest,bytes:rawBytes.length});
 }
 const featuredInfo=await api("/wp-json/wp/v2/media/"+p.featured_media+"?context=edit&_fields=id,source_url,media_details,mime_type");
 const fm=featuredInfo.data;
 if(featuredInfo.status!==200||fm?.id!==p.featured_media||fm?.mime_type!=="image/jpeg"||
    new URL(fm.source_url,wp).pathname!==parsedSources[0].pathname||
    +fm?.media_details?.width<640||+fm?.media_details?.height<300)
    throw Error("FEATURED_IS_NOT_ORIGINAL_WORD_TOP_PHOTO");
 const body=buildBody(sources);
 const actualNames=imageProof.map(x=>x.filename);
 const positions=actualNames.map(name=>body.indexOf(name));
 if(positions.some(x=>x<0)||positions.some((v,i)=>i&&v<=positions[i-1])||
    positions[0]>body.indexOf("pse-word-original-headline")||
    positions[1]<body.indexOf("đóng góp tích cực"))throw Error("WORD_FIGURE_ORDER_OR_PLACEMENT_INVALID");
 report.images=imageProof.map(x=>({name:x.name,filename:x.filename,sha256:x.sha256.slice(0,12),bytes:x.bytes}));
 report.mediaSourcePaths=parsedSources.map(u=>u.pathname);
 // Read existing exact redirects (bounded pages) to prevent double route creation.
 const redirectPath="/wp-json/wp/v2/chuyen-huong-link?context=edit&status=any&per_page=100&_fields=id,status,acf";
 const first=await api(redirectPath);
 if(first.status!==200||!Array.isArray(first.data)||first.pages>15)throw Error("REDIRECT_REGISTRY_UNAVAILABLE");
 const routes=[...first.data];for(let i=2;i<=first.pages;i++){const x=await api(redirectPath+"&page="+i);if(x.status!==200||!Array.isArray(x.data))throw Error("REDIRECT_REGISTRY_PAGE_FAILED");routes.push(...x.data)}
 const oldPath="/"+oldSlug,newPath="/"+newSlug;
 const conflicts=routes.filter(x=>x.status!=="trash"&&x.acf?.from_link===oldPath);
 if(conflicts.some(x=>x.acf?.to_link!==newPath||x.acf?.type!=="301"||x.acf?.match_type!=="Exact"))throw Error("EXISTING_OLD_URL_REDIRECT_CONFLICT");
 if(conflicts.length>1)throw Error("DUPLICATE_OLD_URL_REDIRECT");
 report.previousRedirect=conflicts.map(x=>({id:x.id,to:x.acf?.to_link,status:x.status,enabled:x.acf?.enable}));
 if(!apply){
  console.log("PSE_CONFERENCE_WORD_PARITY_AUDIT="+JSON.stringify({post:report.before,newSlug,paragraphs:order.length,photos:5,redirs:report.previousRedirect,meta:!!p.pse_seo_description,noWrites:true}));
 } else {
  const same=existingBody===body && p.slug===newSlug && currentTitle===title && p.pse_seo_description===description;
  if(!same){
    const update=await api("/wp-json/wp/v2/posts/"+id,"POST",{
      title,slug:newSlug,content:body,featured_media:p.featured_media,
      pse_seo_description:description
    });
    if(update.status!==200||update.data?.id!==id||update.data?.slug!==newSlug)throw Error("WORDPRESS_POST_UPDATE_FAILED_"+update.status);
    report.postUpdated=true;
  }
  if(!conflicts.length){
    const added=await api("/wp-json/wp/v2/chuyen-huong-link","POST",{
      title:"SEO 301 - "+oldPath,
      status:"publish",
      acf:{from_link:oldPath,to_link:newPath,type:"301",match_type:"Exact",enable:true}
    });
    if(added.status!==201||!added.data?.id)throw Error("WORDPRESS_OLD_SLUG_REDIRECT_FAILED_"+added.status);
    report.redirectCreated=true;report.redirectId=added.data.id;
  }else if(conflicts[0].status!=="publish"||conflicts[0].acf.enable!==true){
    const updated=await api("/wp-json/wp/v2/chuyen-huong-link/"+conflicts[0].id,"POST",{status:"publish",acf:{...conflicts[0].acf,enable:true}});
    if(updated.status!==200||updated.data?.status!=="publish")throw Error("WORDPRESS_EXISTING_REDIRECT_ACTIVATION_FAILED");
    report.redirectUpdated=true;
  }
 }
 const final=await api("/wp-json/wp/v2/posts/"+id+"?context=edit&_fields=id,status,title,slug,content,acf,featured_media,categories,pse_seo_description,date");
 const actual=final.data;
 if(final.status!==200||actual.id!==id||actual.status!=="publish"||actual.featured_media!==p.featured_media||
  JSON.stringify(actual.categories)!==JSON.stringify(p.categories)||actual.date!==p.date||
  acfLang(actual)!=="vi")throw Error("POST_READBACK_PRESERVATION_FAILED");
 if(apply){
  if(actual.slug!==newSlug||clean(actual.title.raw||actual.title.rendered)!==title||
     actual.pse_seo_description!==description||!actual.content?.raw.includes("pse-word-original-headline"))
    throw Error("POST_WORD_PARITY_READBACK_FAILED");
  const restored=String(actual.content.raw);
  const actualIndexes=report.images.map(x=>restored.indexOf(x.filename));
  if(actualIndexes.some(i=>i<0)||actualIndexes.some((v,i)=>i&&v<=actualIndexes[i-1])||
     actualIndexes[0]>restored.indexOf("pse-word-original-headline")||
     actualIndexes[1]<restored.indexOf("đóng góp tích cực"))
    throw Error("POST_READBACK_IMAGE_ORDER_FAILED");
  if((restored.match(/<figure\b/g)||[]).length!==5||
    (restored.match(/data-pse-preserve-original="true"/g)||[]).length!==5)
    throw Error("ORIGINAL_JPEG_MARKER_COUNT_FAILED");
 }
 report.after={slug:actual.slug,title:clean(actual.title.raw||actual.title.rendered),seo:actual.pse_seo_description||"",featured:actual.featured_media,lang:acfLang(actual),chars:String(actual.content.raw||"").length};
 report.status=apply?"APPLY_PASS":"AUDIT_PASS";
 console.log("PSE_CONFERENCE_WORD_PARITY_RESULT="+JSON.stringify({status:report.status,mode:report.mode,before:report.before,after:report.after,images:5,update:report.postUpdated,redirectCreated:report.redirectCreated,redirectId:report.redirectId,noPhotoMutation:true}));
}catch(e){report.status="FAIL";report.issues.push(String(e?.message||e).slice(0,600));console.error("PSE_CONFERENCE_WORD_PARITY_FAIL="+report.issues.at(-1));process.exitCode=1;
}finally{await mkdir("artifacts/pse-2026-conference-word-parity",{recursive:true});await writeFile("artifacts/pse-2026-conference-word-parity/report.json",JSON.stringify(report,null,2)+"\n");await http.dispose();await browser.close();}
