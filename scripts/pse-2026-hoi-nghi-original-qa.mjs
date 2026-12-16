/** PSE owner conference native original JPEG release QA. Read-only. */
import {chromium,request} from "playwright";
import {createHash} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";

const specs=[
 ["toan-canh",1527,709,"32283939956cc191c5feeeb85f5018f701900eb0b6b493b0934b7f1a176e736e"],
 ["nguyen-cao-khai",1232,822,"6f50fecbabf64a7a3fb0647168fe4f40c26fed03e895b620323ed1dc043e5fe8"],
 ["vo-ngoc-phuong",1289,859,"5a33c1ae665f04297129008626c295e13f411f8cc880e52c900aa6d575a4f4af"],
 ["khen-thuong",1382,921,"52952740ac5bb6a56a9a556a006c4dee8b0ee10d3f639a8c913859a746c1a260"],
 ["phat-dong",1527,981,"543c41fdbd517c9b30147f03e208a0b5b64183196610760835967993e9b3097e"]
];
const slug="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027";
const site="https://pse.vn",wp="https://admin.pse.vn";
const report={schema:"pse-conference-original-jpeg-prod-qa-v1",status:"STARTED",
 post:84439,slug,media:[],rendered:[],links:[],started:new Date().toISOString()};
const browser=await chromium.launch({headless:true});
const http=await request.newContext({timeout:55000});
try{
 await mkdir("artifacts/pse-conference-original-qa",{recursive:true});
 const p=await http.get(wp+"/wp-json/wp/v2/posts/84439?_fields=id,status,slug,featured_media,categories,content",{
  failOnStatusCode:false});
 const post=p.status()===200?await p.json().catch(()=>null):null;
 if(!post||post.id!==84439||post.status!=="publish"||post.slug!==slug||
  !post.categories?.includes(1746)||!post.categories?.includes(1742))
  throw Error("POST_PUBLISHED_IDENTITY_OR_CATEGORIES_MISMATCH_HTTP_"+p.status());
 const content=String(post.content?.rendered||"");
 const originRes=await http.get(wp+"/wp-json/custom/v1/related-posts-by-slug?slug="+encodeURIComponent(slug)+"&photo_cache_probe=20261216",
   {failOnStatusCode:false});
 const originPayload=await originRes.json().catch(()=>null);
 const originString=JSON.stringify(originPayload?.cur||{});
 for(const host of ["https://admin-pse.webnvn.com","https://www.pse.vn"]){
   const u=host+"/wp-json/custom/v1/related-posts-by-slug?slug="+encodeURIComponent(slug);
   try{
     const check=await http.get(u,{failOnStatusCode:false,timeout:15000});
     const body=await check.text();
     console.log("PSE_CONFERENCE_ALTERNATE_WP_ORIGIN="+JSON.stringify({
       host:new URL(host).hostname,status:check.status(),
       hasOldWebp:body.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.webp"),
       hasNewJpeg:body.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),
       length:body.length
     }));
   }catch(e){console.log("PSE_CONFERENCE_ALTERNATE_WP_ORIGIN="+JSON.stringify({
      host:new URL(host).hostname,error:String(e?.name||"unavailable").slice(0,80)}))}
 }
 const customPlain=await http.get(wp+"/wp-json/custom/v1/related-posts-by-slug?slug="+encodeURIComponent(slug),{
   failOnStatusCode:false});
 const customPlainData=await customPlain.json().catch(()=>null);
 const customPlainText=JSON.stringify(customPlainData?.cur||{});
 const customPlainHeader=customPlain.headers();
 const customNoCache=await http.get(wp+"/wp-json/custom/v1/related-posts-by-slug?slug="+encodeURIComponent(slug),{
   failOnStatusCode:false,headers:{"Cache-Control":"no-cache",Pragma:"no-cache"}});
 const customNoCacheText=JSON.stringify((await customNoCache.json().catch(()=>null))?.cur||{});
 console.log("PSE_CONFERENCE_WP_CUSTOM_CACHE_VARIANTS="+JSON.stringify({
   plainStatus:customPlain.status(),plainJpeg:customPlainText.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),
   plainWebp:customPlainText.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.webp"),
   withProbeJpeg:originString.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),
   noCacheJpeg:customNoCacheText.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),
   age:customPlainHeader.age||"",cache:customPlainHeader["cf-cache-status"]||customPlainHeader["x-cache"]||"",
   cacheControl:customPlainHeader["cache-control"]||""
 }));
 console.log("PSE_CONFERENCE_WP_CONTENT_LAYER="+JSON.stringify({
   nativePostStatus:p.status(),nativePostJpegCount:content.split(".jpeg").length-1,
   nativePostWebpCount:content.split(".webp").length-1,
   customStatus:originRes.status(),customRecordId:originPayload?.cur?.id||null,
   customHasJpeg:originString.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),
   customHasWebp:originString.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.webp")
 }));
 for(const [name,width,height,expected] of specs){
  const filename="pse-hoi-nghi-tong-ket-2026-"+name+".jpeg";
  if(!content.includes(filename)||content.includes(filename.replace(".jpeg",".webp")))
   throw Error("ARTICLE_POST_CONTENT_MISSING_ORIGINAL_"+name);
  const res=await http.get(wp+"/wp-json/wp/v2/media?search="+encodeURIComponent(filename.replace(".jpeg",""))+
    "&per_page=100&_fields=id,source_url,media_details,mime_type", {failOnStatusCode:false});
  if(res.status()!==200)throw Error("PUBLIC_MEDIA_REST_HTTP_"+res.status()+"_"+name);
  const list=await res.json();
  if(!Array.isArray(list))throw Error("PUBLIC_MEDIA_NOT_ARRAY");
  const matches=list.filter(m=>String(m.media_details?.file||"").split("/").at(-1)===filename);
  if(matches.length!==1)throw Error("PUBLIC_MEDIA_IDENTITY_AMBIGUOUS_"+name);
  const media=matches[0];
  if(media.mime_type!=="image/jpeg"||
   Number(media.media_details?.width)!==width||Number(media.media_details?.height)!==height)
   throw Error("MEDIA_DIMENSION_OR_FORMAT_CHANGED_"+name);
  const src=new URL(String(media.source_url||""),wp);
  if(src.origin!==wp||!src.pathname.startsWith("/wp-content/uploads/"))
   throw Error("MEDIA_ORIGIN_NOT_NATIVE_"+name);
  const raw=await http.get(src.href,{failOnStatusCode:false});
  if(raw.status()!==200)throw Error("IMAGE_SOURCE_HTTP_"+raw.status()+"_"+name);
  const bytes=await raw.body();
  if(createHash("sha256").update(bytes).digest("hex")!==expected)
   throw Error("ORIGINAL_JPEG_PUBLIC_SHA256_MISMATCH_"+name);
  // Public frontend must stream exactly the original WordPress attachment
  // bytes. The image-resize WebP endpoint is not acceptable for these marked photos.
  const originalStreamUrl=site+"/api/files/wp-content/uploads/2026/12/"+filename;
  const streamed=await http.get(originalStreamUrl,{failOnStatusCode:false,timeout:55000});
  if(streamed.status()!==200||
   !(String(streamed.headers()["content-type"]||"").toLowerCase().startsWith("image/jpeg")))
   throw Error("PUBLIC_ORIGINAL_JPEG_STREAM_NOT_AVAILABLE_"+name+"_HTTP_"+streamed.status());
  const streamedBytes=await streamed.body();
  if(createHash("sha256").update(streamedBytes).digest("hex")!==expected)
   throw Error("PUBLIC_ORIGINAL_JPEG_BYTE_SHA256_MISMATCH_"+name);
  report.media.push({name,id:media.id,width,height,size:bytes.length,sha256:expected,
   streamedBytes:streamedBytes.length,originalFileStream:true});
 }
 if(Number(post.featured_media)!==report.media[0].id)
   throw Error("HOMEPAGE_FEATURED_MEDIA_NOT_ORIGINAL_JPEG");
 console.log("PSE_2026_ORIGINAL_MEDIA_PUBLIC_SOURCE_PASS="+JSON.stringify({
  images:report.media.map(m=>({name:m.name,width:m.width,height:m.height,sha256:m.sha256.slice(0,12)})),
  featured_media:post.featured_media}));
 const articleUrl=site+"/"+slug;
 for(const probe of [
   ["canonical",articleUrl],
   ["query",articleUrl+"?pse_photo_probe=20261216-original"],
   ["direct_ssr",site+"/ssr/posts/"+slug+"/detail"]
 ]){
   const r=await http.get(probe[1],{timeout:55000,failOnStatusCode:false});
   const raw=await r.text();
   const h=r.headers();
   console.log("PSE_CONFERENCE_ASTRO_RESPONSE_VARIANT="+JSON.stringify({
      name:probe[0],status:r.status(),
      jpeg:raw.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),
      webp:raw.includes("pse-hoi-nghi-tong-ket-2026-toan-canh.webp"),
      age:h.age||"",cache:h["cf-cache-status"]||h["x-cache"]||"",
      cacheControl:h["cache-control"]||"",server:h.server||""
   }));
 }
 for(const viewport of [{name:"desktop",width:1440,height:900},{name:"mobile",width:390,height:844}]){
  const page=await browser.newPage({viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:1});
  const response=await page.goto(articleUrl,{waitUntil:"domcontentloaded",timeout:65000});
  if(response?.status()!==200)throw Error("ARTICLE_PUBLIC_HTTP_"+response?.status());
  await page.locator("h1").first().waitFor({timeout:20000});
  const domEvidence=await page.locator("img").evaluateAll(els=>els.map(el=>({
    src:el.getAttribute("src"),currentSrc:el.currentSrc,
    dataSrc:el.getAttribute("data-src"),srcset:el.getAttribute("srcset")?.slice(0,150)
  })).filter(x=>/pse-hoi-nghi-tong-ket-2026/i.test(
    [x.src,x.currentSrc,x.dataSrc,x.srcset].join(" "))).slice(0,12));
  console.log("PSE_CONFERENCE_ARTICLE_IMG_DOM="+JSON.stringify({viewport:viewport.name,
    imageCount:domEvidence.length,images:domEvidence.map(x=>({
     src:x.src?.slice(0,250),currentSrc:x.currentSrc?.slice(0,250),
     dataSrc:x.dataSrc?.slice(0,250),srcset:x.srcset
    }))}));
  if(viewport.name==="desktop"){
    const bust=await browser.newPage({viewport:{width:1440,height:900}});
    const result=await bust.goto(articleUrl+"?pse_photo_probe=20261216-original",{
      waitUntil:"domcontentloaded",timeout:65000});
    const bustSrcs=await bust.locator("img[src*='pse-hoi-nghi-tong-ket-2026']")
      .evaluateAll(xs=>xs.map(x=>x.getAttribute("src")||"").slice(0,12));
    console.log("PSE_CONFERENCE_FRONTEND_CACHE_BUST_LAYER="+JSON.stringify({
      http:result?.status()||0,jpegCount:bustSrcs.filter(x=>x.includes(".jpeg")).length,
      webpCount:bustSrcs.filter(x=>x.includes(".webp")).length,
      paths:bustSrcs.map(x=>x.slice(-130))}));
    await bust.close();
  }
  const displayed=[];
  for(const [name,width,height] of specs){
    const img=page.locator('img[src*="pse-hoi-nghi-tong-ket-2026-'+name+'.jpeg"]').first();
    if(await img.count()!==1)throw Error("PUBLIC_IMG_NOT_FOUND_"+viewport.name+"_"+name);
    await img.scrollIntoViewIfNeeded({timeout:10000});
    const measured=await img.evaluate(async el=>{
      await el.decode?.().catch(()=>{});
      const bounds=el.getBoundingClientRect();
      const fig=el.closest("figure")?.getBoundingClientRect();
      return{naturalWidth:el.naturalWidth,naturalHeight:el.naturalHeight,
       renderedWidth:Number(bounds.width.toFixed(2)),renderedHeight:Number(bounds.height.toFixed(2)),
       figureWidth:Number((fig?.width||0).toFixed(2)),src:el.currentSrc};
    });
    if(!String(measured.src||"").includes("/api/files/wp-content/uploads/")||
       String(measured.src||"").includes("/api/images/"))
       throw Error("FRONTEND_IMAGE_IS_NOT_ORIGINAL_STREAM_"+viewport.name+"_"+name);
    if(measured.naturalWidth<1||measured.naturalHeight<1||
       measured.renderedWidth>Math.min(900,width)+1||
       measured.renderedWidth>viewport.width+1||
       measured.figureWidth>Math.min(900,width)+1)
      throw Error("PUBLIC_IMAGE_UPSCALE_"+viewport.name+"_"+name+"_"+JSON.stringify(measured));
    displayed.push({name,width,height,...measured});
  }
  if(displayed.length!==5)throw Error("WRONG_IMAGE_COUNT_"+viewport.name);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  if(overflow>2)throw Error("ARTICLE_HORIZ_SCROLL_"+viewport.name);
  await page.screenshot({path:"artifacts/pse-conference-original-qa/"+viewport.name+".png",
    fullPage:true,timeout:65000});
  report.rendered.push({viewport:viewport.name,overflow,images:displayed.map(x=>({
   name:x.name,renderWidth:x.renderedWidth,originalWidth:x.width,naturalWidth:x.naturalWidth}))});
  console.log("PSE_2026_ORIGINAL_JPEG_BROWSER_PASS="+JSON.stringify({
   viewport:viewport.name,images:displayed.length,
   renderWidths:displayed.map(x=>x.renderedWidth),overflow}));
  await page.close();
 }
 for(const section of ["/","/tin-tuc-su-kien/tin-tong-hop"]){
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const response=await page.goto(site+section,{waitUntil:"domcontentloaded",timeout:65000});
  if(response?.status()!==200)throw Error("PUBLIC_NEWS_SECTION_HTTP_"+section);
  const links=await page.locator('a[href*="'+slug+'"]').count();
  if(links<1)throw Error("PUBLIC_NEWS_SECTION_MISSING_POST_"+section);
  report.links.push({section,links});
  await page.close();
 }
 report.status="PASS";report.finished=new Date().toISOString();
 console.log("PSE_2026_ORIGINAL_JPEG_PRODUCTION_QA_PASS="+JSON.stringify({
  post:84439,images:5,originalJPEG_SHA256:5,
  pageDesktopMobile:true,homeAndArchive:true,featured:post.featured_media}));
}catch(e){
 report.status="FAIL";report.error=String(e?.message||e).slice(0,900);
 console.error("PSE_2026_ORIGINAL_JPEG_PRODUCTION_QA_FAIL="+report.error);
 process.exitCode=1;
}finally{
 await writeFile("artifacts/pse-conference-original-qa/report.json",JSON.stringify(report,null,2)+"\n");
 await http.dispose();
 await browser.close();
}
