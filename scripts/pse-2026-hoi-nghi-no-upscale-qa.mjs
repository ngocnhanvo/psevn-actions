/** Read-only independent live browser QA of PSE conference photo sizing. */
import {chromium} from "playwright";
import {mkdir,writeFile} from "node:fs/promises";
const url="https://pse.vn/phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027";
const photos=["toan-canh","nguyen-cao-khai","vo-ngoc-phuong","khen-thuong","phat-dong"];
const report={schema:"pse-2026-conference-photos-live-qa-v1",readOnly:true,
  url,status:"STARTED",screens:[]};
const browser=await chromium.launch({headless:true});
try{
  await mkdir("artifacts/pse-conference-no-upscale/live",{recursive:true});
  for(const mode of [{label:"desktop",width:1440,height:900},{label:"mobile",width:390,height:844}]){
    const page=await browser.newPage({viewport:{width:mode.width,height:mode.height},deviceScaleFactor:1});
    const response=await page.goto(url,{waitUntil:"domcontentloaded",timeout:65000});
    if(response?.status()!==200)throw Error("PUBLIC_POST_HTTP_"+response?.status());
    await page.locator("h1").first().waitFor({timeout:20000});
    const dims=[];
    for(const name of photos){
      const image=page.locator('img[src*="pse-hoi-nghi-tong-ket-2026-'+name+'.webp"]').first();
      if(await image.count()!==1)throw Error("MISSING_PUBLISHED_PHOTO_"+name);
      await image.scrollIntoViewIfNeeded({timeout:10000});
      await image.evaluate(el=>el.decode?.().catch(()=>{}));
      const d=await image.evaluate(el=>{
        const box=el.getBoundingClientRect();
        const figure=el.closest("figure");
        const figbox=figure?.getBoundingClientRect();
        return{src:new URL(el.src).pathname,naturalWidth:el.naturalWidth,
          naturalHeight:el.naturalHeight,renderWidth:Number(box.width.toFixed(2)),
          renderHeight:Number(box.height.toFixed(2)),figureWidth:Number((figbox?.width||0).toFixed(2)),
          styleMax:window.getComputedStyle(el).maxWidth,
          styleWidth:window.getComputedStyle(el).width};
      });
      if(!d.naturalWidth||!d.naturalHeight||d.naturalWidth!==650||
        d.renderWidth>d.naturalWidth+1||d.renderWidth>mode.width+1||
        d.figureWidth>d.naturalWidth+1)
        throw Error("IMAGE_UPSCALE_"+mode.label+"_"+name+"_"+JSON.stringify(d));
      dims.push({name,...d});
    }
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    if(overflow>3)throw Error("HORIZONTAL_OVERFLOW_"+mode.label+"_"+overflow);
    await page.screenshot({path:"artifacts/pse-conference-no-upscale/live/"+mode.label+".png",fullPage:true,timeout:70000});
    report.screens.push({viewport:mode.label,status:200,images:dims,horizontalOverflow:overflow});
    console.log("PSE_CONFERENCE_LIVE_PHOTO_QA="+JSON.stringify({
      viewport:mode.label,passedImages:dims.length,
      widths:dims.map(d=>({name:d.name,natural:d.naturalWidth,render:d.renderWidth})),
      horizontalOverflow:overflow}));
    await page.close();
  }
  report.status="PASS";console.log("PSE_CONFERENCE_NO_UPSCALE_LIVE_QA_PASS=5_IMAGES_DESKTOP_MOBILE");
}catch(e){
 report.status="FAIL";report.error=String(e?.message||e).slice(0,650);
 console.error("PSE_CONFERENCE_NO_UPSCALE_LIVE_QA_FAIL="+report.error);
 process.exitCode=1;
}finally{
 await writeFile("artifacts/pse-conference-no-upscale/live/report.json",JSON.stringify(report,null,2)+"\n");
 await browser.close();
}