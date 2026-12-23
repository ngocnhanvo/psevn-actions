import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const requestedColor=JSON.parse(readFileSync(new URL('../requests/pse-direct-e2e.json', import.meta.url),'utf8')).verify_slogan_color;
const expectedColor=requestedColor || (process.env.PSE_VERIFY_SLOGAN_GREEN==='1' ? 'rgb(0, 157, 72)' : null);
const browser=await chromium.launch({headless:true});
const widths=[320,360,390,430,540,768,899,900,1024,1440,1920];
const expected='Chủ động - Đổi mới - Hiệu quả - Phát triển bền vững';
const norm=s=>s.replace(/\s+/g,' ').trim();
try{
 const page=await browser.newPage({viewport:{width:390,height:850}});
 await page.goto('https://pse.vn/?header-qa='+Date.now(),{waitUntil:'domcontentloaded',timeout:35000});
 await page.locator('#header-brandbar').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const verifyFont=process.env.PSE_VERIFY_SLOGAN_FONT==='1';
 if(verifyFont){
  const loaded=await page.evaluate(async()=>{
    const e=document.querySelector('[data-pse-mobile-slogan]');
    const family=getComputedStyle(e).fontFamily;
    await document.fonts.load('700 12px "Barlow Semi Condensed"',e.textContent);
    const faces=Array.from(document.fonts).filter(x=>x.family.includes('Barlow Semi Condensed')).map(x=>({status:x.status,weight:x.weight}));
    const assets=performance.getEntriesByType('resource').filter(x=>x.name.includes('/fonts/barlow-semi-condensed/')&&x.name.endsWith('.woff2')).map(x=>x.name);
    return {family,faces,assets};
  });
  assert.ok(loaded.family.includes('Barlow Semi Condensed'),'Unexpected slogan font '+loaded.family);
  assert.ok(loaded.faces.length===2&&loaded.faces.every(x=>x.status==='loaded'),'Vietnamese and Latin webfont not loaded '+JSON.stringify(loaded.faces));
  assert.ok(loaded.assets.length===2,'Expected 2 local WOFF2 files '+JSON.stringify(loaded.assets));
  const desktop=await browser.newPage({viewport:{width:1440,height:850}});
  await desktop.goto('https://pse.vn/?font-desktop-qa='+Date.now(),{waitUntil:'domcontentloaded',timeout:35000});
  await desktop.evaluate(()=>document.fonts.ready);
  assert.equal(await desktop.locator('[data-pse-mobile-slogan]').isVisible(),false);
  assert.equal(await desktop.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/fonts/barlow-semi-condensed/')).length),0,'Desktop should not request the slogan font');
  await desktop.close();
  console.log('PSE_MOBILE_SLOGAN_FONT_PASS files=2 desktop_requests=0');
 }
 async function box(selector){const p=page.locator(selector);assert.ok(await p.isVisible(),selector+' not visible');return await p.boundingBox();}
 async function verifyAlignment(width,sticky){
  if(process.env.PSE_VERIFY_SLOGAN_ALIGNMENT!=='1')return;
  const state=await page.evaluate(()=>{
   const slogan=document.querySelector('[data-pse-mobile-slogan]'),logo=document.querySelector('#header-brandbar a[aria-label="Về trang chủ"] img');
   const s=slogan.getBoundingClientRect(),l=logo.getBoundingClientRect(),line=parseFloat(getComputedStyle(slogan).lineHeight);
   const lines=Math.round(s.height/line),rendered=Math.min(l.height,l.width*logo.naturalHeight/logo.naturalWidth);
   const actual=s.top+s.height/2-(l.top+l.height/2),target=lines===2?rendered*0.28:0;
   return {lines,recorded:slogan.dataset.pseSloganLines,actual,target};
  });
  assert.equal(state.recorded,String(state.lines),'Wrap detection mismatch '+width);
  assert.ok(Math.abs(state.actual-state.target)<=2.5,'Logo text alignment mismatch '+width+' '+JSON.stringify(state));
  console.log('PSE_SLOGAN_LOGO_ALIGNMENT_PASS width='+width+' sticky='+sticky+' lines='+state.lines+' offset='+state.actual.toFixed(1)+' target='+state.target.toFixed(1));
 }
 for(const width of widths){
  await page.setViewportSize({width,height:850});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.waitForTimeout(260);
  if(width<900){
   const slogan=page.locator('[data-pse-mobile-slogan]');
   assert.equal(norm(await slogan.getAttribute('aria-label')),expected);
   const l=await box('#header-brandbar a[aria-label="Về trang chủ"]'), t=await box('[data-pse-mobile-slogan]'), r=await box('#header-mobile-actions');
   assert.ok(l.x+l.width<=t.x+1 && t.x+t.width<=r.x+1,'horizontal overlap at '+width);
   assert.ok(r.x+r.width<=width+1 && l.x>=-1,'header off screen at '+width);
   assert.ok(!(await page.locator('#header-company-caption').isVisible()),'desktop company on mobile '+width);
   const fits=await slogan.evaluate(e=> e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1);
   assert.ok(fits,'clipped text at '+width);
   const btn=await box('#hamburger-btn');assert.ok(btn.width>=40 && btn.height>=40,'tiny tap target');
   if(expectedColor){
    const actualColor=await slogan.evaluate(e=>getComputedStyle(e).color);
    assert.equal(actualColor,expectedColor,'Incorrect slogan color at '+width);
    console.log('PSE_SLOGAN_COLOR_PASS width='+width+' color='+actualColor);
   }
   const f=await slogan.evaluate(e=>parseFloat(getComputedStyle(e).fontSize));assert.ok(f>=11,'tiny slogan font');
   await verifyAlignment(width,false);
   console.log('PSE_HEADER_MOBILE_PASS width='+width+' sloganWidth='+Math.round(t.width)+' sloganHeight='+Math.round(t.height));
  }else{
   assert.equal(await page.locator('[data-pse-mobile-slogan]').isVisible(),false);
   await box('#header-company-caption');await box('#header-navrow');
   assert.equal(await page.locator('#hamburger-btn').isVisible(),false);
   console.log('PSE_HEADER_DESKTOP_PASS width='+width);
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'document overflow width '+width);
 }
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:850});
  await page.evaluate(()=>window.scrollTo(0,450));
  await page.waitForTimeout(380);
  assert.ok(await page.locator('#main-header.mobile-header-fixed').count());
  const bar=await box('#header-brandbar'),s=await box('[data-pse-mobile-slogan]'),h=await box('#hamburger-btn');
  await verifyAlignment(width,true);
  assert.ok(s.y>=bar.y-1&&s.y+s.height<=bar.y+bar.height+1&&h.y+h.height<=bar.y+bar.height+1,'sticky clipping '+width);
  await page.locator('#hamburger-btn').click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#hamburger-btn').getAttribute('aria-expanded'),'true');
  const menu=await box('#mobile-menu-container');
  assert.ok(menu.y>=bar.y+bar.height-2,'sticky menu overlaps header '+width);
  await page.locator('#hamburger-btn').click();
  await page.waitForTimeout(200);
  console.log('PSE_HEADER_STICKY_PASS width='+width);
 }
 await page.setViewportSize({width:390,height:850});
 await page.goto('https://pse.vn/trang-chu?header-qa='+Date.now(),{waitUntil:'domcontentloaded',timeout:35000});
 assert.equal(norm(await page.locator('[data-pse-mobile-slogan]').getAttribute('aria-label')),expected);
 console.log('PSE_MOBILE_HEADER_RESPONSIVE=PASS sizes='+widths.length);
}finally{await browser.close();}
