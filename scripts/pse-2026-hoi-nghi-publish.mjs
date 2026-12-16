/**
 * One-off owner-approved publication of the 15/12/2026 PSE conference news.
 * Source: user-provided Word DOCX, with five embedded event photos.
 * Scoped exactly to one native WP Post, five images and existing Tin tong hop categories.
 * No Astro build here; use the existing PSE WordPress Build Website workflow separately.
 */
import {chromium, request} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";

const repo="ngocnhanvo/psevn-actions";
const expectedMessage="cms(pse): publish 2026 conference news with five original photos";
const marker=(await readFile(".pse-2026-hoi-nghi-publish-request","utf8")).trim();
const evt=JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,"utf8"));
if(process.env.GITHUB_REPOSITORY!==repo||process.env.GITHUB_REF!=="refs/heads/main"||
  evt?.head_commit?.message?.split("\n")[0]!==expectedMessage||
  !marker.startsWith("PUBLISH=PSE_2026_CONFERENCE;PHOTO_COUNT=5;CATEGORY=1746;BACKUP=REQUIRED")||
  process.env.PSE_HOI_NGHI_DB_BACKUP!=="yes")
  throw Error("PSE_CONFERENCE_PUBLICATION_NOT_AUTHORIZED");
const manifest=JSON.parse(await readFile("requests/pse-2026-hoi-nghi-tong-ket.json","utf8"));
if(manifest.schema!=="pse-owner-2026-conference-v1"||
  manifest.images?.length!==5||
  JSON.stringify(manifest.categories)!==JSON.stringify([1742,1746])||
  manifest.blocks?.filter(x=>x.t==="img").length!==5||
  manifest.product_lang!=="vi"||
  manifest.date_event!=="2026-12-15")
  throw Error("CONFERENCE_MANIFEST_INVALID");
