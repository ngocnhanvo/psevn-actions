/** Read-only production acceptance for DOCX title/layout/SEO/JPEG/redirect, post 84439. */
import {chromium,request} from "playwright";
import {createHash} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
const front="https://pse.vn",wp="https://admin.pse.vn",id=84439;
const oldSlug="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027";
const newSlug="diem-tin-hn-tong-ket-2026-pse";
const title="Điểm tin - HN tổng kết 2026 - PSE";
const seo="Phú Mỹ – Đông Nam Bộ tổng kết công tác Đảng, hoạt động kinh doanh năm 2026, triển khai nhiệm vụ 2027 và tổ chức Hội nghị Người lao động năm 2027.";
const photos=["toan-canh","nguyen-cao-khai","vo-ngoc-phuong","khen-thuong","phat-dong"];
const report={schema:"pse-conference-word-parity-live-qa-v1",started:new Date().toISOString(),status:"STARTED",newUrl:front+"/"+newSlug,oldUrl:front+"/"+oldSlug,post:id,viewports:[],images:[],oldRedirect:null,archiveLinks:[],errors:[]};
const browser=await chromium.launch({headless:true});const http=await request.newContext({timeout:50000});
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const stableGet=async url=>{
 try{return await http.get(url,{failOnStatusCode:false});}
 catch(error){
  if(!/(ECONNRESET|socket hang up|ETIMEDOUT|Timeout)/i.test(String(error?.message||error)))throw error;
  await new Promise(resolve=>setTimeout(resolve,1500));
  return http.get(url,{failOnStatusCode:false});
 }
};
try{
 await mkdir("artifacts/pse-2026-conference-word-parity-live",{recursive:true});
 const wpPostRes=await http.get(wp+"/wp-json/wp/v2/posts/"+id+"?_fields=id,status,title,slug,featured_media,acf,pse_seo_description,categories,content",{failOnStatusCode:false});
 const p=await wpPostRes.json().catch(()=>null);
 if(wpPostRes.status()!==200||p?.id!==id||p.status!=="publish"||p.slug!==newSlug||
  !p.categories?.includes(1742)||!p.categories?.includes(1746)||!p.featured_media||
  p.pse_seo_description!==seo)throw Error("WORDPRESS_POST_SEO_OR_SLUG_NOT_LIVE_HTTP_"+wpPostRes.status());
 const plainSource=await http.get(wp+"/wp-json/wp/v2/posts/"+id+"?context=view&_fields=id,slug,title,pse_post_plain_title,pse_joomla_source_title",{failOnStatusCode:false});
 const pp=await plainSource.json().catch(()=>null);
 const nativeReadout={status:plainSource.status(),slug:pp?.slug,rendered:pp?.title?.rendered,
  plain:pp?.pse_post_plain_title,joomla:pp?.pse_joomla_source_title};
 const related=await http.get(wp+"/wp-json/custom/v1/related-posts-by-slug?slug="+encodeURIComponent(newSlug),{failOnStatusCode:false});
 const payload=await related.json().catch(()=>null);
 const customReadout={status:related.status(),post:payload?.cur?.id,slug:payload?.cur?.slug,
  rendered:payload?.cur?.title?.rendered,plain:payload?.cur?.pse_post_plain_title,
  keys:Object.keys(payload?.cur||{}).filter(k=>/title|pse_|slug/.test(k)).slice(0,30)};
 console.log("PSE_WORD_TITLE_REST_DATA="+JSON.stringify({native:nativeReadout,custom:customReadout}));
 const wpBody=String(p.content?.rendered||"");
 const guestSequence="ông Nguyễn Ngọc Anh – Ủy viên Ban Thường vụ Đảng ủy, Thành viên HĐQT; bà Võ Thị Thanh Ngọc – Thành viên HĐQT; ông Triệu Quốc Tuấn – Thành viên HĐQT;";
 if(!wpBody.includes(guestSequence))throw Error("WORDPRESS_CORRECTED_LEADERSHIP_GUEST_ORDER_NOT_LIVE");
 const figurePositions=photos.map(n=>wpBody.indexOf("pse-hoi-nghi-tong-ket-2026-"+n));
 if(figurePositions.some(x=>x<0)||figurePositions.some((x,i)=>i>0&&x<=figurePositions[i-1])||
   figurePositions[0]>wpBody.indexOf("pse-word-original-headline")||
   figurePositions[1]<wpBody.indexOf("đóng góp tích cực"))
   throw Error("WORDPRESS_WORD_FIGURE_ORDER_OR_POSITION_WRONG");
 if((wpBody.match(/data-pse-preserve-original="true"/g)||[]).length!==5)throw Error("WORDPRESS_IMAGE_PRESERVE_MARKERS_NOT_FIVE");
 const old=await http.get(front+"/"+oldSlug,{maxRedirects:0,failOnStatusCode:false});
 report.oldRedirect={status:old.status(),location:old.headers().location||""};
 if(![301,308].includes(old.status())||
   !new URL(report.oldRedirect.location,front).pathname.endsWith("/"+newSlug))
   throw Error("OLD_URL_301_TO_NEW_URL_NOT_ACTIVE");
 for(const vp of [{name:"desktop",width:1440,height:900},{name:"mobile",width:390,height:844}]){
  const page=await browser.newPage({viewport:{width:vp.width,height:vp.height},deviceScaleFactor:1});
  const res=await page.goto(front+"/"+newSlug,{waitUntil:"domcontentloaded",timeout:60000});
  if(res?.status()!==200)throw Error("NEW_URL_HTTP_"+res?.status()+"_"+vp.name);
  await page.locator("h1").first().waitFor({timeout:20000});
  // Native browser lazy-loaded images do not have a currentSrc/naturalWidth
  // until brought into view. Force a genuine decode before measuring fidelity.
  const images=page.locator("figure.pse-word-picture img");
  if(await images.count()!==5)throw Error("PUBLIC_FIVE_FIGURES_MISSING_"+vp.name);
  for(const img of await images.all()){
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(async node=>{node.loading="eager";try{await node.decode();}catch{}});
    await page.waitForFunction(node=>(node instanceof HTMLImageElement)&&node.complete&&node.naturalWidth>0,
      await img.elementHandle(),{timeout:15000}).catch(()=>{});
  }
  const data=await page.evaluate(()=>{
    const heads=[...document.querySelectorAll("h1")].map(x=>x.textContent?.trim()||"");
    const motto=document.querySelector(".pse-word-motto"),headline=document.querySelector(".pse-word-original-headline");
    const figures=[...document.querySelectorAll("figure.pse-word-picture")];
    return{heads,motto:motto?.textContent?.trim()||"",headline:headline?.textContent?.trim()||"",
      meta:document.querySelector('meta[name="description"]')?.getAttribute("content")||"",
      canonical:document.querySelector('link[rel="canonical"]')?.getAttribute("href")||"",
      figures:figures.map(f=>{
        const img=f.querySelector("img"),cap=f.querySelector("figcaption");
        return{currentSrc:img?.currentSrc||"",src:img?.getAttribute("src")||"",
          naturalWidth:img?.naturalWidth||0,shownWidth:img?Math.round(img.getBoundingClientRect().width):0,
          caption:cap?.textContent?.trim()||"",textAlign:cap?getComputedStyle(cap).textAlign:"",
          preserve:img?.getAttribute("data-pse-preserve-original")||""};
      }),
      figureOrder:figures.map(f=>f.querySelector("img")?.getAttribute("src")||""),
      displayOrder:[...document.querySelectorAll(".pse-word-motto,.pse-word-original-headline,.pse-word-section,.pse-word-paragraph,figure.pse-word-picture")].map(e=>e.className||"").slice(0,40),
      articleText:(document.querySelector("#article-content")?.textContent||"").replace(/\s+/g," ").trim(),
      overflow:document.documentElement.scrollWidth-innerWidth
    };
  });
  if(!data.heads.some(t=>t===title)||!data.motto.includes("CHỦ ĐỘNG")||
     !data.headline.includes("Hội nghị Người lao động năm 2027")||
     data.meta!==seo||!data.canonical.includes("/"+newSlug)||
     data.figures.length!==5||!data.articleText.includes(guestSequence)||data.overflow>2)
    throw Error("PUBLIC_WORD_TITLE_SEO_OR_STRUCTURE_MISMATCH_"+vp.name+"_"+JSON.stringify({heads:data.heads,meta:data.meta,canonical:data.canonical,count:data.figures.length,overflow:data.overflow}).slice(0,750));
  const headingHierarchy=await page.locator("#article-content").evaluate(root=>{
    const box=document.createElement("div");
    box.setAttribute("data-pse-heading-hierarchy-qa","true");
    box.style.cssText="position:absolute;left:-10000px;top:0;visibility:hidden;";
    const h2=document.createElement("h2"),h3=document.createElement("h3"),custom=document.createElement("h3");
    h2.textContent="PSE QA H2";h3.textContent="PSE QA H3";custom.textContent="PSE QA inline";
    custom.style.fontSize="31px";custom.style.fontWeight="500";
    box.append(h2,h3,custom);root.appendChild(box);
    const s2=getComputedStyle(h2),s3=getComputedStyle(h3),sc=getComputedStyle(custom);
    const result={h2Px:parseFloat(s2.fontSize),h3Px:parseFloat(s3.fontSize),
      h2Weight:s2.fontWeight,h3Weight:s3.fontWeight,
      inlinePx:parseFloat(sc.fontSize),inlineWeight:sc.fontWeight};
    box.remove();return result;
  });
  if(!(headingHierarchy.h2Px>headingHierarchy.h3Px+1&&
       Number(headingHierarchy.h2Weight)>=600&&Number(headingHierarchy.h3Weight)>=600&&
       Math.abs(headingHierarchy.inlinePx-31)<0.2&&headingHierarchy.inlineWeight==="500"))
    throw Error("PUBLIC_WORDPRESS_HEADING_HIERARCHY_WRONG_"+vp.name+"_"+JSON.stringify(headingHierarchy));
  console.log("PSE_WORDPRESS_HEADING_HIERARCHY=PASS "+JSON.stringify({viewport:vp.name,...headingHierarchy}));
  for(let i=0;i<data.figures.length;i++){
    const f=data.figures[i],prefix="pse-hoi-nghi-tong-ket-2026-"+photos[i];
    console.log("PSE_WORD_LIVE_PHOTO="+JSON.stringify({vp:vp.name,photo:photos[i],src:f.src,currentSrc:f.currentSrc,natural:f.naturalWidth,shown:f.shownWidth,captionAlignment:f.textAlign}));
    if(!f.src.includes(prefix)||!f.currentSrc.includes("/api/files/wp-content/uploads/")||
      f.shownWidth>f.naturalWidth+1||f.naturalWidth<640||
      f.textAlign!=="center"||!f.caption)
      throw Error("PUBLIC_JPEG_OR_CAPTION_"+vp.name+"_"+photos[i]+"_"+JSON.stringify(f).slice(0,500));
  }
  const wpSrcs=data.figures.map(x=>{
   const u=new URL(x.src,front);
   if(!u.pathname.startsWith("/api/files/wp-content/uploads/"))throw Error("PUBLIC_IMAGE_SRC_NOT_ORIGINAL_STREAM");
   return wp+u.pathname.replace(/^\/api\/files/,"");
  });
  if(vp.name==="desktop"){
   for(let i=0;i<5;i++){
    const a=await stableGet(wpSrcs[i]);
    const b=await stableGet(data.figures[i].currentSrc);
    if(a.status()!==200||b.status()!==200)throw Error("SOURCE_OR_FRONT_JPEG_HTTP_"+photos[i]);
    const sourceHash=digest(await a.body()),frontHash=digest(await b.body());
    if(sourceHash!==frontHash)throw Error("JPG_BYTE_CHANGED_"+photos[i]);
    report.images.push({name:photos[i],sha256:sourceHash.slice(0,12),sameBytes:true});
   }
  }
  await page.screenshot({path:"artifacts/pse-2026-conference-word-parity-live/"+vp.name+".png",fullPage:true,timeout:65000});
  report.viewports.push({name:vp.name,heads:data.heads,images:data.figures.length,captionAlignCenter:true,meta:data.meta,overflow:data.overflow,photos:data.figures.map(x=>({natural:x.naturalWidth,shown:x.shownWidth}))});
  console.log("PSE_CONFERENCE_WORD_PUBLIC_VIEWPORT_PASS="+JSON.stringify({viewport:vp.name,images:5,seo:true,byteIdentity:report.images.length,overflow:data.overflow}));
  await page.close();
 }
 for(const path of ["/trang-chu","/tin-tuc-su-kien/tin-tong-hop"]){
  const res=await http.get(front+path,{failOnStatusCode:false});
  const html=await res.text();
  const linked=html.includes(newSlug);
  report.archiveLinks.push({path,http:res.status(),containsNewSlug:linked});
  if(res.status()!==200||!linked)throw Error("NEWS_ARCHIVE_OR_HOME_NOT_REBUILT_"+path+"_"+res.status());
 }
 report.status="PASS";console.log("PSE_CONFERENCE_WORD_PUBLIC_LIVE_PASS="+JSON.stringify({post:id,newSlug,old301:report.oldRedirect.status,photos:5,photoSHA256:report.images.length,viewports:report.viewports.map(x=>x.name),archiveLinks:report.archiveLinks}));
}catch(e){report.status="FAIL";report.errors.push(String(e?.message||e).slice(0,1600));console.error("PSE_CONFERENCE_WORD_PUBLIC_LIVE_FAIL="+report.errors.at(-1));process.exitCode=1;
}finally{report.finished=new Date().toISOString();await writeFile("artifacts/pse-2026-conference-word-parity-live/report.json",JSON.stringify(report,null,2)+"\n");await http.dispose();await browser.close();}
