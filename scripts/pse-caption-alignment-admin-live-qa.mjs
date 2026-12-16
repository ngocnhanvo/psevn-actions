/** Read-only browser QA: unsaved caption alignment in WordPress Classic Editor. */
import { chromium } from 'playwright';

const raw=String(process.env.ENV_FILE||'').split(/\r?\n/)
  .map(s=>s.trim().replace(/^export\s+/,''))
  .filter(s=>s.startsWith('WC_URL='));
if(raw.length!==1)throw Error('WordPress origin missing or duplicated');
const wp=new URL(raw[0].slice(7).replace(/^['"]|['"]$/g,''));
if(wp.protocol!=='https:'||!wp.hostname||wp.username||wp.password||wp.search||wp.hash||
   !['','/'].includes(wp.pathname)|| (wp.port&&wp.port!=='443')) throw Error('WordPress origin invalid');
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:950}});
try{
  await page.goto(wp.origin+'/wp-admin/',{waitUntil:'domcontentloaded',timeout:60000});
  if(await page.locator('#user_login').count()){
    await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
    await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
    const text=await page.locator('body').innerText();
    const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)||
      text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if(m){
      const a=+m[1],b=+m[3],answer=({'+':a+b,'-':a-b,x:a*b,'×':a*b,'*':a*b})[m[2]];
      const c=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      if(!await c.count())throw Error('Math challenge field missing');
      await c.fill(String(answer));
    }
    await Promise.all([page.waitForLoadState('domcontentloaded'),page.locator('#wp-submit').click()]);
  }
  if(page.url().includes('wp-login'))throw Error('WordPress login rejected');
  const response=await page.goto(wp.origin+'/wp-admin/post.php?post=84439&action=edit',
    {waitUntil:'domcontentloaded',timeout:60000});
  if(response?.status()!==200)throw Error('Editor HTTP '+response?.status());
  await page.locator('#content-tmce').waitFor({state:'visible',timeout:30000});
  await page.locator('#content-tmce').click();
  await page.waitForFunction(()=>Boolean(window.tinymce?.get('content')?.initialized),{timeout:30000});
  const result=await page.evaluate(()=>{
    const ed=window.tinymce.get('content');
    const b=ed.getBody();
    const image=b.querySelector('img[src*="hoi-nghi"],img[data-pse-preserve-original],img');
    const textNodes=Array.from(b.querySelectorAll('p,div,dd,figcaption,span'))
      .filter(el=>/Các đại biểu tham dự Hội nghị/.test(el.textContent||''))
      .slice(0,8).map(el=>({
        node:el.tagName,
        cls:String(el.className||'').slice(0,140),
        parent:el.parentElement?.tagName,
        parentClass:String(el.parentElement?.className||'').slice(0,160),
        previous:el.previousElementSibling?.tagName,
        previousClass:String(el.previousElementSibling?.className||'').slice(0,140),
        next:el.nextElementSibling?.tagName
      }));
    const images=Array.from(b.querySelectorAll('img')).slice(0,5)
      .map(img=>({
        parent:img.parentElement?.tagName,
        parentClass:String(img.parentElement?.className||'').slice(0,150),
        grandparent:img.parentElement?.parentElement?.tagName,
        nextSibling:img.parentElement?.nextElementSibling?.tagName,
        nextClass:String(img.parentElement?.nextElementSibling?.className||'').slice(0,120),
        isCaption:!!img.closest('.wp-caption')
      }));
    const diagnostic={imageCount:b.querySelectorAll('img').length,
      captionWrappers:b.querySelectorAll('.wp-caption').length,
      nativeCaptionText:b.querySelectorAll('.wp-caption-dd,.wp-caption-text,figcaption').length,
      images,textNodes,
      editorButtons:Object.keys(ed.buttons||{}).filter(n=>/caption/.test(n))}; 
    console.log('PSE_CAPTION_EDITOR_STRUCTURE='+JSON.stringify(diagnostic));
    const classic=b.querySelector('.wp-caption');
    const figure=b.querySelector('figure.wp-block-image:has(> figcaption),figure:has(> figcaption)');
    const captionText=classic?.querySelector('.wp-caption-dd,.wp-caption-text,figcaption') ||
      figure?.querySelector('figcaption');
    const captionContainer=classic||figure;
    const captionTarget=classic||captionText;
    const button=ed.buttons?.pse_caption_align;
    const beforeImage=captionContainer?.querySelector('img')?.getAttribute('src')||'';
    const beforeFigureClasses=String(captionContainer?.className||'');
    const beforeAlign=beforeFigureClasses.match(/\balign(?:left|center|right|none)\b/)?.[0]||'';
    const toolbarVisible=Array.from(document.querySelectorAll('.mce-btn,.mce-menubtn'))
      .some(el=>(el.textContent||el.title||'').includes('Căn chú thích'));
    if(!button)return {ok:false,reason:'CAPTION_BUTTON_NOT_REGISTERED',toolbarVisible,diagnostic};
    if(!captionContainer||!captionText)return {ok:false,reason:'ARTICLE_CAPTION_NOT_PRESENT',toolbarVisible,diagnostic};
    ed.selection.select(captionText);
    ed.nodeChanged();
    const results=[];
    for(const [idx,direction] of ['left','center','right'].entries()){
      button.menu[idx].onclick();
      const selected=captionTarget.classList.contains('pse-caption-text-'+direction);
      const imgSrc=captionContainer.querySelector('img')?.getAttribute('src')||'';
      const imageAlignSame=beforeAlign
        ? captionContainer.className.includes(beforeAlign)
        : (classic ? true : captionContainer.className===beforeFigureClasses);
      const serialized=ed.getContent();
      const savedClass=serialized.includes('pse-caption-text-'+direction);
      const savedTextStyle=classic || serialized.replace(/\s+/g,'').includes('text-align:'+direction);
      const captionTextComputed=getComputedStyle(captionText).textAlign;
      results.push({direction,selected,photoSame:imgSrc===beforeImage,
        imageAlignSame, savedClass, savedTextStyle,
        visibleTextAligned:captionTextComputed===direction, captionTextComputed});
    }
    return {ok:toolbarVisible && results.every(x=>x.selected&&x.photoSame&&x.imageAlignSame&&x.savedClass&&x.savedTextStyle&&x.visibleTextAligned),
      toolbarVisible,results,diagnostic};
  });
  console.log('PSE_CAPTION_ADMIN_VISUAL_EDITOR_QA='+JSON.stringify(result));
  if(!result.ok)throw Error('CAPTION_ADMIN_QA_FAILED '+(result.reason||JSON.stringify(result.results)));
  console.log('PSE_CAPTION_ADMIN_QA=PASS unsaved_only=1 no_post_update=1 no_astro_build=1');
}finally{await browser.close();}