const images=[];
for(const spec of manifest.images){
  if(!/^pse-hoi-nghi-tong-ket-2026-[a-z-]+\.webp$/.test(spec.file))
    throw Error("IMAGE_FILENAME_INVALID");
  let base64="";
  base64=(await readFile("requests/pse-2026-hoi-nghi-photos/"+spec.file+".b64","utf8")).trim();
  if(!/^[a-zA-Z0-9+/=\r\n]+$/.test(base64))throw Error("PHOTO_PAYLOAD_FORMAT_INVALID");
  const bytes=Buffer.from(base64.replace(/\s+/g,""),"base64");
  if(bytes.length<2000||bytes.length>250000||
    bytes.toString("ascii",0,4)!=="RIFF"||
    bytes.toString("ascii",8,12)!=="WEBP")
    throw Error("PHOTO_WEBP_INVALID "+spec.file);
  images.push({...spec,bytes,sha256:createHash("sha256").update(bytes).digest("hex")});
}
const env=Object.fromEntries(String(process.env.ENV_FILE||"").split(/\r?\n/)
  .map(x=>x.trim().replace(/^export\s+/,""))
  .filter(x=>/^(WC_URL|WC_URL_CLIENT)=/.test(x))
  .map(x=>{const i=x.indexOf("=");return[x.slice(0,i),x.slice(i+1).trim().replace(/^['"]|['"]$/g,"")]}));
function origin(s){const u=new URL(s);if(u.protocol!=="https:"||!u.hostname||u.username||
  u.password||u.port||u.search||u.hash||!["","/"].includes(u.pathname))
  throw Error("WORDPRESS_ORIGIN_INVALID");
  return u.origin;}
const wp=origin(env.WC_URL),front=origin(env.WC_URL_CLIENT);
if(wp!=="https://admin.pse.vn"||front!=="https://pse.vn")
  throw Error("PSE_PRODUCTION_ORIGIN_MISMATCH");
if(!process.env.WP_ADMIN_USERNAME||!process.env.WP_ADMIN_PASSWORD)
  throw Error("PSE_WORDPRESS_CREDENTIALS_NOT_CONFIGURED");
const escaped=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;");
const normalized=s=>String(s||"").normalize("NFC").toLocaleLowerCase("vi")
  .replace(/\s+/g," ").trim();
const report={schema:"pse-2026-conference-native-publish-v1",
  status:"STARTED",postsCreated:0,postsUpdated:0,mediaCreated:0,mediaReused:0,
  imageIds:[],postId:null,category:1746,slug:manifest.slug,wordpress:wp,frontend:front,
  started:new Date().toISOString(),post:null};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1366,height:900}});
const page=await context.newPage();
let nonce="",apiMedia;
const rest=async(path,method="GET",data)=>page.evaluate(async({path,method,data,nonce})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",headers:{
    "X-WP-Nonce":nonce,Accept:"application/json",...(data?{"Content-Type":"application/json"}:{})},
    ...(data?{body:JSON.stringify(data)}:{})});
  return{status:r.status,data:await r.json().catch(()=>null)};
},{path,method,data,nonce});
try{
  await page.goto(wp+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text=(await page.locator("#loginform").innerText()).slice(0,800);
    const challenge=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||
      text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(challenge){
      const a=+challenge[1],b=+challenge[3];
      const answer=challenge[2]==="+"?a+b:challenge[2]==="-"?a-b:a*b;
      const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
      if(!await field.count())throw Error("UNSUPPORTED_WORDPRESS_LOGIN_CHALLENGE");
      await field.fill(String(answer));
    }
    await page.locator("#wp-submit").click({timeout:90000});
  }
  await page.goto(wp+"/wp-admin/edit.php",{waitUntil:"domcontentloaded",timeout:60000});
  if(page.url().includes("wp-login")||!(await page.locator("#adminmenu").count()))
    throw Error("PSE_WP_AUTHENTICATION_FAILED");
  nonce=await page.evaluate(async()=>window.wpApiSettings?.nonce||
    await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"})
      .then(r=>r.ok?r.text():Promise.reject(Error("REST_NONCE_HTTP_"+r.status))));
  if(!/^[a-z0-9]{8,24}$/i.test(nonce))throw Error("WORDPRESS_NONCE_UNAVAILABLE");
  const [category,parent,lookup]=await Promise.all([
    rest("/wp-json/wp/v2/categories/1746?_fields=id,parent,slug"),
    rest("/wp-json/wp/v2/categories/1742?_fields=id,slug"),
    rest("/wp-json/wp/v2/posts?context=edit&status=any&slug="+encodeURIComponent(manifest.slug)+"&per_page=20&_fields=id,slug,status,title,categories,acf,featured_media,content")
  ]);
  if(category.status!==200||category.data?.id!==1746||
    category.data?.slug!=="tin-tong-hop"||category.data?.parent!==1742||
    parent.status!==200||parent.data?.slug!=="tin-cong-ty")
    throw Error("PSE_TIN_TONG_HOP_CATEGORY_MISMATCH");
  if(lookup.status!==200||!Array.isArray(lookup.data)||lookup.data.length>1)
    throw Error("PSE_CONFERENCE_POST_SLUG_COLLISION");
  const prior=lookup.data[0];
  if(prior&&(
    normalized(prior.title?.raw||prior.title?.rendered)!==normalized(manifest.title)||
    !prior.categories?.includes(1746)||
    !prior.categories?.includes(1742)))
    throw Error("PSE_CONFERENCE_EXISTING_POST_NOT_OWNED");
  report.phase="PREFLIGHT_PASS";
  apiMedia=await request.newContext({storageState:await context.storageState(),timeout:60000});
  const mediaFind=async(file)=>{
    const r=await rest("/wp-json/wp/v2/media?context=edit&search="+
      encodeURIComponent(file.replace(/\.webp$/,""))+
      "&per_page=100&_fields=id,source_url,media_details,mime_type,alt_text");
    if(r.status!==200||!Array.isArray(r.data))throw Error("MEDIA_LOOKUP_FAILED");
    const exact=r.data.filter(x=>String(x.media_details?.file||"").split("/").at(-1)===file);
    if(exact.length>1)throw Error("MEDIA_DUPLICATE_NAME "+file);
    return exact[0]||null;
  };
  for(const img of images){
    let media=await mediaFind(img.file);
    if(!media){
      let sent;
      try{
        sent=await apiMedia.post(wp+"/wp-json/wp/v2/media",{
          data:img.bytes,timeout:65000,headers:{"X-WP-Nonce":nonce,
          "Content-Disposition":'attachment; filename="'+img.file+'"',
          "Content-Type":"image/webp","Origin":wp,Referer:wp+"/wp-admin/"}});
      }catch(e){
        // A disconnected response might hide a successful write: never blindly retry POST.
        console.warn("PSE_CONFERENCE_MEDIA_TRANSPORT_INTERRUPTED="+img.file+
          " kind="+String(e?.name||"UNKNOWN"));
        for(let attempt=0;attempt<8&&!media;attempt++){
          await new Promise(r=>setTimeout(r,1600*(attempt+1)));
          media=await mediaFind(img.file);
        }
        if(!media)throw Error("MEDIA_UPLOAD_UNVERIFIED "+img.file);
      }
      if(sent){
        const data=await sent.json().catch(()=>null);
        if(sent.status()!==201||!Number.isInteger(Number(data?.id)))
          throw Error("MEDIA_UPLOAD_HTTP_"+sent.status()+"_"+img.file);
        media=await mediaFind(img.file);
        if(!media||Number(media.id)!==Number(data.id))
          throw Error("MEDIA_UPLOAD_READBACK_FAILED_"+img.file);
      }
      report.mediaCreated++;
    }else report.mediaReused++;
    if(media.mime_type!=="image/webp")throw Error("MEDIA_MIME_UNEXPECTED "+img.file);
    const url=new URL(media.source_url,wp);
    if(url.origin!==wp||!url.pathname.startsWith("/wp-content/uploads/"))
      throw Error("MEDIA_URL_OUTSIDE_PRODUCTION "+img.file);
    // Compare native file bytes against exact source-derived payload, not filename alone.
    const stored=await apiMedia.get(url.href,{timeout:50000});
    if(stored.status()!==200||createHash("sha256").update(await stored.body()).digest("hex")!==img.sha256)
      throw Error("MEDIA_BYTE_SHA_MISMATCH "+img.file);
    img.id=media.id;img.src=url.href;
    report.imageIds.push(img.id);
    console.log("PSE_CONFERENCE_MEDIA_PASS="+JSON.stringify({name:img.file,id:img.id,created:report.mediaCreated,sha:img.sha256.slice(0,12)}));
  }
  const html=[];let openList=false;
  for(const b of manifest.blocks){
    if(b.t!=="li"&&openList){html.push("</ul>");openList=false}
    if(b.t==="p")html.push("<p>"+escaped(b.v)+"</p>");
    else if(b.t==="h")html.push("<h2>"+escaped(b.v)+"</h2>");
    else if(b.t==="li"){if(!openList){html.push("<ul>");openList=true}html.push("<li>"+escaped(b.v)+"</li>")}
    else if(b.t==="img"){
      const i=images[b.n];
      if(!i?.src)throw Error("IMAGE_REFERENCE_NOT_RESOLVED "+b.n);
      html.push('<figure class="wp-block-image"><img src="'+escaped(i.src)+'" alt="'+
        escaped(i.alt)+'" loading="lazy" decoding="async" /><figcaption>'+
        escaped(i.caption)+"</figcaption></figure>");
    }else throw Error("UNKNOWN_ARTICLE_BLOCK");
  }
  if(openList)html.push("</ul>");
  const body=html.join("\n");
  const featured=images[0].id;
  const excerpt=manifest.blocks.filter(b=>b.t==="p").slice(0,2).map(b=>b.v).join(" ");
  let id=Number(prior?.id||0);
  if(prior){
    if(!["draft","publish"].includes(prior.status))
      throw Error("EXISTING_CONFERENCE_POST_UNEXPECTED_STATUS_"+prior.status);
    // A previously-created draft is owned by this exact title/slug/category.
    // Resuming adds original photos; never create a second native WordPress post.
    const existing=String(prior.content?.raw||"");
    const opening="Ngày 15/12/2026, Công ty Cổ phần Phân bón";
    const closing="đóng góp tích cực vào sự phát triển chung của PVFCCo.";
    if(!existing.includes(opening)||!existing.includes(closing))
      throw Error("EXISTING_POST_BODY_NOT_CONFERENCE_SOURCE");
    if(normalized(existing)!==normalized(body)||
      prior.featured_media!==featured||
      prior.acf?.action!=="PostDetails"||
      prior.acf?.key!=="ssr-post"||
      prior.acf?.product_lang!=="vi"){
      const updated=await rest("/wp-json/wp/v2/posts/"+id,"POST",{
        content:body,featured_media:featured,
        acf:{action:"PostDetails",key:"ssr-post",product_lang:"vi"}});
      if(updated.status!==200||updated.data?.id!==id)
        throw Error("PSE_CONFERENCE_EXISTING_POST_MEDIA_UPDATE_FAILED_"+updated.status);
      report.postsUpdated=1;
    }
    if(prior.status==="draft"){
      const publish=await rest("/wp-json/wp/v2/posts/"+id,"POST",{status:"publish"});
      if(publish.status!==200||publish.data?.status!=="publish")
        throw Error("PSE_CONFERENCE_RESUMED_DRAFT_PUBLISH_FAILED_"+publish.status);
      report.postsUpdated=1;
    }
  }else{
    const created=await rest("/wp-json/wp/v2/posts","POST",{
      title:manifest.title,slug:manifest.slug,content:body,excerpt:excerpt.slice(0,420),
      featured_media:featured,categories:[1742,1746],status:"draft",
      acf:{action:"PostDetails",key:"ssr-post",product_lang:"vi"}
    });
    if(created.status!==201||!Number.isInteger(Number(created.data?.id)))
      throw Error("PSE_CONFERENCE_NATIVE_POST_CREATE_FAILED_"+created.status);
    id=Number(created.data.id);report.postsCreated=1;
    const read=()=>rest("/wp-json/wp/v2/posts/"+id+
      "?context=edit&_fields=id,status,slug,title,categories,acf,content,featured_media");
    const draft=await read();
    if(draft.status!==200||draft.data?.slug!==manifest.slug||
      draft.data?.status!=="draft"||
      draft.data?.acf?.action!=="PostDetails"||
      draft.data?.acf?.key!=="ssr-post"||
      draft.data?.acf?.product_lang!=="vi"||
      draft.data?.featured_media!==featured||
      !draft.data?.categories?.includes(1746)||
      !draft.data?.categories?.includes(1742)||
      normalized(draft.data?.content?.raw)!==normalized(body)){
      console.error("PSE_CONFERENCE_DRAFT_CHECK="+JSON.stringify({
        http:draft.status,id:draft.data?.id,slug:draft.data?.slug,status:draft.data?.status,
        categories:draft.data?.categories,acf: draft.data?.acf,
        featured:draft.data?.featured_media,expectedFeatured:featured,
        htmlExact:normalized(draft.data?.content?.raw)===normalized(body),
        actualChars:String(draft.data?.content?.raw||"").length,expectedChars:body.length,
        openingPresent:String(draft.data?.content?.raw||"").includes("Ngày 15/12/2026")
      }));
      throw Error("PSE_CONFERENCE_NATIVE_DRAFT_READBACK_FAILED");
    }
    const publish=await rest("/wp-json/wp/v2/posts/"+id,"POST",{status:"publish"});
    if(publish.status!==200||publish.data?.status!=="publish")
      throw Error("PSE_CONFERENCE_NATIVE_PUBLISH_FAILED_"+publish.status);
    report.postsUpdated=1;
  }
  const after=await rest("/wp-json/wp/v2/posts/"+id+
    "?context=edit&_fields=id,status,slug,title,categories,acf,content,featured_media,link");
  if(after.status!==200||after.data?.status!=="publish"||
    after.data?.acf?.product_lang!=="vi"||
    after.data?.acf?.action!=="PostDetails"||
    after.data?.acf?.key!=="ssr-post"||
    after.data?.featured_media!==featured||
    normalized(after.data?.title?.raw||after.data?.title?.rendered)!==normalized(manifest.title)||
    !after.data?.categories?.includes(1746)||
    !after.data?.categories?.includes(1742)||
    images.filter(i=>i.src).some(i=>!after.data?.content?.raw?.includes(i.src)))){
    console.log("PSE_CONFERENCE_POST_QA="+JSON.stringify({http:after.status,published:after.data?.status==="publish",slugOK:after.data?.slug===manifest.slug,langOK:after.data?.acf?.product_lang==="vi",actionOK:after.data?.acf?.action==="PostDetails",keyOK:after.data?.acf?.key==="ssr-post",featuredOK:after.data?.featured_media===featured,categoriesOK:after.data?.categories?.includes(1742)&&after.data?.categories?.includes(1746),titleOK:normalized(after.data?.title?.raw||after.data?.title?.rendered)===normalized(manifest.title),picturesOK:images.filter(i=>after.data?.content?.raw?.includes(i.src)).length}));
    throw Error("PSE_CONFERENCE_PUBLISHED_POST_READBACK_FAILED");
  }
  report.photosPending=images.filter(i=>!i.src).map(i=>i.file);
  if(report.photosPending.length)throw Error("NOT_ALL_CONFERENCE_PHOTOS_RESOLVED");
  report.status="PASS";
  report.phase="NATIVE_POST_PUBLISHED";report.postId=id;
  report.post={id,status:after.data.status,url:after.data.link,images:images.length-report.photosPending.length,featured};
  console.log("PSE_CONFERENCE_NATIVE_PUBLISH_PASS="+JSON.stringify(report));
}catch(e){
  report.status="FAIL";report.error=String(e?.message||e).slice(0,500);
  console.error("PSE_CONFERENCE_NATIVE_PUBLISH_FAIL="+report.error);
  process.exitCode=1;
}finally{
  await mkdir("artifacts/pse-2026-hoi-nghi",{recursive:true});
  await writeFile("artifacts/pse-2026-hoi-nghi/publish-report.json",JSON.stringify(report,null,2)+"\n");
  await apiMedia?.dispose();
  await browser.close();
}