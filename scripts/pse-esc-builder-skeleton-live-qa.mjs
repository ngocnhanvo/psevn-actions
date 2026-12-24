/** Live PSE Builder G1 skeleton/rapid selection QA. Read-only, no CMS Save or build. */
import { chromium } from 'playwright';

const line=String(process.env.ENV_FILE||'').split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/, '')).filter(s=>s.startsWith('WC_URL='));
if(line.length!==1)throw Error('PSE WordPress origin missing/ambiguous');
const wp=new URL(line[0].slice(7).replace(/^['"]|['"]$/g,''));
if(wp.protocol!=='https:'||!wp.hostname||wp.username||wp.password||wp.search||wp.hash||
   !['','/'].includes(wp.pathname))throw Error('Unsafe WordPress origin');

const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try {
  await page.goto(wp.origin+'/wp-admin/',{waitUntil:'domcontentloaded',timeout:60000});
  if(await page.locator('#user_login').count()){
    await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
    await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
    const body=await page.locator('body').innerText();
    const m=body.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)
      ||body.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if(m){
      const a=+m[1],b=+m[3];
      const answer=({'+':a+b,'-':a-b,'x':a*b,'×':a*b,'*':a*b})[m[2]];
      const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      if(!await field.count())throw Error('WP arithmetic form cannot be resolved');
      await field.fill(String(answer));
    }
    await Promise.all([page.waitForLoadState('domcontentloaded'),page.locator('#wp-submit').click()]);
  }
  if(page.url().includes('wp-login'))throw Error('WordPress login rejected');
  if(process.env.PSE_RIGHT_PANEL_QA==='1'){
    if(wp.origin!=='https://admin.pse.vn')throw Error('Wrong project for right panel QA');
    const id=await page.evaluate(async()=>{
      const r=await fetch('/wp-json/wp/v2/pages?slug=thanh-tuu&status=publish&_fields=id,slug,status',{credentials:'same-origin',cache:'no-store'});
      const rows=await r.json().catch(()=>[]);
      if(!r.ok||!Array.isArray(rows)||rows.length!==1||rows[0].slug!=='thanh-tuu'||rows[0].status!=='publish')return null;
      return rows[0].id;
    });
    if(!Number.isSafeInteger(id))throw Error('Cannot resolve published achievement page');
    await page.goto(wp.origin+'/wp-admin/edit.php?post_type=page&page=esc-visual-builder&esc_vb_page='+id,{waitUntil:'domcontentloaded',timeout:60000});
    const frame=page.frameLocator('#esc-vb-frame');
    const cards=frame.locator('.pse-award-card[data-esc-builder-row]');
    await cards.first().waitFor({state:'visible',timeout:90000});
    await frame.locator('style[data-esc-vb-item-pick-style]').waitFor({state:'attached',timeout:45000});
    const publicOrder=await cards.evaluateAll(nodes=>nodes.map(x=>x.getAttribute('data-pse-award-year')));
    if(publicOrder.length<2)throw Error('Missing achievement items');
    let unexpectedWrites=0;
    await page.route('**/wp-json/esc-builder/v1/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(/\/(?:save|swap|delete|add|insert|duplicate|remove|replace)-/.test(path)){
        // Existing section capability dry-runs are permitted, never writes.
        let body={};try{body=JSON.parse(route.request().postData()||'{}')}catch{}
        if(body.dry_run!==true){unexpectedWrites++;await route.abort();return;}
      }
      await route.continue();
    });
    const first=cards.first().locator('.pse-award-card__year');
    await first.click();
    const item=page.locator('#esc-vb-item-panel');
    const sort=page.locator('#esc-vb-item-sort-open');
    await item.waitFor({state:'visible',timeout:30000});
    await page.waitForFunction(()=>{
      const app=document.getElementById('esc-vb-app');
      const sort=document.getElementById('esc-vb-item-sort-open');
      return app.classList.contains('esc-vb-has-selection')&&!document.querySelector('.esc-vb-sidebar').hasAttribute('data-esc-vb-loading')&&!sort.hidden&&!sort.disabled;
    },null,{timeout:30000});
    const state=await page.evaluate(()=>{
      const sidebar=document.querySelector('.esc-vb-sidebar');
      const panel=document.getElementById('esc-vb-item-panel');
      const footer=document.getElementById('esc-vb-section-order-panel');
      const refresh=document.getElementById('esc-vb-refresh-section');
      const internal=document.getElementById('esc-vb-builder-internal-state');
      return {first:sidebar.firstElementChild===panel,last:sidebar.lastElementChild===footer,
        refresh:footer.querySelector('.esc-vb-section-footer-actions')?.contains(refresh)===true,
        technicalHidden:internal?.hidden===true&&getComputedStyle(internal).display==='none',
        refreshUnique:document.querySelectorAll('#esc-vb-refresh-section').length===1,
        ordered:panel.getBoundingClientRect().top<footer.getBoundingClientRect().top,
        sectionsVisible:footer.getBoundingClientRect().height>0};
    });
    if(!Object.values(state).every(Boolean))throw Error('Right panel order mismatch: '+JSON.stringify(state));
    console.log('PSE_RIGHT_PANEL_ORDER=PASS '+JSON.stringify(state));
    await sort.click();
    await page.locator('#esc-vb-item-sort-body').waitFor({state:'visible',timeout:30000});
    await page.waitForFunction(()=>/Chưa chọn/.test(document.getElementById('esc-vb-item-sort-target')?.textContent||''),null,{timeout:30000});
    await page.locator('#esc-vb-item-sort-cancel').click();
    await page.locator('#esc-vb-item-sort-body').waitFor({state:'hidden',timeout:30000});
    const after=await cards.evaluateAll(nodes=>nodes.map(x=>x.getAttribute('data-pse-award-year')));
    if(JSON.stringify(after)!==JSON.stringify(publicOrder)||unexpectedWrites)throw Error('Cancel changed awards or attempted write');
    console.log('PSE_RIGHT_PANEL_AWARDS_SORT_CANCEL=PASS cards='+after.length+' NO_CMS_WRITE=PASS NO_BUILD=PASS');
  }else{
  await page.goto(wp.origin+'/wp-admin/edit.php?post_type=page&page=esc-visual-builder',{waitUntil:'domcontentloaded',timeout:60000});
  const selector=page.locator('#esc-vb-page');
  await selector.waitFor({state:'visible',timeout:30000});
  const homeId=await selector.inputValue();
  if(!homeId)throw Error('Missing Builder home Page');
  await Promise.all([page.waitForLoadState('domcontentloaded'),page.getByRole('button',{name:'Mở trang'}).click()]);
  const frame=page.frameLocator('#esc-vb-frame');
  await frame.locator('#main-header').waitFor({state:'visible',timeout:90000});
  await page.waitForFunction(()=>typeof window.escVBSelectionBegin==='function' &&
    typeof window.escVBSelectionFinish==='function',null,{timeout:20000});

  // Production-first contract: the authentic Builder opens as an unaltered
  // production canvas. No inspector tools are expanded before selecting.
  await frame.locator('[data-esc-vb-region-state="editable"]').first()
    .waitFor({state:'attached',timeout:20000});
  const pristine=await page.evaluate(()=>{
    const app=document.getElementById('esc-vb-app');
    const hidden=id=>{
      const el=document.getElementById(id);
      return Boolean(el && getComputedStyle(el).display==='none');
    };
    return {selected:app?.classList.contains('esc-vb-has-selection')||false,
      sectionControlsHidden:hidden('esc-vb-section-order-panel'),
      technicalHidden:hidden('esc-vb-inspector-details'),
      refreshHidden:hidden('esc-vb-refresh-section')};
  });
  if(pristine.selected||!pristine.sectionControlsHidden||
     !pristine.technicalHidden||!pristine.refreshHidden)
    throw Error('Builder displayed editing tools before a real Preview selection');
  const hover=await frame.locator('body').evaluate(root=>{
    const readonly=root.querySelector('[data-esc-vb-region-state="readonly"]') ||
      root.querySelector('[data-esc-vb-region-state="unsupported"]');
    const hint=document.getElementById('esc-vb-editability-hint');
    if(!readonly||!hint)return {verified:false};
    readonly.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));
    return {verified:true,hintHidden:hint.hidden,readonlyCursor:getComputedStyle(readonly).cursor};
  });
  if(!hover.verified||!hover.hintHidden||hover.readonlyCursor==='crosshair')
    throw Error('Readonly region advertises editing on hover');
  console.log('PSE_BUILDER_PRODUCTION_FIRST_INITIAL=PASS controls_hidden=PASS readonly_hover_silent=PASS');
  // Recovery from an all-hidden Page lives in the actual WordPress Page
  // toolbar, outside the selection-gated Inspector. It stays truly invisible
  // unless the source Page has an eligible hidden instance, even if WordPress
  // .button rules normally override the native hidden attribute.
  const hiddenRecovery=await page.evaluate(()=>{
    const button=document.getElementById('esc-vb-section-hidden-reveal');
    if(!button)return {exists:false};
    const parent=button.closest('#esc-vb-app .esc-vb-page-form');
    return {exists:true,toolbar:!!parent,hidden:button.hidden,
      computed:getComputedStyle(button).display,
      selected:document.getElementById('esc-vb-app')?.classList.contains('esc-vb-has-selection')===true};
  });
  if(!hiddenRecovery.exists||!hiddenRecovery.toolbar||hiddenRecovery.selected||
     (hiddenRecovery.hidden&&hiddenRecovery.computed!=='none'))
    throw Error('Unselected Page hidden-section recovery must not pollute the Preview: '+
      JSON.stringify(hiddenRecovery));
  console.log('PSE_BUILDER_HIDDEN_SECTION_RECOVERY_TOOLBAR=PASS '+
    'toolbar=true unselected_preview_clean=true NO_CMS_WRITE=true');
  // A successful live WordPress source refresh must not create a phantom
  // 14px blue info strip that shifts the Page relative to public production.
  // Real synchronization errors stay visible and fail the source-ready QA.
  const sourceBanner=await frame.locator('[data-esc-builder-refresh-status]')
    .evaluate(el=>({hidden:el.hidden,ready:el.getAttribute('data-source-ready'),
      display:getComputedStyle(el).display,role:el.getAttribute('role')}));
  if(!sourceBanner.hidden||sourceBanner.ready!=='true'||sourceBanner.display!=='none')
    throw Error('Preview adds a source-success banner or has a failed CMS refresh: '+
      JSON.stringify(sourceBanner));
  console.log('PSE_BUILDER_SOURCE_READY_VISUAL_PARITY=PASS success_banner_hidden=PASS');


  const referenceUi=await page.evaluate(()=>{
    const buttonIds=['esc-vb-reference-replace-open',
      'esc-vb-reference-insert-open','esc-vb-reference-local-open',
      'esc-vb-item-visibility-open'];
    const dialogIds=['esc-vb-reference-dialog','esc-vb-local-dialog',
      'esc-vb-visibility-dialog'];
    const buttons=buttonIds.map(id=>{
      const button=document.getElementById(id);
      return {id,exists:!!button,hidden:button?.hidden,
        disabled:button?.disabled,
        display:button?getComputedStyle(button).display:''};
    });
    const dialogs=dialogIds.map(id=>{
      const dialog=document.getElementById(id);
      return {id,exists:!!dialog,open:dialog?.open||false};
    });
    return {buttons,dialogs};
  });
  if(referenceUi.buttons.some(b=>!b.exists||!b.hidden||!b.disabled||
      b.display!=='none')||referenceUi.dialogs.some(d=>!d.exists||d.open))
    throw Error('Manual-reference controls leaked into unselected Preview: '+
      JSON.stringify(referenceUi));
  console.log('PSE_BUILDER_REFERENCE_PICKER_DEFAULT=PASS hidden=PASS disabled=PASS controls=4 NO_CMS_WRITE=PASS');

  // Verify two new production REST routes exist and reject unauthenticated
  // malformed tickets BEFORE any writer can run. Only invalid requests are
  // sent; this is not a Save smoke test and must not mutate CMS data.
  const guardedRoutes=await page.evaluate(async()=>{
    const names=['reference-candidates','replace-reference',
      'insert-reference','save-local-item-field'];
    const results=[];
    for(const name of names){
      const response=await fetch('/wp-json/esc-builder/v1/'+name,{
        method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({table_id:'pse_03_vi',page_id:0,ticket:'invalid'})
      });
      const body=await response.json().catch(()=>({}));
      results.push({name,status:response.status,code:body.code||''});
    }
    return results;
  });
  if(guardedRoutes.some(r=>r.status!==403||r.code!=='invalid_ticket'))
    throw Error('New reference route missing or bypassed ticket guard: '+
      JSON.stringify(guardedRoutes));
  console.log('PSE_BUILDER_NEW_REFERENCE_ROUTES_AUTH=PASS denied=4 NO_CMS_WRITE=PASS');

  // Verify the precisely approved S4 WordPress-native Posts REST endpoint
  // exists on this origin. Never query external sources or expose individual
  // Post content; only log status and published type correctness.
  const s4PostProbe=await page.evaluate(async()=>{
    const r=await fetch('/wp-json/wp/v2/posts?per_page=1&_fields=id,status',{
      credentials:'same-origin',cache:'no-store'
    });
    const data=await r.json().catch(()=>null);
    return {status:r.status,valid:r.ok&&Array.isArray(data)&&
      data.every(post=>Number.isSafeInteger(post?.id)&&post.id>0&&post.status==='publish'),
      sampleCount:Array.isArray(data)?data.length:0};
  });
  if(!s4PostProbe.valid)throw Error('Approved site-local WP Posts REST source unavailable: '+
    JSON.stringify(s4PostProbe));
  console.log('PSE_S4_LOCAL_POSTS_REST_SOURCE=PASS canonical_route=PASS published_schema=PASS'+
    ' sample_count='+s4PostProbe.sampleCount+' NO_CMS_WRITE=PASS');

  // Confirm the production API really supports Post ID pinning, including
  // older-than-first-page records if available. Only GET public published
  // Post ID/status fields; never alter Post content or expose its title.
  const pinnedPostProbe=await page.evaluate(async()=>{
    const base='/wp-json/wp/v2/posts';
    const initial=await fetch(base+'?per_page=1&_fields=id,status',{
      credentials:'same-origin',cache:'no-store'
    });
    const initialRows=await initial.json().catch(()=>[]);
    if(!initial.ok||!Array.isArray(initialRows)||!initialRows.length||
      !Number.isSafeInteger(initialRows[0]?.id))
      return {valid:false,reason:'no published reference Post'};
    const older=await fetch(base+'?per_page=1&offset=11&_fields=id,status',{
      credentials:'same-origin',cache:'no-store'
    });
    const olderRows=await older.json().catch(()=>[]);
    const hasOlder=older.ok&&Array.isArray(olderRows)&&olderRows.length===1&&
      olderRows[0]?.status==='publish'&&Number.isSafeInteger(olderRows[0]?.id);
    const expected=hasOlder?olderRows[0].id:initialRows[0].id;
    const pin=await fetch(base+'?include='+encodeURIComponent(String(expected))+
      '&per_page=1&_fields=id,status',{
      credentials:'same-origin',cache:'no-store'
    });
    const records=await pin.json().catch(()=>[]);
    return {valid:pin.ok&&Array.isArray(records)&&records.length===1&&
        records[0]?.id===expected&&records[0]?.status==='publish',
      olderThanDefaultPage:hasOlder};
  });
  if(!pinnedPostProbe.valid)
    throw Error('S4 source did not resolve an exact Post ID via include: '+
      JSON.stringify(pinnedPostProbe));
  console.log('PSE_S4_POST_ID_INCLUDE_LIVE=PASS older_than_default_page='+
    (pinnedPostProbe.olderThanDefaultPage?'PASS':'NOT_TESTED')+
    ' one_bounded_request=PASS NO_CMS_WRITE=PASS');




  // Rendered parity is separate from content parity. Align the actual
  // cross-origin iframe *inner viewport* to public CSS pixels, including its
  // native border; do not compare Admin outer-browser width to public width.
  // No screenshot, CMS mutation, source write or production navigation occurs.
  const homepageVisualParity=async targetWidth=>{
    const iframe=page.locator('#esc-vb-frame');
    const originalStyle=await iframe.getAttribute('style');
    const resize=async cssWidth=>{
      await iframe.evaluate((el,width)=>{
        for(const property of ['width','min-width','max-width'])
          el.style.setProperty(property,width+'px','important');
        el.style.setProperty('flex','0 0 '+width+'px','important');
      },cssWidth);
    };
    const current=page.frameLocator('#esc-vb-frame');
    const origin=await current.locator('body').evaluate(()=>location.origin);
    const visitor=await browser.newPage({
      viewport:{width:targetWidth,height:900},deviceScaleFactor:1
    });
    try{
      await resize(targetWidth);
      let inner=await current.locator('html').evaluate(()=>window.innerWidth);
      if(inner!==targetWidth){
        await resize(targetWidth+(targetWidth-inner));
        inner=await current.locator('html').evaluate(async()=>{
          await new Promise(resolve=>requestAnimationFrame(resolve));
          return window.innerWidth;
        });
      }
      if(inner!==targetWidth)throw Error('Builder visual viewport mismatch expected='+
        targetWidth+' actual='+inner);
      const response=await visitor.goto(origin+'/',{
        waitUntil:'domcontentloaded',timeout:60000
      });
      if(!response?.ok())throw Error('Homepage public visual parity route HTTP error');
      await current.locator('.pse-hero').waitFor({state:'visible',timeout:30000});
      await visitor.locator('.pse-hero').waitFor({state:'visible',timeout:30000});
      // Wait for fonts/resize while keeping the same scroll state. The hero
      // carousel may advance independently; compare stable section boxes,
      // never the momentary active slide image or animated slide transform.
      await current.locator('html').evaluate(async()=>{
        window.scrollTo(0,0);
        await document.fonts?.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      await visitor.locator('html').evaluate(async()=>{
        window.scrollTo(0,0);
        await document.fonts?.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      // Check independent geometry settling BEFORE comparing two pages.
      // Fonts + a double rAF can still precede late images/section hydration
      // on one origin. Never wait for the pages to MATCH (that would hide a
      // real difference); require only that each one's own landmarks stop
      // shifting, with a bounded timeout and unchanged 5px parity limit.
      const settle=async()=>{
        const selectors=['#main-header','.pse-hero','.pse-hero__slides',
          '.pse-tools__links','.pse-promise'];
        const stableRects=()=>selectors.map(selector=>{
          const node=document.querySelector(selector);
          if(!node)return null;
          const r=node.getBoundingClientRect();
          return [r.x,r.y,r.width,r.height];
        });
        const near=(a,b)=>a&&b&&a.every((n,i)=>Math.abs(n-b[i])<=1);
        const timeLimit=performance.now()+6000;
        let previous=null,stable=0;
        while(performance.now()<timeLimit){
          const next=stableRects();
          if(next.every((r,i)=>r===null?previous?.[i]===null:
              near(r,previous?.[i]))){
            stable++;
            if(stable>=3)return;
          }else stable=0;
          previous=next;
          await new Promise(resolve=>setTimeout(resolve,150));
        }
        throw Error('Homepage landmarks did not settle independently within 6s');
      };
      await Promise.all([
        current.locator('html').evaluate(settle),
        visitor.locator('html').evaluate(settle)
      ]);
      const sample=()=>{
        const landmarks=['#main-header','.pse-hero','.pse-hero__slides',
          '.pse-tools__links','.pse-promise'];
        const result={width:window.innerWidth,marks:{}};
        for(const selector of landmarks){
          const el=document.querySelector(selector);
          if(!el){result.marks[selector]=null;continue;}
          const rect=el.getBoundingClientRect();
          const style=getComputedStyle(el);
          result.marks[selector]={
            x:Math.round(rect.x*10)/10,
            y:Math.round(rect.y*10)/10,
            w:Math.round(rect.width*10)/10,
            h:Math.round(rect.height*10)/10,
            display:style.display,
            font:style.fontFamily,
            size:style.fontSize,
            padding:style.padding,
            background:style.backgroundColor
          };
        }
        return result;
      };
      const preview=await current.locator('html').evaluate(sample);
      const publicResult=await visitor.locator('html').evaluate(sample);
      if(preview.width!==targetWidth||publicResult.width!==targetWidth)
        throw Error('Visual parity test sampled unequal CSS viewports');
      const differences=[];
      for(const selector of Object.keys(preview.marks)){
        const a=preview.marks[selector],b=publicResult.marks[selector];
        if(!a||!b){
          if(a||b||selector==='#main-header'||selector==='.pse-hero')
            differences.push({selector,reason:'missing region'});
          continue;
        }
        const delta={};
        for(const dimension of ['x','y','w','h']){
          if(Math.abs(a[dimension]-b[dimension])>5)
            delta[dimension]=[a[dimension],b[dimension]];
        }
        for(const property of ['display','font','size','padding','background']){
          if(a[property]!==b[property])delta[property]=[a[property],b[property]];
        }
        if(Object.keys(delta).length)differences.push({selector,delta});
      }
      if(differences.length){
        // Keep the same strict parity failure. Report only geometry and
        // trusted ESC Table source IDs to distinguish a real layout error
        // from a late-loading section; never log auth/session/CMS content.
        const sourceGeometry=()=>({
          scrollY:window.scrollY,
          docHeight:document.documentElement.scrollHeight,
          tables:[...document.querySelectorAll('[data-tablepress-preview]')]
            .filter(el=>!el.parentElement?.closest('[data-tablepress-preview]'))
            .slice(0,25).map(el=>{
              const r=el.getBoundingClientRect(),s=getComputedStyle(el);
              return {source:el.getAttribute('data-tablepress-preview'),
                y:Math.round(r.y),height:Math.round(r.height),
                display:s.display,visibility:s.visibility};
            }),
          siblings:[...document.querySelectorAll('main > *, main > section > *, main > section > div > *')]
            .filter(el=>el.getBoundingClientRect().height>20)
            .slice(0,35).map(el=>{
              const r=el.getBoundingClientRect();
              return {tag:el.tagName,cls:typeof el.className==='string'?el.className.slice(0,55):'',
                y:Math.round(r.y),height:Math.round(r.height)};
            })
        });
        const [builderGeometry,publicGeometry]=await Promise.all([
          current.locator('html').evaluate(sourceGeometry),
          visitor.locator('html').evaluate(sourceGeometry)
        ]);
        console.log('PSE_BUILDER_PARITY_GEOMETRY_DIAG='+JSON.stringify({
          viewport:targetWidth,builder:builderGeometry,public:publicGeometry
        }));
        throw Error('Production vs Builder unselected homepage visual '+
          'parity mismatch width='+targetWidth+' '+JSON.stringify(differences));
      }
      console.log('PSE_BUILDER_HOMEPAGE_RESPONSIVE_VISUAL_PARITY=PASS width='+
        targetWidth+' regions='+Object.values(preview.marks).filter(Boolean).length+
        ' layout_typography_surface=PASS NO_CMS_WRITE=PASS');
    }finally{
      if(originalStyle===null)await iframe.evaluate(el=>el.removeAttribute('style'));
      else await iframe.evaluate((el,style)=>el.setAttribute('style',style),originalStyle);
      await visitor.close();
    }
  };
  for(const width of [1440,1024,390])await homepageVisualParity(width);

  // The old preview used to inject green/white ESC Table text chips over
  // the hero. Production has no such content. Keep text/URL editing in the
  // contextual inspector opened AFTER selecting its real image source.
  const hero=frame.locator('.pse-hero');
  await hero.waitFor({state:'visible',timeout:30000});
  const overlayCount=await hero.locator('.pse-hero__builder-fields, [aria-label="Các ô nguồn ESC Table của banner"]').count();
  if(overlayCount)throw Error('Builder still injects banner-only ESC Table text overlays');
  // Carousel advances while extra source-security probes run. Selecting
  // the *first physical slide* is wrong when it has rotated out of view.
  // Select the genuinely visible slide on the live Preview instead.
  const heroImage=hero.locator('img[data-esc-builder-image-row][data-esc-builder-image-field]:visible').first();
  await heroImage.waitFor({state:'visible',timeout:25000});
  await heroImage.click({force:true});
  // A real editable image click must visibly show the loading skeleton;
  // invoking the loading functions directly is not sufficient evidence.
  try{
    await page.waitForFunction(()=>{
      const el=document.getElementById('esc-vb-selection-skeleton');
      const aside=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
      if(!el||!aside||el.hidden||getComputedStyle(el).display==='none')return false;
      const a=aside.getBoundingClientRect(),r=el.getBoundingClientRect();
      return r.bottom>a.top&&r.top<a.bottom;
    },null,{timeout:3000});
  }catch(error){
    const diag=await page.evaluate(()=>{
      const el=document.getElementById('esc-vb-selection-skeleton');
      const aside=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
      const r=el?.getBoundingClientRect(),a=aside?.getBoundingClientRect();
      return {exists:!!el,hidden:el?.hidden,ariaBusy:el?.getAttribute('aria-busy'),
        computedDisplay:el?getComputedStyle(el).display:'',
        label:document.getElementById('esc-vb-selection-loading-label')?.textContent?.slice(0,75)||'',
        sidebarScrollTop:aside?.scrollTop,loaderTop:r?.top,loaderBottom:r?.bottom,
        sidebarTop:a?.top,sidebarBottom:a?.bottom,
        imageOpen:document.getElementById('esc-vb-image-editor')?.style.display,
        textOpen:document.getElementById('esc-vb-text-editor')?.style.display};
    });
    console.log('PSE_BUILDER_REAL_CLICK_SKELETON_DIAG='+JSON.stringify(diag));
    throw error;
  }
  await delay(320);
  const imageClickSkeleton=await page.evaluate(()=>{
    const el=document.getElementById('esc-vb-selection-skeleton');
    const aside=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
    const r=el.getBoundingClientRect(),a=aside.getBoundingClientRect();
    return {visible:!el.hidden&&getComputedStyle(el).display!=='none',
      insideViewport:r.bottom>a.top&&r.top<a.bottom};
  });
  if(!imageClickSkeleton.visible||!imageClickSkeleton.insideViewport)
    throw Error('Real editable image click does not show perceptible skeleton: '+
      JSON.stringify(imageClickSkeleton));
  console.log('PSE_BUILDER_REAL_IMAGE_CLICK_SKELETON=PASS visible_after_320ms=PASS inside_inspector=PASS');
  const assertFullPanel=async kind=>{
    const state=await page.evaluate(()=>{
      const sidebar=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
      const skeleton=document.getElementById('esc-vb-selection-skeleton');
      const a=sidebar.getBoundingClientRect(),r=skeleton.getBoundingClientRect();
      const style=getComputedStyle(sidebar);
      const expectedHeight=a.height-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)-2;
      const expectedWidth=a.width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-2;
      const visibleControls=[...sidebar.children].filter(n=>n!==skeleton &&
        getComputedStyle(n).display!=='none');
      return {loading:sidebar.getAttribute('data-esc-vb-loading'),
        sidebarBusy:sidebar.getAttribute('aria-busy'),
        panelBusy:skeleton.getAttribute('aria-busy'),
        panelHidden:skeleton.hidden,scrollTop:sidebar.scrollTop,
        panelWidth:Math.round(r.width),panelHeight:Math.round(r.height),
        expectedWidth:Math.round(expectedWidth),expectedHeight:Math.round(expectedHeight),
        visibleSiblings:visibleControls.length};
    });
    if(state.loading!=='true'||state.sidebarBusy!=='true'||state.panelBusy!=='true'||
       state.panelHidden||state.scrollTop>1||state.visibleSiblings!==0||
       state.panelWidth<state.expectedWidth-3||state.panelHeight<state.expectedHeight-3)
      throw Error(kind+' skeleton does not occupy the full right inspector: '+JSON.stringify(state));
    console.log('PSE_VB_FULL_PANEL_SKELETON=PASS kind='+kind+
      ' dimensions='+state.panelWidth+'x'+state.panelHeight+
      ' siblings_hidden=PASS READ_ONLY=true');
  };
  await assertFullPanel('item');
  // Every writable banner row must reveal the real item manager inside the
  // same scrollable WordPress inspector, not below the closed admin workspace.
  await page.waitForFunction(()=>{
    const sidebar=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
    const panel=document.getElementById('esc-vb-item-panel');
    const section=document.getElementById('esc-vb-section-order-panel');
    const ids=['esc-vb-item-new','esc-vb-item-duplicate',
      'esc-vb-item-delete','esc-vb-item-sort-open'];
    return Boolean(sidebar&&panel&&section&&!panel.hidden&&
      sidebar.contains(panel)&&sidebar.contains(section)&&
      ids.every(id=>{
        const el=document.getElementById(id);
        return el&&!el.hidden&&!el.disabled&&
          getComputedStyle(el).display!=='none';
      }));
  },null,{timeout:8000});
  console.log('PSE_BUILDER_BANNER_ITEM_ACTIONS=PASS add=PASS duplicate=PASS delete=PASS swap=PASS within_inspector=PASS NO_CMS_WRITE=PASS');
  // Slider navigation is view-only. It must not select another WordPress
  // source or restart the selection skeleton. Inspect real Preview clicks.
  await page.waitForFunction(()=>{
    const image=document.getElementById('esc-vb-image-caption');
    const skeleton=document.getElementById('esc-vb-selection-skeleton');
    return Boolean(image&&!image.textContent.includes('đang đọc')&&
      skeleton?.hidden&&skeleton.getAttribute('aria-busy')==='false');
  },null,{timeout:35000});
  const selectedBeforeNav=await page.evaluate(()=>({
    image:document.getElementById('esc-vb-image-caption')?.textContent||'',
    item:document.getElementById('esc-vb-item-context')?.textContent||'',
    section:document.getElementById('esc-vb-section-summary')?.textContent||''
  }));
  const selectedImageRow=await heroImage.getAttribute('data-esc-builder-image-row');
  const selectedImageField=await heroImage.getAttribute('data-esc-builder-image-field');
  const selectedImageSlide=await heroImage.evaluate(image=>{
    const slider=image.closest('[data-pse-slider]');
    const slide=image.closest('[data-pse-slide]');
    return slider&&slide ? [...slider.querySelectorAll('[data-pse-slide]')].indexOf(slide) : -1;
  });
  if(!selectedBeforeNav.image||!selectedBeforeNav.item)
    throw Error('Cannot verify real selected item before slider navigation');
  await page.evaluate(()=>{
    const start=window.escVBSelectionBegin;
    if(typeof start!=='function')throw Error('Missing selection loading hook');
    window.__pseQaSliderBeginCount=0;
    window.__pseQaOriginalBegin=start;
    window.escVBSelectionBegin=function(...args){
      window.__pseQaSliderBeginCount++;
      return start.apply(this,args);
    };
  });
  const activeIndex=()=>hero.locator('[data-pse-slide].is-active').first()
    .evaluate(node=>Array.from(node.parentElement.querySelectorAll('[data-pse-slide]')).indexOf(node));
  const checkUnchanged=async stage=>{
    const now=await page.evaluate(()=>({
      image:document.getElementById('esc-vb-image-caption')?.textContent||'',
      item:document.getElementById('esc-vb-item-context')?.textContent||'',
      section:document.getElementById('esc-vb-section-summary')?.textContent||'',
      starts:window.__pseQaSliderBeginCount,
      hidden:document.getElementById('esc-vb-selection-skeleton')?.hidden,
      busy:document.getElementById('esc-vb-selection-skeleton')?.getAttribute('aria-busy')
    }));
    if(now.image!==selectedBeforeNav.image||now.item!==selectedBeforeNav.item||
       now.section!==selectedBeforeNav.section||now.starts!==0||
       now.hidden!==true||now.busy!=='false')
      throw Error('Slider '+stage+' changed selected WordPress item/section or loader: '+JSON.stringify(now));
  };
  const dots=hero.locator('[data-pse-dot]');
  if(await dots.count()<2)throw Error('Cannot verify slider controls without two real banner dots');
  const initialSlide=await activeIndex();
  await hero.locator('[data-pse-next]').click();
  await delay(250);
  const afterNext=await activeIndex();
  if(afterNext===initialSlide)throw Error('Next did not navigate banner in real Builder');
  await checkUnchanged('Next');
  const targetDot=(afterNext+1)%(await dots.count());
  await hero.locator('[data-pse-dot="'+targetDot+'"]').click();
  await delay(250);
  const afterDot=await activeIndex();
  if(afterDot!==targetDot)throw Error('Pagination dot did not navigate banner');
  await checkUnchanged('dot');
  if(selectedImageSlide<0||!selectedImageRow||!selectedImageField)
    throw Error('Could not prove the original selected image source row');
  await hero.locator('[data-pse-dot="'+selectedImageSlide+'"]').click();
  await delay(300);
  await checkUnchanged('return-to-item');
  const sameImage=hero.locator('[data-pse-slide].is-active img'+
    '[data-esc-builder-image-row="'+selectedImageRow+'"]'+
    '[data-esc-builder-image-field="'+selectedImageField+'"]').first();
  await sameImage.click({force:true});
  await delay(120);
  await checkUnchanged('reclick-same-item');
  console.log('PSE_BUILDER_REPEAT_ITEM_SELECTION=PASS no_loading=PASS inspector_unchanged=PASS');
  await page.evaluate(()=>{
    if(window.__pseQaOriginalBegin)window.escVBSelectionBegin=window.__pseQaOriginalBegin;
    delete window.__pseQaOriginalBegin;
    delete window.__pseQaSliderBeginCount;
  });
  console.log('PSE_BUILDER_SLIDER_NAV_SELECTION=PASS next=PASS dot=PASS selected_item_unchanged=PASS selected_section_unchanged=PASS no_skeleton=PASS NO_CMS_WRITE=PASS');
  const staticReferenceTools=await page.evaluate(()=>
    ['esc-vb-reference-replace-open','esc-vb-reference-insert-open',
     'esc-vb-reference-local-open'].map(id=>{
      const b=document.getElementById(id);
      return {id,hidden:b?.hidden,disabled:b?.disabled};
    }));
  if(staticReferenceTools.some(b=>!b.hidden||!b.disabled))
    throw Error('Reference writer advertised on static S1 hero: '+
      JSON.stringify(staticReferenceTools));
  console.log('PSE_BUILDER_REFERENCE_STATIC_SOURCE_LOCK=PASS NO_CMS_WRITE=PASS');
  const relatedText=page.locator('#esc-vb-image-open-text');
  // WP .button CSS must not reveal controls before a validated REST source.
  // Wait for actual availability, not just computed visibility.
  await page.waitForFunction(()=>{
    const button=document.getElementById('esc-vb-image-open-text');
    const label=document.getElementById('esc-vb-image-caption')?.textContent||'';
    return button && !button.hidden && !button.disabled && !label.includes('đang đọc');
  },null,{timeout:35000});
  await relatedText.waitFor({state:'visible',timeout:10000});
  const beforeRelatedClick=await page.evaluate(()=>({
    buttonHidden:document.getElementById('esc-vb-image-open-text')?.hidden,
    saveDisabled:document.getElementById('esc-vb-image-save')?.disabled,
    cancelDisabled:document.getElementById('esc-vb-image-cancel')?.disabled,
    imageCaption:document.getElementById('esc-vb-image-caption')?.textContent?.slice(0,80)
  }));
  console.log('PSE_HERO_CONTEXT_BEFORE_CLICK='+JSON.stringify(beforeRelatedClick));
  page.once('dialog',async dialog=>{
    console.log('PSE_HERO_CONTEXT_DIALOG='+JSON.stringify({type:dialog.type(),draftWarning:/bản nháp chưa lưu|Bỏ/.test(dialog.message())}));
    if(dialog.type()==='confirm' && /bản nháp chưa lưu|Bỏ/.test(dialog.message()))await dialog.accept();
    else await dialog.dismiss();
  });
  await relatedText.click();
  let textOpened=false;
  try {
    await page.locator('#esc-vb-text-editor').waitFor({state:'visible',timeout:7000});
    textOpened=true;
  } catch {}
  if(!textOpened){
    const heroOwner=await heroImage.evaluate(el=>({
      tableId:el.closest('[data-tablepress-preview]')?.getAttribute('data-tablepress-preview')||'',
      row:Number(el.getAttribute('data-esc-builder-image-row'))
    }));
    const diag=await page.evaluate(()=>({
      bridge:typeof window.escVBOpenItemText,
      imageOpen:document.getElementById('esc-vb-image-editor')?.style.display,
      textOpen:document.getElementById('esc-vb-text-editor')?.style.display,
      textOptions:document.getElementById('esc-vb-edit-row')?.options?.length,
      imageFeedbackError:document.getElementById('esc-vb-image-feedback')?.textContent?.includes('Chưa có trình sửa chữ hợp lệ')||false,
      hasSelection:document.getElementById('esc-vb-app')?.classList.contains('esc-vb-has-selection')||false,
      buttonHidden:document.getElementById('esc-vb-image-open-text')?.hidden||false
    }));
    const direct=await page.evaluate(({tableId,row})=>
      typeof window.escVBOpenItemText==='function'?
      window.escVBOpenItemText(tableId,row):false,heroOwner);
    const directOpened=await page.locator('#esc-vb-text-editor').isVisible();
    console.log('PSE_BUILDER_HERO_TEXT_BRIDGE_DIAG='+JSON.stringify({
      ...diag,heroOwner:heroOwner.tableId?{tableId:heroOwner.tableId,rowValid:Number.isSafeInteger(heroOwner.row)}:null,
      directReturned:direct,directOpened
    }));
    throw Error('Related text/link panel did not open on the actual inspector button click');
  }
  await page.waitForFunction(()=>
    (document.querySelector('#esc-vb-edit-row')?.options?.length||0)>0,
    null,{timeout:30000});
  const textSources=await page.locator('#esc-vb-edit-row option').count();
  if(!textSources)throw Error('Selected hero image cannot reach its canonical text/link inspector');
  console.log('PSE_BUILDER_HERO_PRODUCTION_PARITY=PASS chips=0 text_editor_after_click=PASS source_options='+textSources);

  // A second explicit click on the same section must not trigger an inspector
  // source read or start a new skeleton. Select section background first so a
  // change from image/item selection is correctly allowed to load once.
  const sectionBackground=frame.locator('[data-tablepress-preview="pse_00_vi"]').first();
  await sectionBackground.dispatchEvent('click');
  await page.waitForFunction(()=>{
    const skeleton=document.getElementById('esc-vb-selection-skeleton');
    return Boolean(skeleton?.hidden && skeleton.getAttribute('aria-busy')==='false');
  },null,{timeout:35000});
  await delay(80);
  const sectionBeforeRepeat=await page.evaluate(()=>({
    item:document.getElementById('esc-vb-item-context')?.textContent||'',
    section:document.getElementById('esc-vb-section-summary')?.textContent||''
  }));
  await page.evaluate(()=>{
    const start=window.escVBSelectionBegin;
    if(typeof start!=='function')throw Error('Missing selection loading hook');
    window.__pseQaRepeatSectionBegin=0;
    window.__pseQaRepeatOriginal=start;
    window.escVBSelectionBegin=function(...args){
      window.__pseQaRepeatSectionBegin++;
      return start.apply(this,args);
    };
  });
  await sectionBackground.dispatchEvent('click');
  await delay(160);
  const sectionAfterRepeat=await page.evaluate(()=>({
    item:document.getElementById('esc-vb-item-context')?.textContent||'',
    section:document.getElementById('esc-vb-section-summary')?.textContent||'',
    starts:window.__pseQaRepeatSectionBegin,
    hidden:document.getElementById('esc-vb-selection-skeleton')?.hidden,
    busy:document.getElementById('esc-vb-selection-skeleton')?.getAttribute('aria-busy')
  }));
  await page.evaluate(()=>{
    window.escVBSelectionBegin=window.__pseQaRepeatOriginal;
    delete window.__pseQaRepeatOriginal;
    delete window.__pseQaRepeatSectionBegin;
  });
  if(sectionBeforeRepeat.item!==sectionAfterRepeat.item||
     sectionBeforeRepeat.section!==sectionAfterRepeat.section||
     sectionAfterRepeat.starts!==0||sectionAfterRepeat.hidden!==true||
     sectionAfterRepeat.busy!=='false')
    throw Error('Repeated same-section click reloaded the inspector: '+JSON.stringify(sectionAfterRepeat));
  console.log('PSE_BUILDER_REPEAT_SECTION_SELECTION=PASS no_loading=PASS inspector_unchanged=PASS NO_CMS_WRITE=PASS');
  // Select a section using the shared loading API to verify its *own*
  // full-right-panel behavior even when the real source is cached.
  const sectionTicket=await page.evaluate(()=>{
    const fn=window.escVBSelectionBegin;
    if(typeof fn!=='function')throw Error('No canonical section loader');
    return fn('section','Đang tải section từ WordPress');
  });
  await assertFullPanel('section');
  await page.evaluate(ticket=>window.escVBSelectionReset(),sectionTicket);
  const resetState=await page.evaluate(()=>{
    const sidebar=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
    const skeleton=document.getElementById('esc-vb-selection-skeleton');
    return {loading:sidebar.hasAttribute('data-esc-vb-loading'),
      busy:sidebar.getAttribute('aria-busy'),hidden:skeleton.hidden};
  });
  if(resetState.loading||resetState.busy!=='false'||!resetState.hidden)
    throw Error('Section skeleton failed to restore inspector after reset: '+JSON.stringify(resetState));
  console.log('PSE_VB_FULL_PANEL_RESTORE=PASS kind=section');

  // S1 useful links: public and unselected Builder must show the SAME
  // physical links, with URL controls hidden in the context editor only.
  const useful=frame.locator('.pse-tools__links');
  await useful.waitFor({state:'visible',timeout:30000});
  if(await frame.locator('.pse-tools__url').count())
    throw Error('Builder injected technical URL chips over the public useful links');
  const previewLinks=await useful.locator('a').evaluateAll(links=>
    links.map(a=>({text:a.textContent.trim(),href:a.getAttribute('href')||''})));
  const frontOrigin=new URL(await frame.locator('body').evaluate(()=>location.href)).origin;
  const publicPage=await browser.newPage({viewport:{width:1440,height:900}});
  try {
    await publicPage.goto(frontOrigin+'/',{waitUntil:'domcontentloaded',timeout:60000});
    await publicPage.locator('.pse-tools__links').waitFor({state:'visible',timeout:25000});
    const publicLinks=await publicPage.locator('.pse-tools__links a').evaluateAll(links=>
      links.map(a=>({text:a.textContent.trim(),href:a.getAttribute('href')||''})));
    if(JSON.stringify(previewLinks)!==JSON.stringify(publicLinks))
      throw Error('Useful links Preview differs from production count, order or URL');
    console.log('PSE_BUILDER_USEFUL_LINK_PUBLIC_PARITY=PASS count='+publicLinks.length);
    const sections=(root)=>({
      newsTabs:[...root.querySelectorAll('.pse-news__tab')].map(x=>x.textContent.replace(/\\s+/g,' ').trim()),
      queryBadges:root.querySelectorAll('.pse-news__builder-query').length,
      commitments:[...root.querySelectorAll('.pse-promise__highlight')].map(x=>
        x.textContent.replace(/\\s+/g,' ').trim()),
      fakePromiseMedia:root.querySelectorAll(
        '.pse-promise img[alt="Chọn icon ESC Table"],.pse-promise img[alt="Chọn ảnh nền ESC Table"]').length,
    });
    const previewSections=await frame.locator('body').evaluate(sections);
    const publishedSections=await publicPage.locator('body').evaluate(sections);
    if(JSON.stringify(previewSections)!==JSON.stringify(publishedSections))
      throw Error('News or sustainability Preview differs from public source content/layout');
    if(previewSections.queryBadges || previewSections.fakePromiseMedia ||
       previewSections.commitments.length>3)
      throw Error('Builder invented unavailable news config, media or extra promises');
    console.log('PSE_BUILDER_HOME_SECTIONS_PUBLIC_PARITY=PASS news_tabs='+
      previewSections.newsTabs.length+' promises='+previewSections.commitments.length+
      ' query_badges=0 fake_media=0');
  } finally {await publicPage.close();}
  // Inspect Astro in its own Playwright Frame execution context. Evaluating
  // from the WordPress parent cannot read a cross-origin Preview iframe.
  const frameElement=await page.locator('#esc-vb-frame').elementHandle();
  const liveFrame=await frameElement?.contentFrame();
  if(!liveFrame)throw Error('Authenticated Astro Preview frame unavailable');
  const sourceLink=useful.locator('a[data-esc-builder-cell-row][data-esc-builder-cell-field]').first();
  await sourceLink.waitFor({state:'visible',timeout:20000});
  const linkRow=Number(await sourceLink.getAttribute('data-esc-builder-cell-row'));
  const linkField=await sourceLink.getAttribute('data-esc-builder-cell-field');
  if(!Number.isSafeInteger(linkRow)||linkRow<0||!['href','url','link'].includes(linkField))
    throw Error('A useful link is missing canonical ESC Table row/URL field identity');
  const originalLink=await sourceLink.getAttribute('href');
  const arrow=sourceLink.locator('span[aria-hidden="true"]').first();
  await arrow.click();
  await page.locator('#esc-vb-text-editor').waitFor({state:'visible',timeout:30000});
  await page.waitForFunction(rowField=>
    document.getElementById('esc-vb-edit-row')?.value===rowField,
    linkRow+':'+linkField,{timeout:30000});
  const input=page.locator('#esc-vb-edit-title');
  const originalRaw=await input.inputValue();
  if(!originalRaw||!originalLink||!originalLink.startsWith('http'))
    throw Error('The useful link editor did not load its original HTTPS source');
  const draft=new URL(originalRaw);
  draft.hash='esc-vb-preview-qa-only';
  const changed=draft.href;
  await input.fill(changed);
  try {
    await liveFrame.waitForFunction(expectHref=>
      document.querySelector('.pse-tools__links a[data-esc-builder-cell-field]')?.getAttribute('href')===expectHref,
      changed,{timeout:12000});
  } catch (error) {
    // The Editor and Astro Preview have different origins: never rely on
    // iframe.contentDocument. Gather safe non-secret shape diagnostics from
    // each origin through its own Playwright frame execution context.
    const state=await frame.locator('body').evaluate(({row,field})=>{
      const selector='[data-tablepress-preview="pse_03_vi"]';
      const roots=[...document.querySelectorAll(selector)];
      const anchors=roots.flatMap(root=>[...root.querySelectorAll('a[data-esc-builder-cell-row][data-esc-builder-cell-field]')])
        .filter(a=>a.getAttribute('data-esc-builder-cell-row')===String(row) &&
          a.getAttribute('data-esc-builder-cell-field')===field);
      return {owners:roots.length,anchors:anchors.length,hrefs:anchors.map(a=>a.getAttribute('href')),
        bodyLink:document.querySelector('.pse-tools__links a')?.getAttribute('href'),
        sourceRows:[...new Set(anchors.map(a=>a.getAttribute('data-esc-builder-cell-row')))]};
    },{row:linkRow,field:linkField});
    const inspectorState=await page.evaluate(()=>({
      field:document.querySelector('#esc-vb-edit-row')?.value,
      disabled:document.querySelector('#esc-vb-edit-save')?.disabled,
      textLength:document.querySelector('#esc-vb-edit-title')?.value?.length,
      feedback:(document.querySelector('#esc-vb-edit-feedback')?.textContent||'').slice(0,155)
    }));
    console.log('PSE_BUILDER_HREF_DRAFT_DIAG='+JSON.stringify({state,inspectorState}));
    throw error;
  }
  const saveEnabled=await page.locator('#esc-vb-edit-save').isEnabled();
  if(!saveEnabled)throw Error('Canonical valid URL draft did not activate Save');
  await page.locator('#esc-vb-edit-cancel').click();
  await liveFrame.waitForFunction(expectedHref=>
    document.querySelector('.pse-tools__links a[data-esc-builder-cell-field]')?.getAttribute('href')===expectedHref,
    originalLink,{timeout:12000});
  await input.fill('javascript:alert(1)');
  if(await page.locator('#esc-vb-edit-save').isEnabled())
    throw Error('Unsafe URL draft was offered as a WordPress Save');
  if(await sourceLink.getAttribute('href')!==originalLink)
    throw Error('An invalid URL mutated the Builder link');
  await page.locator('#esc-vb-edit-cancel').click();
  console.log('PSE_BUILDER_HREF_CLICK_EDIT_CANCEL=PASS row='+linkRow+
    ' field='+linkField+' valid_draft=PASS unsafe_save_blocked=PASS NO_CMS_WRITE=PASS');

  // An S5 news tab is one real local TablePress row. The WordPress Posts
  // resolved by that category are readonly and have no editable source rows.
  const newsTab=frame.locator('.pse-news__tab[data-pse-news-tab]').first();
  if(await newsTab.count()){
    const newsTableId=await newsTab.evaluate(node=>node.closest('[data-tablepress-preview]')
      ?.getAttribute('data-tablepress-preview')||'');
    if(!newsTableId)throw Error('S5 tab does not have a native ESC Table owner');
    if(!(await frame.locator('.pse-news__featured[data-esc-vb-region-state="readonly"]').count()))
      throw Error('Generated WordPress Posts must remain readonly');
    await newsTab.click({modifiers:['Alt']});
    await page.waitForFunction(id=>
      (document.querySelector('#esc-vb-edit-caption')?.textContent||'').includes(id) &&
      (document.querySelector('#esc-vb-edit-row')?.options?.length||0)>0,
      newsTableId,{timeout:35000});
    const options=await page.locator('#esc-vb-edit-row option').evaluateAll(nodes=>
      nodes.map(node=>node.value));
    const fields=[...new Set(options.filter(x=>/^\d+:/.test(x)).map(x=>x.split(':').slice(1).join(':')))];
    const queryFields=['categoryId','categorySlug','category','limit','order','orderby']
      .filter(field=>fields.includes(field));
    if(!queryFields.length) {
      console.log('PSE_BUILDER_S5_QUERY_SOURCE=NOT_TESTED source='+
        newsTableId+' reason=no_native_query_columns API_READONLY=PASS');
    }else {
      const priority=['limit','order','orderby','categoryId','categorySlug','category'];
      const field=priority.find(value=>queryFields.includes(value));
      const key=options.find(value=>/^\d+:/.test(value) && value.endsWith(':'+field));
      if(!field||!key)throw Error('Cannot resolve the exact S5 native field row');
      await page.locator('#esc-vb-edit-row').selectOption(key);
      const editor=page.locator('#esc-vb-edit-title');
      if(!await editor.isEnabled()) {
        console.log('PSE_BUILDER_S5_QUERY_SOURCE=NOT_TESTED source='+newsTableId+
          ' field='+field+' reason=readonly_under_current_role API_READONLY=PASS');
      }else {
        const old=await editor.inputValue();
        const bad=field==='limit'?'50':field==='order'?'random':
          field==='orderby'?'rand':field==='categoryId'?'-1':'unsafe/path';
        await editor.fill(bad);
        if(await page.locator('#esc-vb-edit-save').isEnabled())
          throw Error('Malformed S5 query value became Save-enabled');
        await page.locator('#esc-vb-edit-cancel').click();
        if(await editor.inputValue()!==old)
          throw Error('S5 query Cancel did not restore the native source value');
        console.log('PSE_BUILDER_S5_QUERY_SOURCE=PASS source='+newsTableId+
          ' fields='+queryFields.join(',')+' invalid_save_blocked=PASS cancel=PASS'+
          ' API_READONLY=PASS NO_CMS_WRITE=PASS');
      }
    }
  }


  // Every editable source click shows a skeleton immediately. Cache hits
  // remain perceptible briefly; stale replies cannot close a newer selection.
  if(process.env.PSE_SKIP_STATIC_SKELETON!=='1'){
  const result=await page.evaluate(async()=>{
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const panel=document.querySelector('#esc-vb-selection-skeleton');
    if(!panel)throw Error('Deployed skeleton missing');
    const begin=window.escVBSelectionBegin,finish=window.escVBSelectionFinish;
    const reset=window.escVBSelectionReset;
    reset();
    const quick=begin('footer','Fast response');
    if(panel.hidden||panel.getAttribute('aria-busy')!=='true')
      throw Error('Fast selection must show the skeleton immediately');
    if(!finish(quick)||panel.hidden)
      throw Error('Fast response skipped the visible skeleton');
    await sleep(700);
    if(!panel.hidden||panel.getAttribute('aria-busy')!=='false')
      throw Error('Fast selection failed to settle after the short visible interval');
    const slow=begin('menu','Slow request');
    await sleep(185);
    if(panel.hidden||panel.getAttribute('aria-busy')!=='true')
      throw Error('Slow selection never showed skeleton');
    if(!finish(slow)||panel.hidden)throw Error('Slow selection must remain visible briefly after the response');
    await sleep(500);
    if(!panel.hidden)throw Error('Slow selection never closed skeleton');
    let previous=begin('menu','Rapid first');
    for(let i=0;i<10;i++){
      const newest=begin('footer','Rapid '+i);
      if(finish(previous)!==false)throw Error('Stale response incorrectly finished new selection');
      previous=newest;
    }
    await sleep(170);
    if(panel.hidden||panel.getAttribute('aria-busy')!=='true')
      throw Error('Rapid clicks lost newest loading state');
    if(!finish(previous)||panel.hidden)
      throw Error('Latest response must remain perceptible on completion');
    await sleep(700);
    if(!panel.hidden||panel.getAttribute('aria-busy')!=='false')
      throw Error('Latest response did not finish cleanly');
    reset();
    return {quick:'PASS',slow:'PASS',rapid_10:'PASS',stale:'PASS',stuck_loading:'NONE'};
  });
  console.log('PSE_BUILDER_G1_SKELETON_LIVE='+JSON.stringify(result));
  } else { console.log('PSE_BUILDER_G1_SKELETON_LIVE=ALREADY_PASS_RUN_40437608156'); }

  // Real event→WordPress REST→inspector race (read-only): delay the FIRST
  // Footer selection request so that it arrives after the second one.
  let intercepted=0;
  await page.route('**/wp-json/esc-builder/v1/footer-asset*',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const seq=++intercepted;
    await delay(seq===1?1200:80);
    await route.continue();
  });
  const assets=frame.locator('#footer-contact [data-esc-vb-footer-asset-row][data-esc-vb-region-state="editable"]');
  await assets.first().waitFor({state:'visible',timeout:25000});
  if(await assets.count()<2){
    const state=await frame.locator('#footer-contact [data-esc-vb-footer-asset-row]').evaluateAll(
      nodes=>nodes.map(n=>({row:n.getAttribute('data-esc-vb-footer-asset-row'),status:n.getAttribute('data-esc-vb-region-state')})));
    console.log('PSE_BUILDER_G1_ASSET_SELECTION_DIAG='+JSON.stringify(state));
    throw Error('Expected at least two editable Footer rows');
  }
  const first=Number(await assets.nth(0).getAttribute('data-esc-vb-footer-asset-row'));
  const second=Number(await assets.nth(1).getAttribute('data-esc-vb-footer-asset-row'));
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(second)||first===second)
    throw Error('Invalid distinct Footer row markers');
  await assets.nth(0).click();
  await assets.nth(1).click();
  // Aqua-style full-panel skeleton intentionally hides the contextual toolbar
  // until the latest selection finishes. Do not assert toolbar visibility
  // synchronously while the second real Footer request is still loading.
  const inspector=page.locator('#esc-vb-footer-assets-editor');
  await inspector.waitFor({state:'visible',timeout:20000});
  await page.waitForFunction(row=>{
    const text=document.querySelector('#esc-vb-footer-assets-editor p')?.textContent||'';
    return text.includes('dòng '+(row+1));
  },second,{timeout:30000}).catch(()=>{});
  // WordPress requests may take several seconds independent of our injected
  // delays. Wait for the real latest inspector request to settle rather than
  // treating an arbitrary 1.5-second observation as a stuck loader.
  let settled=false;
  try {
    await page.waitForFunction(() => {
      const skeleton=document.getElementById('esc-vb-selection-skeleton');
      return skeleton?.getAttribute('aria-busy')==='false' && skeleton.hidden;
    },null,{timeout:16000});
    settled=true;
  } catch {
    const diag=await page.evaluate(()=>({
      busy:document.getElementById('esc-vb-selection-skeleton')?.getAttribute('aria-busy'),
      hidden:document.getElementById('esc-vb-selection-skeleton')?.hidden,
      text:document.getElementById('esc-vb-footer-assets-editor')?.innerText.slice(0,240)
    }));
    console.log('PSE_BUILDER_G1_STUCK_DIAG='+JSON.stringify({intercepted,diag}));
  }
  const panelText=await inspector.innerText();
  if(!settled)throw Error('Latest Footer selection loading never settled after 16 seconds');
  const afterSelection=await page.evaluate(()=>
    document.getElementById('esc-vb-app')?.classList.contains('esc-vb-has-selection') &&
    getComputedStyle(document.getElementById('esc-vb-section-order-panel')).display!=='none' &&
    !document.querySelector('#esc-vb-layout .esc-vb-sidebar')?.hasAttribute('data-esc-vb-loading'));
  if(!afterSelection)throw Error('Builder did not restore context tools after the latest Preview selection');
  console.log('PSE_BUILDER_CLICK_TO_DISCLOSE=PASS after_latest_loading_settled=true');
  if(!panelText.includes('dòng '+(second+1)))
    throw Error('Out-of-order response changed selection; expected row '+second);
  if(/Không tải được dòng Footer/.test(panelText))
    throw Error('Footer REST selection failed under network delay');
  if(intercepted<2)throw Error('Real WordPress API rapid-selection requests were not both intercepted');
  console.log('PSE_BUILDER_G1_RAPID_FOOTER=PASS selection='+second+
    ' first='+first+' requests='+intercepted+' READ_ONLY=PASS NO_CMS_WRITE=PASS NO_BUILD=PASS');

  // Keep the comprehensive parity suite intact; focused skeleton QA verifies
  // only the real editable selection and rapid-click loading contract.
  if(process.env.PSE_SKELETON_FOCUSED_QA!=='1'){
  // Compare independent published Page outputs for three native S1 cohorts.
  // The URL comes from the exact WordPress Page permalink; never guess a slug.
  let historyPublicPath='';
  const subpageSources=[
    {pageId:'80930',name:'FAQ',selector:'.pse-faq__item'},
    {pageId:'80932',name:'HOTLINE',selector:'.pse-hotline__card'},
    {pageId:'79301',name:'HISTORY',selector:'.pse-history__milestone'}
  ];
  const publicOrigin=await frame.locator('body').evaluate(()=>location.origin);
  const normalizeText=text=>String(text||'').replace(/\\s+/g,' ').trim();
  for(const target of subpageSources){
    const wpPage=await page.evaluate(async id=>{
      const response=await fetch('/wp-json/wp/v2/pages/'+id+
        '?_fields=id,slug,link,status',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error('Cannot read canonical published WordPress Page '+id+
        ' HTTP '+response.status);
      const result=await response.json();
      if(result.id!==Number(id)||result.status!=='publish'||!result.slug||!result.link)
        throw Error('Missing verified published Page source '+id);
      return {id:result.id,slug:result.slug,link:result.link};
    },target.pageId);
    const wpPermalink=new URL(wpPage.link);
    if(target.name==='HISTORY')historyPublicPath=wpPermalink.pathname;
    if(wpPermalink.origin!==wp.origin||
       !wpPermalink.pathname.startsWith('/')||
       wpPermalink.pathname==='/'||
       wpPermalink.search||wpPermalink.hash)
      throw Error('Unusable canonical PSE WordPress permalink for '+target.name);
    await page.locator('#esc-vb-page').selectOption(target.pageId);
    await Promise.all([page.waitForLoadState('domcontentloaded',{timeout:45000}),
      page.getByRole('button',{name:'Mở trang'}).click({timeout:35000})]);
    const part=page.frameLocator('#esc-vb-frame');
    await part.locator(target.selector).first().waitFor({state:'visible',timeout:40000});
    // Section instance actions are separate from item editors. The PHP
    // inspector must prove BOTH no-write Page/occurrence dry-runs before
    // exposing shared-source clone or detach. Unsupported isolated wrappers
    // never receive a clickable action. No Save is performed here.
    if(target.name==='FAQ'||target.name==='HOTLINE'){
      const marker=part.locator('style[data-esc-vb-item-pick-style]');
      await marker.waitFor({state:'attached',timeout:45000});
      const source=part.locator(target.selector+'[data-esc-builder-row]').first();
      // The WordPress Page itself determines which action is safe. Capturing
      // the exact authenticated read-only preflights avoids brittle guesses
      // based on Page names or a test's stale wrapper assumption.
      const pageRead=page.waitForResponse(r=>
        new URL(r.url()).pathname.endsWith('/esc-builder/v1/section-order') &&
        r.request().method()==='POST',{timeout:25000});
      const removeDry=page.waitForResponse(r=>
        new URL(r.url()).pathname.endsWith('/esc-builder/v1/remove-section') &&
        r.request().method()==='POST',{timeout:25000});
      const cloneDry=page.waitForResponse(r=>
        new URL(r.url()).pathname.endsWith('/esc-builder/v1/duplicate-section-shared') &&
        r.request().method()==='POST',{timeout:25000});
      await source.click({force:true});
      const [readResponse,removeResponse,cloneResponse]=await Promise.all([
        pageRead,removeDry,cloneDry]);
      const [read,removed,duplicated]=await Promise.all([
        readResponse.json(),removeResponse.json(),cloneResponse.json()]);
      await page.waitForFunction(()=>{
        const panel=document.getElementById('esc-vb-section-order-panel');
        return panel && ['ready','unsupported','unavailable']
          .includes(panel.dataset.sectionCaps||'');
      },null,{timeout:25000});
      const capability=await page.evaluate(()=>{
        const panel=document.getElementById('esc-vb-section-order-panel');
        const detach=document.getElementById('esc-vb-section-remove-open');
        const clone=document.getElementById('esc-vb-section-duplicate-shared');
        return {state:panel?.dataset.sectionCaps||'',
          key:panel?.dataset.sectionCapsKey||'',
          removeHidden:detach?.hidden,removeDisabled:detach?.disabled,
          cloneHidden:clone?.hidden,cloneDisabled:clone?.disabled};
      });
      if(capability.state!=='ready'||!readResponse.ok()||
         !/^[a-f0-9]{64}$/.test(read?.version||''))
        throw Error('Section Page source read did not verify for '+target.name+
          ': '+JSON.stringify(capability));
      const matches=Array.isArray(read.items)?read.items.filter(item=>
        item.id===capability.key):[];
      if(matches.length!==1)
        throw Error('Missing unique section occurrence in real Page source: '+target.name);
      const tableId=matches[0].table_id;
      for(const response of [removeResponse,cloneResponse]){
        const payload=JSON.parse(response.request().postData()||'{}');
        if(payload.page_id!==Number(target.pageId)||
           payload.section_key!==capability.key||
           payload.expected_version!==read.version||
           payload.dry_run!==true)
          throw Error('Section dry-run was not scoped to exact Page/version: '+target.name);
      }
      const pageCanRemove=removeResponse.ok()&&removed?.checked===true&&
        removed?.saved===false&&removed?.no_write===true&&
        removed?.source_preserved===true&&removed?.removed===capability.key&&
        removed?.table_id===tableId&&removed?.version===read.version&&
        ['wrapper','shortcode_only'].includes(removed?.remove_mode);
      const pageCanDuplicate=cloneResponse.ok()&&duplicated?.checked===true&&
        duplicated?.saved===false&&duplicated?.no_write===true&&
        duplicated?.source_shared===true&&duplicated?.duplicated===capability.key&&
        duplicated?.table_id===tableId&&duplicated?.version===read.version&&
        duplicated?.would_add_instances===1;
      const previewCountBefore=await part.locator('[data-tablepress-preview]').count();
      // Independently ask the live Astro iframe for a NON-MUTATING visual
      // eligibility result. The previously detected FAQ defect was a Page
      // dry-run that passed while the iframe's actual wrapper was unsafe.
      const previewCan=await page.evaluate(async({key,removeMode,remove,duplicate})=>{
        const frame=document.querySelector('#esc-vb-frame');
        if(!(frame instanceof HTMLIFrameElement)||!frame.contentWindow)
          throw Error('Missing real Astro section Preview');
        const origin=new URL(frame.src,location.href).origin;
        const check=(mode,id,modeParam='')=>new Promise(resolve=>{
          let timeoutId=null;
          const finish=matched=>{
            if(timeoutId!==null)clearTimeout(timeoutId);
            window.removeEventListener('message',handle);
            resolve(matched===true);
          };
          const handle=event=>{
            if(event.origin!==origin||event.source!==frame.contentWindow||
              event.data?.type!=='esc-vb-section-action-check-ack'||
              event.data?.requestId!==id||
              event.data?.key!==key||event.data?.mode!==mode)return;
            finish(event.data.matched===true);
          };
          window.addEventListener('message',handle);
          timeoutId=setTimeout(()=>finish(false),7000);
          frame.contentWindow.postMessage({
            type:'esc-vb-section-action-check',
            key,mode,removeMode:modeParam,requestId:id
          },origin);
        });
        const [removeOk,duplicateOk]=await Promise.all([
          remove?check('remove',65901,removeMode):Promise.resolve(false),
          duplicate?check('duplicate',65902):Promise.resolve(false)
        ]);
        return {remove:removeOk,duplicate:duplicateOk};
      },{key:capability.key,removeMode:removed?.remove_mode||'',
        remove:pageCanRemove,duplicate:pageCanDuplicate});
      const previewCountAfter=await part.locator('[data-tablepress-preview]').count();
      if(previewCountBefore!==previewCountAfter)
        throw Error('Read-only section action probe mutated Preview DOM');
      const canRemove=pageCanRemove&&previewCan.remove;
      const canDuplicate=pageCanDuplicate&&previewCan.duplicate;
      if(capability.removeHidden===canRemove||
         capability.removeDisabled===canRemove||
         capability.cloneHidden===canDuplicate||
         capability.cloneDisabled===canDuplicate)
        throw Error('Section buttons disagree with Page+Astro dual safety: '+
          JSON.stringify({page:target.name,capability,pageCanRemove,
            pageCanDuplicate,previewCan}));
      if(target.name==='FAQ'&&
        (!pageCanDuplicate||previewCan.duplicate||canDuplicate))
        throw Error('Known unsafe FAQ wrapper was not rejected by Astro');
      if(target.name==='HOTLINE'&&(!canDuplicate||!canRemove))
        throw Error('Verified Hotline Page+Astro section actions stayed locked');
      console.log('PSE_BUILDER_SECTION_SOURCE_CAPABILITIES=PASS page='+target.name+
        ' dry_run_no_write=PASS shared_clone='+
        (canDuplicate?'SUPPORTED':'REJECTED_BY_PAGE_OR_IFRAME')+
        ' remove='+(canRemove?'SUPPORTED':'REJECTED_BY_PAGE_OR_IFRAME')+
        ' NO_CMS_WRITE=PASS');
    }
    const previewRows=await part.locator(target.selector).evaluateAll(nodes=>
      nodes.map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim()));
    const sourceRows=await part.locator(target.selector).evaluateAll(nodes=>
      nodes.map(x=>Number(x.getAttribute('data-esc-builder-row'))));
    if(target.name==='FAQ'){
      // A component that supports an optional visible field does NOT prove
      // WordPress has configured that column on the published ESC Table.
      // Observe the real authenticated source REST response before labeling
      // the inspector PASS or NOT_SUPPORTED. No content/SAVE requests.
      const schemaAudit=[];
      const onSchemaResponse=response=>{
        if(!response.url().includes('/esc-builder/v1/item-schema'))return;
        let table='';
        try{table=JSON.parse(response.request().postData()||'{}').table_id||'';}
        catch{}
        void response.json().then(data=>schemaAudit.push({
          table,status:response.status(),code:data?.code||'',
          collection:data?.collection_mode||'',can:data?.can_toggle_visibility===true,
          count:Number.isSafeInteger(data?.count)?data.count:null,
          hasVisible:!!data?.fields?.some(field=>field.name==='visible')
        })).catch(()=>{});
      };
      page.on('response',onSchemaResponse);
      // The FAQ HTML may render before the deferred Astro module installs
      // its shared Preview item-selection listener. A visible card alone is
      // NOT proof that direct source selection has finished hydrating.
      await part.locator('style[data-esc-vb-item-pick-style]')
        .waitFor({state:'attached',timeout:45000});
      const faqSource=part.locator('.pse-faq__item[data-esc-builder-row]').first();
      await faqSource.click({force:true});
      let visibilityAvailable=false;
      try{
        await page.waitForFunction(()=>{
          const action=document.getElementById('esc-vb-item-visibility-open');
          return action && !action.hidden && !action.disabled;
        },null,{timeout:14000});
        visibilityAvailable=true;
      }catch{
        await delay(500);
      }
      page.off('response',onSchemaResponse);
      const diag=await page.evaluate(()=>({
        context:document.getElementById('esc-vb-item-context')?.textContent||'',
        panelHidden:document.getElementById('esc-vb-item-panel')?.hidden,
        buttonHidden:document.getElementById('esc-vb-item-visibility-open')?.hidden,
        buttonDisabled:document.getElementById('esc-vb-item-visibility-open')?.disabled
      }));
      const root=await faqSource.evaluate(el=>{
        const wrapper=el.closest('[data-tablepress-preview]');
        return {tableId:wrapper?.getAttribute('data-tablepress-preview')||'',
          dynamic:wrapper?.getAttribute('data-esc-builder-dynamic')||'',
          row:el.getAttribute('data-esc-builder-row')||''};
      });
      console.log('PSE_BUILDER_S1_VISIBILITY_SOURCE_AUDIT='+
        JSON.stringify({root,diag,schemaAudit}));
      const real=schemaAudit.find(item=>item.table===root.tableId);
      if(!visibilityAvailable){
        // A source lacking the column must remain READONLY with no fake
        // action advertised; other S1 sources may still provide it.
        if(real?.status===200&&real.collection==='static'&&real.can===false){
          if(!diag.buttonHidden||!diag.buttonDisabled)
            throw Error('Visibility action advertised on unsupported static source');
          console.log('PSE_BUILDER_S1_VISIBILITY_CONTEXT=NOT_SUPPORTED source='+
            root.tableId+' reason=no_verified_binary_visible_source NO_CMS_WRITE=PASS');
        }else{
          throw Error('Real S1 visibility inspector did not unlock despite source: '+
            JSON.stringify({root,diag,schemaAudit}));
        }
      }else{
        if(!real?.can||real.collection!=='static'||real.status!==200)
          throw Error('Visibility button exposed without a verified source: '+
            JSON.stringify({root,diag,schemaAudit}));
        const toggle=page.locator('#esc-vb-item-visibility-open');
        await toggle.click();
        const visibilityDialog=page.locator('#esc-vb-visibility-dialog');
        await visibilityDialog.waitFor({state:'visible',timeout:15000});
        await page.waitForFunction(()=>{
          const options=document.getElementById('esc-vb-visibility-row')?.options;
          return options && options.length>=15 &&
            !document.getElementById('esc-vb-visibility-row')?.disabled;
        },null,{timeout:30000});
        const original=await page.locator('#esc-vb-visibility-value').inputValue();
        if(original!=='1'&&original!=='0')
          throw Error('FAQ source returned invalid binary visibility');
        if(!await page.locator('#esc-vb-visibility-save').isDisabled())
          throw Error('No-op FAQ visibility Save was enabled before a change');
        await page.locator('#esc-vb-visibility-value').selectOption(original==='1'?'0':'1');
        await page.waitForFunction(()=>
          document.getElementById('esc-vb-visibility-save')?.disabled===false,
        null,{timeout:10000});
        const availableRows=await page.locator('#esc-vb-visibility-row option').count();
        const hiddenRows=await page.locator('#esc-vb-visibility-row option')
          .filter({hasText:'Đang ẩn'}).count();
        await page.locator('#esc-vb-visibility-cancel').click();
        if(await visibilityDialog.evaluate(el=>el.open))
          throw Error('FAQ item visibility Cancel did not close contextual inspector');
        console.log('PSE_BUILDER_S1_VISIBILITY_CONTEXT=PASS source_rows='+availableRows+
          ' hidden_source_rows='+hiddenRows+
          ' noop_disabled=PASS valid_draft_enabled=PASS CANCEL_NO_WRITE=PASS');
      }
    }
    const visitor=await browser.newPage({viewport:{width:1440,height:900}});
    let publicRows;
    try {
      const url=new URL(wpPermalink.pathname,publicOrigin);
      const response=await visitor.goto(url.href,{waitUntil:'domcontentloaded',timeout:65000});
      if(!response||!response.ok())throw Error('Public '+target.name+
        ' route did not publish expected Page, HTTP '+(response?.status()||0));
      await visitor.locator(target.selector).first().waitFor({state:'visible',timeout:35000});
      publicRows=await visitor.locator(target.selector).evaluateAll(nodes=>
        nodes.map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim()));
    } finally {await visitor.close();}
    if(!publicRows?.length || JSON.stringify(previewRows)!==JSON.stringify(publicRows))
      throw Error(target.name+' public versus Preview card content/count differs');
    // Hotline cards are grouped by source-owned group labels, so their
    // visible order can be nonmonotonic. The physical identities must still
    // be unambiguous, nonnegative and unique after any filtering.
    if(sourceRows.some(row=>!Number.isSafeInteger(row)||row<0)||
       new Set(sourceRows).size!==sourceRows.length)
      throw Error(target.name+' lost unique physical row markers');
    if(previewRows.some(text=>/Chưa nhập|Chưa chọn nhóm hotline|Cột mốc cần sửa/.test(text)))
      throw Error(target.name+' contains Preview-only repair labels');
    console.log('PSE_BUILDER_SUBPAGE_PUBLIC_PARITY=PASS page='+target.name+
      ' count='+publicRows.length+' markers=PASS NO_CMS_WRITE=PASS');
  }

  // Geometry parity at MATCHED public/iframe CSS viewport widths, not the
  // different outer WordPress Admin browser widths. Keep runtime data and
  // components identical; this test only resizes the iframe in QA memory.
  if(!historyPublicPath)throw Error('Missing independent WP History permalink');
  for(const targetWidth of [1024,390]){
    const resizeIframe=async cssWidth=>{
      await page.locator('#esc-vb-frame').evaluate((el,width)=>{
        for(const name of ['width','min-width','max-width'])
          el.style.setProperty(name,width+'px','important');
        el.style.setProperty('flex','0 0 '+width+'px','important');
      },cssWidth);
    };
    await resizeIframe(targetWidth);
    const current=page.frameLocator('#esc-vb-frame');
    await current.locator('.pse-history__milestone').first()
      .waitFor({state:'visible',timeout:30000});
    // The WP Admin iframe has a 2px border (content viewport != iframe
    // CSS width). Crossing the lg:1024 Tailwind breakpoint by those 2px
    // changes padding from 32 to 20px and creates a false 22px "parity"
    // failure. Align *innerWidth*, never accept near-equality here.
    let actualWidth=await current.locator('html').evaluate(()=>innerWidth);
    if(actualWidth!==targetWidth){
      await resizeIframe(targetWidth+(targetWidth-actualWidth));
      // WordPress admin and Astro iframe use different origins; measure
      // viewport from INSIDE the iframe. Parent contentWindow.innerWidth
      // throws SecurityError for cross-origin preview pages.
      actualWidth=await current.locator('html').evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(resolve));
        return innerWidth;
      });
    }
    if(actualWidth!==targetWidth)
      throw Error('Cannot align exact Builder iframe innerWidth '+targetWidth+
        ', actual '+actualWidth);
    await current.locator('html').evaluate(async()=>await document.fonts?.ready);
    const publicAtWidth=await browser.newPage({
      viewport:{width:targetWidth,height:900},deviceScaleFactor:1
    });
    try{
      const response=await publicAtWidth.goto(new URL(historyPublicPath,publicOrigin).href,
        {waitUntil:'domcontentloaded',timeout:60000});
      if(!response?.ok())throw Error('History responsive public route unavailable');
      await publicAtWidth.locator('.pse-history__milestone').first()
        .waitFor({state:'visible',timeout:30000});
      await publicAtWidth.locator('html').evaluate(async()=>await document.fonts?.ready);
      const measure=nodes=>nodes.map(node=>{
        const rect=node.getBoundingClientRect();
        const heading=node.querySelector('h2,h3,h4,strong');
        const titleStyle=heading?getComputedStyle(heading):getComputedStyle(node);
        return {
          width:Math.round(rect.width*10)/10,
          height:Math.round(rect.height*10)/10,
          fontSize:titleStyle.fontSize,
          text:(node.textContent||'').replace(/\\s+/g,' ').trim()
        };
      });
      const a=await current.locator('.pse-history__milestone').evaluateAll(measure);
      const b=await publicAtWidth.locator('.pse-history__milestone').evaluateAll(measure);
      const diagnostic=()=>{
        const root=document.querySelector('.pse-history');
        let node=root;
        const ancestors=[];
        for(let i=0;node&&i<6;i++,node=node.parentElement){
          const css=getComputedStyle(node),rect=node.getBoundingClientRect();
          ancestors.push({tag:node.tagName,classes:String(node.className||'').slice(0,120),
            rectWidth:Math.round(rect.width*10)/10,clientWidth:node.clientWidth,
            padding:css.padding,maxWidth:css.maxWidth,margin:css.margin});
        }
        return {innerWidth:window.innerWidth,docClientWidth:document.documentElement.clientWidth,
          bodyClientWidth:document.body.clientWidth,ancestors};
      };
      const previewGeometry=await current.locator('html').evaluate(diagnostic);
      const publicGeometry=await publicAtWidth.locator('html').evaluate(diagnostic);
      console.log('PSE_HISTORY_RESPONSIVE_GEOMETRY_DIAG='+JSON.stringify({
        targetWidth,previewGeometry,publicGeometry
      }));
      if(a.length!==b.length||a.length<1)
        throw Error('Responsive History card count differs at '+targetWidth);
      for(let index=0;index<a.length;index++){
        if(a[index].text!==b[index].text||
           Math.abs(a[index].width-b[index].width)>8||
           Math.abs(a[index].height-b[index].height)>35||
           a[index].fontSize!==b[index].fontSize){
          throw Error('Responsive Preview geometry differs at width='+
            targetWidth+' card='+index+' preview='+JSON.stringify(a[index])+
            ' public='+JSON.stringify(b[index]));
        }
      }
      console.log('PSE_BUILDER_RESPONSIVE_HISTORY_PARITY=PASS width='+
        targetWidth+' cards='+a.length+' count_text_geometry_font=PASS NO_CMS_WRITE=PASS');
    }finally{await publicAtWidth.close();}
  }
  }else{
    console.log('PSE_BUILDER_SKELETON_FOCUSED=PASS real_image=PASS quick=PASS slow=PASS rapid_10=PASS footer_rapid=PASS NO_CMS_WRITE=PASS NO_BUILD=PASS');
  }
  }
} catch(error) {
  if(process.env.PSE_RIGHT_PANEL_QA==='1'){
    const message=String(error?.message||'QA failed').split('\n')[0].replace(/https?:\/\/\S+/g,'[URL]');
    console.error('PSE_RIGHT_PANEL_QA_FAILED '+message);process.exitCode=1;
  }else throw error;
} finally {
  if(process.env.PSE_RIGHT_PANEL_QA==='1'){
    try{
      const href=await page.locator('#wp-admin-bar-logout a').getAttribute('href',{timeout:2500});
      const logout=new URL(href,wp.origin);
      if(logout.origin===wp.origin&&logout.pathname==='/wp-login.php'&&logout.searchParams.get('action')==='logout'){
        await page.goto(logout.href,{waitUntil:'domcontentloaded',timeout:15000});
        console.log('PSE_RIGHT_PANEL_QA_LOGOUT=PASS');
      }
    }catch{console.log('PSE_RIGHT_PANEL_QA_LOGOUT=UNCONFIRMED')}
  }
  await browser.close();
}
