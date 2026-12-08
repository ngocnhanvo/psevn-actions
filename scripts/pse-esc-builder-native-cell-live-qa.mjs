/** Read-only WordPress/Visual Builder click contract. Never saves content or builds. */
import { chromium } from 'playwright';
const lines=String(process.env.ENV_FILE||'').split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/,''));
const matches=lines.filter(s=>s.startsWith('WC_URL='));
if(matches.length!==1)throw Error('Expected one configured WP origin');
const wp=new URL(matches[0].slice(7).replace(/^['"]|['"]$/g,''));
if(wp.protocol!=='https:'||!wp.hostname||wp.username||wp.password||wp.search||wp.hash||!['','/'].includes(wp.pathname))
 throw Error('Invalid WordPress origin');
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:980}});
try {
 await page.goto(wp.origin+'/wp-admin/',{waitUntil:'domcontentloaded',timeout:60000});
 if(await page.locator('#user_login').count()){
   await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME||'');
   await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD||'');
   const body=await page.locator('body').innerText();
   const m=body.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)||body.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
   if(m){const a=+m[1],b=+m[3];const result=({'+':a+b,'-':a-b,'x':a*b,'×':a*b,'*':a*b})[m[2]];const input=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();if(!await input.count())throw Error('Login CAPTCHA cannot be resolved by connected QA');await input.fill(String(result))}
   await Promise.all([page.waitForLoadState('domcontentloaded'),page.locator('#wp-submit').click()]);
 }
 if(page.url().includes('wp-login'))throw Error('WordPress login rejected');
 await page.goto(wp.origin+'/wp-admin/edit.php?post_type=page&page=esc-visual-builder',{waitUntil:'domcontentloaded',timeout:60000});
 await page.locator('#esc-vb-page').waitFor({state:'visible',timeout:30000});
 // Independent WordPress/VPS signed-result readback, before testing UI.
 // This uses only the existing privileged status endpoint, never Build Website.
 await page.waitForFunction(()=>Boolean(window.vcsBuild?.ajax_url && window.vcsBuild?.nonce),
   null,{timeout:30000});
 const deployState=await page.evaluate(async()=>{
   const body=new URLSearchParams({
     action:'vcs_check_build_status',nonce:window.vcsBuild.nonce
   });
   const response=await fetch(window.vcsBuild.ajax_url,{
     method:'POST',credentials:'same-origin',
     headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8'},
     body:body.toString()
   });
   const result=await response.json().catch(()=>null);
   return {http:response.status,accepted:result?.success===true,
     state:String(result?.data?.status||''),active:result?.data?.build_active===true,
     transport:String(result?.data?.transport||''),
     sourceSha:String(result?.data?.source_sha||''),
     lastStatus:String(result?.data?.last_build_status||''),
     requestId:String(result?.data?.request_id||'')};
 });
 const wantedSha='5ea20cddaa1df76bdabc7feaa2c0d52f0aed713a';
 if(deployState.http!==200||!deployState.accepted||
   deployState.state!=='success'||deployState.active||
   deployState.transport!=='direct'||deployState.sourceSha!==wantedSha||
   !deployState.lastStatus.includes('VPS đã build, deploy và kiểm tra production thành công.'))
   throw Error('Signed WordPress/VPS release SHA or completion not verified: '+
     JSON.stringify(deployState));
 console.log('PSE_WP_VPS_REVISION=PASS source_sha='+deployState.sourceSha+
   ' transport='+deployState.transport+' state='+deployState.state+
   ' active=false request_id='+deployState.requestId+' READ_ONLY=true');
 // The Builder itself selects WordPress's homepage by default. Use that
 // canonical Page ID instead of guessing a translated display name.
 const homePageId=await page.locator('#esc-vb-page').inputValue();
 const options=await page.locator('#esc-vb-page option').evaluateAll(nodes=>nodes.map(n=>({value:n.value,label:n.textContent.trim()})));
 const contact=options.find(o=>/^Liên hệ$/i.test(o.label));
 if(!contact)throw Error('Contact page is unavailable in Visual Builder');
 await page.locator('#esc-vb-page').selectOption(contact.value);
 await Promise.all([page.waitForLoadState('domcontentloaded'),page.getByRole('button',{name:'Mở trang'}).click()]);
 const preview=page.frameLocator('#esc-vb-frame');
 const office=preview.locator('.pse-contact-office .pse-location-card');
 let contactError='';
 try{
   await office.waitFor({state:'visible',timeout:20000});
 }catch(error){
   // Fail fast on a missing source section. Record safe structural facts,
   // not the actual WordPress contact details or session-bearing URLs.
   const diagnostic=await preview.locator('body').evaluate(body=>({
     pathname:location.pathname,
     tableIds:[...document.querySelectorAll('[data-tablepress-preview]')]
       .map(el=>el.getAttribute('data-tablepress-preview')).slice(0,30),
     officeCount:body.querySelectorAll('.pse-contact-office').length,
     cardCount:body.querySelectorAll('.pse-location-card').length,
     tableCount:body.querySelectorAll('[data-tablepress-preview]').length,
     iframeTitle:document.title.slice(0,100),
   })).catch(e=>({readError:String(e).slice(0,160)}));
   console.log('PSE_CONTACT_RENDER_DIAGNOSTIC='+JSON.stringify(diagnostic));
   contactError='office location card not rendered or not visible';
 }
 if(!contactError){
 // Confirm only canonical physical ESC cells, never an inferred text value.
 // A transiently missing/partial CMS row must be diagnosed without aborting
 // independent homepage and Page-source coverage checks.
 const expectedFields=['name','address','phone','fax','email','mapUrl'];
 const missing=[];
 for(const field of expectedFields){
   const cell=office.locator('[data-esc-builder-cell-row="0"][data-esc-builder-cell-field="'+field+'"]');
   const rows=await cell.evaluateAll(nodes=>nodes.map(node=>({
     row:node.getAttribute('data-esc-builder-cell-row'),
     field:node.getAttribute('data-esc-builder-cell-field')
   })));
   // Phone/email can be displayed both as a link and text; both must map
   // to the SAME physical TablePress cell, not to one DOM location only.
   if(!rows.length||rows.some(x=>x.row!=='0'||x.field!==field))
     missing.push(field);
 }
 const physicalRow=await office.getAttribute('data-esc-builder-row');
 if(missing.length||physicalRow!=='0'){
   const shape=await office.evaluate(node=>({
     pathname:location.pathname,
     physicalRow:node.getAttribute('data-esc-builder-row'),
     renderedFields:[...node.querySelectorAll('[data-esc-builder-cell-field]')]
       .map(el=>({row:el.getAttribute('data-esc-builder-cell-row'),
         field:el.getAttribute('data-esc-builder-cell-field')})),
     tableIds:[...document.querySelectorAll('[data-tablepress-preview]')]
       .map(el=>el.getAttribute('data-tablepress-preview')).slice(0,20),
   })).catch(()=>({readError:'iframe shape unavailable'}));
   console.log('PSE_CONTACT_SOURCE_FIELD_DIAGNOSTIC='+JSON.stringify({
     missing,expectedRow:'0',shape
   }));
   contactError='physical Contact ESC cell mapping missing or ambiguous';
 }else{
 console.log('PSE_CONTACT_SOURCE_COORDINATES=PASS fields=6 row=0 READ_ONLY=true');
 const values=office.locator('dd');
 const count=await values.count();
 if(count<2)throw Error('Contact ESC office lacks address/phone source values');
 // A click on the actual ESC source value must select that source cell, never a guessed section title.
 await values.nth(0).click();
 await page.locator('#esc-vb-edit-row').waitFor({state:'visible',timeout:25000});
 await page.waitForFunction(()=>document.querySelector('#esc-vb-edit-row')?.value==='0:address',{timeout:20000});
 const addressValue=await page.locator('#esc-vb-edit-title').inputValue();
 if(!addressValue.trim()||addressValue==='Trụ sở chính')throw Error('Address click selected a heading instead of its ESC Table cell');
 // Release acceptance: only a WordPress-verified physical cell becomes blue.
 const selectedAddress=office.locator('[data-esc-builder-cell-row="0"][data-esc-builder-cell-field="address"][data-esc-vb-text-selected]').first();
 await selectedAddress.waitFor({state:'attached',timeout:18000});
 const addressHighlight=await selectedAddress.evaluate(node=>{
   const style=getComputedStyle(node);
   return {outline:style.outlineStyle,color:style.outlineColor,width:style.outlineWidth,
     row:node.getAttribute('data-esc-builder-cell-row'),
     field:node.getAttribute('data-esc-builder-cell-field')};
 });
 if(addressHighlight.outline!=='dashed'||addressHighlight.color!=='rgb(37, 99, 235)'||
    addressHighlight.width!=='2px'||addressHighlight.row!=='0'||addressHighlight.field!=='address')
   throw Error('Verified Contact address did not receive exact blue editable-cell highlight: '+
     JSON.stringify(addressHighlight));
 await values.nth(1).click();
 await page.waitForFunction(()=>document.querySelector('#esc-vb-edit-row')?.value==='0:phone',{timeout:20000});
 const phoneValue=await page.locator('#esc-vb-edit-title').inputValue();
 if(!phoneValue.trim()||phoneValue===addressValue)throw Error('Phone click did not select its distinct source cell');
 const selectedPhone=office.locator('[data-esc-builder-cell-row="0"][data-esc-builder-cell-field="phone"][data-esc-vb-text-selected]').first();
 await selectedPhone.waitFor({state:'attached',timeout:18000});
 const moved=await office.evaluate(node=>({
   selected:[...node.querySelectorAll('[data-esc-vb-text-selected]')]
     .map(el=>({row:el.getAttribute('data-esc-builder-cell-row'),
       field:el.getAttribute('data-esc-builder-cell-field')}))
 }));
 if(moved.selected.length!==1||moved.selected[0].row!=='0'||moved.selected[0].field!=='phone')
   throw Error('Selection feedback retained a stale or wrong WordPress cell: '+
     JSON.stringify(moved));
 console.log('PSE_VB_SELECTION_FEEDBACK_LIVE=PASS address_blue_exact_cell=PASS phone_moved=PASS no_extra_blue=PASS NO_CMS_WRITE=PASS');
 if(!await page.locator('#esc-vb-image-editor').isHidden())throw Error('Image editor incorrectly opened for a text cell');
 }
 }
 // Verify the independent Media workflow: clicking an actual ESC Table image
 // opens the image picker panel, never the text editor. No Save is performed.
 if(!homePageId||!options.some(o=>o.value===homePageId))
   throw Error('WordPress did not select a homepage in Visual Builder');
 await page.locator('#esc-vb-page').selectOption(homePageId);
 await Promise.all([page.waitForLoadState('domcontentloaded'),page.getByRole('button',{name:'Mở trang'}).click()]);
 const homeFrame=page.frameLocator('#esc-vb-frame');
 // A visible iframe body is not proof that the deferred Astro selection
 // module finished bootstrapping. Wait for its installed style sentinel,
 // avoiding a false click failure when WordPress switches Page source.
 await homeFrame.locator('style[data-esc-vb-item-pick-style]')
   .waitFor({state:'attached',timeout:60000});
 const images=homeFrame.locator('img[data-esc-builder-image-row][data-esc-builder-image-field]');
 await images.first().waitFor({state:'visible',timeout:90000});
 await images.first().click({force:true});
 await page.locator('#esc-vb-image-editor').waitFor({state:'visible',timeout:30000});
 if(!await page.locator('#esc-vb-text-editor').isHidden())throw Error('Text editor incorrectly opened for an ESC image cell');
 if(!(await page.locator('#esc-vb-image-caption').innerText()).trim())
   throw Error('Image editor did not identify its canonical ESC source');
 // Section lifecycle: verify that a real Preview click exposes the new
 // Page-only removal action. Do NOT activate confirmation or Save in live QA.
 const removeSection=page.locator('#esc-vb-section-remove-open');
 await removeSection.waitFor({state:'visible',timeout:15000});
 if(await removeSection.isDisabled())
   throw Error('Source-selected Page section cannot enter guarded removal mode');
 if(await page.locator('#esc-vb-section-order-open').count()!==1)
   throw Error('Direct Preview section swap inspector missing');
 console.log('PSE_BUILDER_SECTION_REMOVE_CONTROL=PASS selected_preview=true READ_ONLY=true');
 // PSE homepage latest news has local ESC Table tab configuration but the
 // fetched Posts themselves belong to WordPress. The normal tab click must
 // remain interactive, while Alt+click selects the exact local ESC source.
 const newsTabs=homeFrame.locator('.pse-news [data-pse-news-tab]');
 const newsCount=await newsTabs.count();
 if(newsCount>=2){
   const second=newsTabs.nth(1),first=newsTabs.first();
   await second.click();
   if(await second.getAttribute('aria-selected')!=='true')
     throw Error('PSE_LATEST_NEWS_TAB=FAIL native tab interaction intercepted');
   await first.click();
   if(await first.getAttribute('aria-selected')!=='true')
     throw Error('PSE_LATEST_NEWS_TAB=FAIL returning to first tab');
   const localCell=first.locator('[data-esc-builder-cell-row="0"][data-esc-builder-cell-field]');
   if(await localCell.count()!==1)
     throw Error('PSE_LATEST_NEWS_SOURCE=FAIL first ESC tab label not mapped');
   const field=await localCell.getAttribute('data-esc-builder-cell-field');
   if(!['label','title'].includes(field||''))
     throw Error('PSE_LATEST_NEWS_SOURCE=FAIL unsupported local field '+field);
   await localCell.click({modifiers:['Alt']});
   await page.waitForFunction(expected=>
     document.querySelector('#esc-vb-edit-row')?.value===expected,
     '0:'+field,{timeout:20000});
   console.log('PSE_LATEST_NEWS_TAB_SOURCE=PASS normal_tab=PASS alt_source='+field+
     ' Posts_API=READ_ONLY no_CMS_write=true');
 }else{
   console.log('PSE_LATEST_NEWS_TAB_SOURCE=NOT_TESTED no published news tabs on current Page');
 }
 // A PSE Footer heading is a localized WordPress Info scalar, not an
 // automatically generated ESC Table row or a hard-coded Astro string.
 // Read-only production QA: real click → protected REST → editor → draft
 // visible in Preview → Cancel restores the original text. Never Save CMS.
 for(const field of ['footer_title_company','footer_title_certifications','footer_title_verification']){
   const title=homeFrame.locator('#footer-contact [data-esc-vb-footer-field="'+field+'"]');
   await title.waitFor({state:'visible',timeout:25000});
   // CSS text-transform: uppercase affects innerText but not the actual
   // WordPress Info value. Compare the canonical DOM text node instead.
   const original=(await title.textContent()||'').trim();
   if(!original)throw Error('PSE_FOOTER_TITLE=FAIL empty source heading '+field);
   console.log('PSE_FOOTER_TITLE_CLICK field='+field+' text='+JSON.stringify(original));
   await title.click();
   const editor=page.locator('#esc-vb-footer-editor');
   await editor.waitFor({state:'visible',timeout:30000});
   const textarea=page.locator('#esc-vb-footer-value');
   try{
     await page.waitForFunction(expected=>{
       const pane=document.getElementById('esc-vb-footer-editor');
       const input=document.getElementById('esc-vb-footer-value');
       const source=pane?.querySelector('.esc-vb-footer-note')?.textContent||'';
       return Boolean(pane && getComputedStyle(pane).display!=='none' &&
         input && !input.disabled && input.value===expected.original &&
         source.includes('WordPress Info #'));
     },{field,original},{timeout:9000});
   }catch(error){
     const state=await page.evaluate(expected=>{
       const pane=document.getElementById('esc-vb-footer-editor');
       const input=document.getElementById('esc-vb-footer-value');
       const aside=document.querySelector('#esc-vb-layout .esc-vb-sidebar');
       const desc=pane?.querySelector('.esc-vb-footer-note')?.textContent||'';
       const status=pane?.querySelector('[role="status"]')?.textContent||'';
       return {field:expected.field,source:desc.slice(0,160),status:status.slice(0,220),
         found:!!pane,hidden:pane?.hidden,display:pane?getComputedStyle(pane).display:'',
         inputDisabled:input?.disabled,inputMatches:input?.value===expected.original,
         inputLength:input?.value.length,expectedLength:expected.original.length,
         sidebarLoading:aside?.getAttribute('data-esc-vb-loading'),
         selectedCount:document.querySelectorAll('[data-esc-vb-text-selected]').length};
     },{field,original});
     console.log('PSE_FOOTER_TITLE_SOURCE_DIAG='+JSON.stringify(state));
     throw new Error('PSE_FOOTER_TITLE_READ=FAIL '+field+' '+error.message);
   }
   await homeFrame.locator('#footer-contact [data-esc-vb-footer-field="'+field+'"][data-esc-vb-text-selected]')
     .waitFor({state:'attached',timeout:6000})
     .catch(async()=>{
       const mark=await title.evaluate(node=>({
         pending:node.hasAttribute('data-esc-vb-footer-pending'),
         selected:node.hasAttribute('data-esc-vb-text-selected'),
         candidate:node.getAttribute('data-esc-vb-footer-field'),
         sourceText:node.textContent?.trim().slice(0,70)
       }));
       throw Error('PSE_FOOTER_TITLE=FAIL verified selection outline '+field+' '+JSON.stringify(mark));
     });
   const candidate=original+' — bản nháp kiểm thử';
   await textarea.fill(candidate);
   const iframeHandle=await page.locator('#esc-vb-frame').elementHandle();
   const liveFrame=await iframeHandle?.contentFrame();
   if(!liveFrame)throw Error('Cannot observe Footer draft in the real Preview iframe');
   await liveFrame.waitForFunction(({field,expected})=>
     document.querySelector('#footer-contact [data-esc-vb-footer-field="'+field+'"]')
       ?.textContent?.trim()===expected,
     {field,expected:candidate},{timeout:10000});
   // The draft is not persisted. Clicking Cancel leaves WordPress unchanged.
   await editor.getByRole('button',{name:'Hủy thay đổi'}).click();
   await page.waitForFunction(expected=>
     document.querySelector('#esc-vb-footer-value')?.value===expected,
     original,{timeout:10000});
   await liveFrame.waitForFunction(({field,original})=>
     document.querySelector('#footer-contact [data-esc-vb-footer-field="'+field+'"]')
       ?.textContent?.trim()===original,
     {field,original},{timeout:10000});
   console.log('PSE_FOOTER_TITLE_EDIT=PASS field='+field+
     ' source=WordPress_Info verified=PASS draft=PASS cancel=PASS NO_CMS_WRITE=true');
 }
 // Utility links are raw ESC Table S1 rows. Verify the physical row and
 // the exact source field on the displayed link; no external navigation.
 const utilityRows=homeFrame.locator('.pse-tools__links li[data-esc-builder-row]');
 const utilityCount=await utilityRows.count();
 if(utilityCount>0){
   const selected=utilityRows.first();
   const row=await selected.getAttribute('data-esc-builder-row');
   const source=selected.locator('[data-esc-builder-cell-row][data-esc-builder-cell-field]').first();
   const field=await source.getAttribute('data-esc-builder-cell-field');
   if(!/^[0-9]+$/.test(row||'')||!['label','title','href','url'].includes(field||'') ||
      await source.getAttribute('data-esc-builder-cell-row')!==row)
     throw Error('PSE_UTILITIES_SOURCE=FAIL invalid physical row or ESC local field');
   // A source-owned link's visible arrow belongs to the parent <a> href
   // field. Normal click must open that canonical URL editor without
   // navigating; Alt+click on an anchor is a native browser shortcut and is
   // not the production-first interaction contract.
   const arrow=selected.locator('a[data-esc-builder-cell-row][data-esc-builder-cell-field] span[aria-hidden="true"]').first();
   if(!await arrow.count())throw Error('PSE_UTILITIES_SOURCE=FAIL missing source link arrow');
   await arrow.click();
   await page.locator('#esc-vb-text-editor').waitFor({state:'visible',timeout:20000});
   await page.waitForFunction(expected=>
     document.querySelector('#esc-vb-edit-row')?.value===expected,
     row+':'+field,{timeout:20000});
   console.log('PSE_UTILITIES_SOURCE=PASS physical_row='+row+' field='+field+' READ_ONLY=true');
 }else{
   console.log('PSE_UTILITIES_SOURCE=NOT_TESTED no visible useful-link items on current Page');
 }
 // Wave 1 G1/G2/G3 Builder preview smoke (READ ONLY): not a Save test.
 // Header Menu markers and capability cues must exist in the deployed iframe;
 // activating the menu must never switch the inspected WordPress Page.
 const menuItems=homeFrame.locator('#main-header [data-esc-vb-menu-item-id]');
 await menuItems.first().waitFor({state:'attached',timeout:30000});
 const editableMenu=homeFrame.locator('#main-header [data-esc-vb-menu-item-id][data-esc-vb-region-state="editable"]');
 if(await editableMenu.count()<1)
   throw Error('Wave1 menu editability markers missing on deployed Builder preview');
 const toggle=homeFrame.locator('#desktop-menu button[data-menu-trigger]:visible').first();
 if(!await toggle.count())throw Error('Wave1 Header dropdown toggle unavailable');
 const previewUrl=await page.locator('#esc-vb-frame').getAttribute('src');
 await toggle.click();
 if(await toggle.getAttribute('aria-expanded')!=='true')
   throw Error('Wave1 Builder intercepted dropdown open');
 // Desktop hover intentionally keeps an open dropdown expanded on mouse
 // clicks. Verify the pointer contract, then keyboard Enter must close it.
 const hoverPointer=await toggle.evaluate(() =>
   window.matchMedia('(hover: hover) and (pointer: fine)').matches);
 if(hoverPointer){
   await toggle.click();
   if(await toggle.getAttribute('aria-expanded')!=='true')
     throw Error('Wave1 Builder pointer click unexpectedly closed hovered dropdown');
 }
 await toggle.focus();
 await toggle.press('Enter');
 if(await toggle.getAttribute('aria-expanded')!=='false')
   throw Error('Wave1 Builder keyboard dropdown close failed');
 console.log('PSE_WAVE1_MENU_CLOSE=PASS desktop_hover='+hoverPointer+' keyboard_enter=PASS');
 await toggle.click({modifiers:['Alt']});
 await page.locator('#esc-vb-menu-editor').waitFor({state:'visible',timeout:25000});
 if(await page.locator('#esc-vb-frame').getAttribute('src')!==previewUrl)
   throw Error('Wave1 menu click navigated Builder Page unexpectedly');
 const visibleLink=homeFrame.locator('#desktop-menu a[href]:visible').first();
 if(await visibleLink.count()){
   await visibleLink.click();
   if(await page.locator('#esc-vb-frame').getAttribute('src')!==previewUrl)
     throw Error('Wave1 menu link navigated Builder Page unexpectedly');
 }
 const wpFields=homeFrame.locator('#footer-contact [data-esc-vb-footer-field][data-esc-vb-region-state="editable"]');
 await wpFields.first().waitFor({state:'visible',timeout:20000});
 await wpFields.first().click();
 await page.locator('#esc-vb-footer-editor').waitFor({state:'visible',timeout:20000});
 const footerRowStates=await homeFrame.locator('#footer-contact [data-esc-vb-footer-asset-row]').evaluateAll(nodes=>nodes.map(node=>({
   row:node.getAttribute('data-esc-vb-footer-asset-row'),
   state:node.getAttribute('data-esc-vb-region-state'),
   label:node.getAttribute('data-esc-vb-region-label')?.includes('quyền')?'permission_denied':'other'
 })));
 const regionCaps=await homeFrame.locator('#esc-vb-region-rules').evaluate(node=>({
   asset:node.getAttribute('data-footer-assets-editable'),
   info:node.getAttribute('data-footer-info-editable'),
   menu:node.getAttribute('data-menu-editable')
 })).catch(()=>({error:'marker_missing'}));
 console.log('PSE_WAVE1_FOOTER_DIAGNOSTIC='+JSON.stringify({rows:footerRowStates,caps:regionCaps}));
 const assetRows=homeFrame.locator('#footer-contact [data-esc-vb-footer-asset-row][data-esc-vb-region-state="editable"]');
 await assetRows.first().waitFor({state:'visible',timeout:20000});
 await assetRows.first().click();
 await page.locator('#esc-vb-footer-assets-editor').waitFor({state:'visible',timeout:20000});
 console.log('PSE_ESC_BUILDER_WAVE1_LIVE=PASS menu_markers=PASS toggle=PASS no_navigation=PASS footer_info_select=PASS footer_esc_select=PASS READ_ONLY=PASS');
 // Verify a user actually can switch the live banner in the iframe.
 // This is a read-only UI change and must NOT select another ESC Table cell.
 const dots=homeFrame.locator('[data-home-slider]:visible [data-slider-dot]');
 const dotCount=await dots.count();
 let bannerDotResult='NOT_TESTED_NO_VISIBLE_SLIDER';
 if(dotCount>=2){
   const nextDot=dots.nth(1);
   await nextDot.click();
   await nextDot.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const current=await nextDot.getAttribute('aria-current');
   if(current!=='true')throw Error('Banner dot click was intercepted by Visual Builder instead of switching slides');
   bannerDotResult='PASS';
 }else{
   console.log('PSE_BANNER_DOT=NOT_TESTED_NO_VISIBLE_SLIDER on current deployed homepage');
 }
 // Production Footer preservation baseline at the three requested widths.
 // This checks DEPLOYED public content only; it does not certify unpublished
 // G1/G2/G3 source code or perform a Builder Save.
 const iframeSrc=await page.locator('#esc-vb-frame').getAttribute('src');
 if(!iframeSrc)throw Error('Builder iframe source missing');
 const publicOrigin=new URL(iframeSrc,page.url()).origin;
 if(publicOrigin===wp.origin)throw Error('Preview origin unexpectedly equals WordPress');
 for(const width of [1440,768,390]){
   const publicPage=await browser.newPage({viewport:{width,height:900}});
   try{
     await publicPage.goto(publicOrigin+'/',{waitUntil:'domcontentloaded',timeout:60000});
     const footer=publicPage.locator('footer#footer-contact');
     await footer.waitFor({state:'visible',timeout:30000});
     const certificates=footer.locator('[aria-labelledby="footer-cert-title"] img');
     const certCount=await certificates.count();
     if(certCount!==3)throw Error('Footer certificate count '+certCount+' at '+width+'px (expected 3)');
     const bct=footer.locator('img[alt*="Bộ Công Thương"]');
     if(await bct.count()<1)throw Error('Footer Bộ Công Thương badge missing at '+width+'px');
     for(const image of [...await certificates.all(),await bct.first()]){
       const src=await image.getAttribute('src');
       if(!src)throw Error('Footer image source empty at '+width+'px');
     }
     const overflow=await publicPage.evaluate(()=>({
       page:document.documentElement.scrollWidth,
       viewport:window.innerWidth
     }));
     if(overflow.page>overflow.viewport+4)
       throw Error('Public page horizontal overflow '+overflow.page+'/'+overflow.viewport+' at '+width+'px');
     console.log('PSE_FOOTER_PUBLIC_BASELINE='+width+'px PASS certificates=3 bct=1 no_overflow=true');
   }finally{await publicPage.close();}
 }
 // Read-only WordPress Page source inventory for the current PSE instance.
 // Use page selector and actual authenticated iframe rather than guessing
 // TablePress IDs from project names; no WordPress REST write is performed.
 const sourceSurvey=[];
 const targets=options.filter(o=>o.value&&o.value!==homePageId).slice(0,29);
 for(const option of targets){
   try{
     await page.locator('#esc-vb-page').selectOption(option.value);
     await Promise.all([
       page.waitForLoadState('domcontentloaded',{timeout:35000}),
       page.getByRole('button',{name:'Mở trang'}).click({timeout:25000})
     ]);
     const frameElement=await page.locator('#esc-vb-frame').elementHandle();
     const contentFrame=await frameElement?.contentFrame();
     if(!contentFrame)throw Error('Selected Page has no Astro Preview frame');
     // Parent WordPress DOMContentLoaded is not an iframe readiness signal.
     // Wait for the exact selected Page identity before reading source rows.
     await contentFrame.waitForURL(
       new RegExp('/esc-builder/preview/'+option.value+'(?:[/?#]|$)'),
       {timeout:50000});
     await contentFrame.locator('style[data-esc-vb-item-pick-style]')
       .waitFor({state:'attached',timeout:50000});
     const result=await contentFrame.locator('body').evaluate(()=>({
       htmlParts:document.querySelectorAll('[data-esc-builder-html-part]').length,
       sections:[...document.querySelectorAll('[data-tablepress-preview]')]
         .filter(n=>!n.parentElement?.closest('[data-tablepress-preview]'))
         .slice(0,32).map(n=>({
           id:n.getAttribute('data-tablepress-preview'),
           source:n.getAttribute('data-esc-builder-api-source')||'static',
           dynamic:n.getAttribute('data-esc-builder-dynamic')==='true',
           rowCount:n.querySelectorAll('[data-esc-builder-row]').length,
           localCells:n.querySelectorAll('[data-esc-builder-cell-row][data-esc-builder-cell-field]').length,
           fields:[...new Set([...n.querySelectorAll('[data-esc-builder-cell-row][data-esc-builder-cell-field]')]
             .map(el=>el.getAttribute('data-esc-builder-cell-field')).filter(Boolean))].sort(),
           mediaFields:[...new Set([...n.querySelectorAll('[data-esc-builder-image-row][data-esc-builder-image-field]')]
             .map(el=>el.getAttribute('data-esc-builder-image-field')).filter(Boolean))].sort()
         }))
     }));
     sourceSurvey.push({pageId:option.value,htmlParts:result.htmlParts,sections:result.sections});
   }catch(error){
     sourceSurvey.push({pageId:option.value,sourceAudit:'NOT_TESTED',
       reason:String(error?.message||error).slice(0,100)});
   }
 }
 console.log('PSE_VB_SOURCE_SITE_INVENTORY='+JSON.stringify({
   inspected:sourceSurvey.length,availablePages:options.length,results:sourceSurvey
 }));
 // Current PSE's actually discovered S1 sources. Don't infer an editable
 // API record from a data row, and don't pass source parity based on HTTP 200.
 // Rendered fields and source-only configuration are distinct. Empty
 // Hotline notes do not render a public paragraph; FAQ visible toggles
 // deliberately never render as text. The Inspector must still expose both
 // native source columns with an authenticated writer.
 const mandatory={
   pse_hotline_vi:['label','phone'],
   pse_faq_vi:['question','answer'],
   pse_history_vi:['date','title','details'],
   pse_vision_vi:['title','details'],
   pse_contact_office_vi:['name','address','phone','fax','email','mapUrl'],
 };
 const found=sourceSurvey.flatMap(page=>page.sections||[]);
 for(const [table,fields] of Object.entries(mandatory)){
   const instances=found.filter(source=>source.id===table);
   if(instances.length!==1)
     throw Error('PSE_VB_PAGE_SOURCE=FAIL missing_or_duplicated '+table+' instances='+instances.length);
   const missing=fields.filter(field=>!instances[0].fields.includes(field));
   if(missing.length)
     throw Error('PSE_VB_PAGE_SOURCE=FAIL '+table+' missing='+missing.join(',')+
       ' present='+instances[0].fields.join(','));
 }
 console.log('PSE_VB_PAGE_SOURCE=PASS all_5_real_ESC_tables=true physical_fields=true READ_ONLY=true');
 const findPageFor=table=>{
   const match=sourceSurvey.find(item=>item.sections?.some(section=>section.id===table));
   if(!match||!options.some(option=>option.value===match.pageId))
     throw Error('Missing published Page owner for source '+table);
   return match.pageId;
 };
 const openSourcePage=async pageId=>{
   await page.locator('#esc-vb-page').selectOption(pageId);
   await Promise.all([
     page.waitForLoadState('domcontentloaded',{timeout:35000}),
     page.getByRole('button',{name:'Mở trang'}).click({timeout:25000})
   ]);
   const iframeHandle=await page.locator('#esc-vb-frame').elementHandle();
   const verifiedFrame=await iframeHandle?.contentFrame();
   if(!verifiedFrame)throw Error('Selected Page has no Preview frame');
   await verifiedFrame.waitForURL(
     new RegExp('/esc-builder/preview/'+pageId+'(?:[/?#]|$)'),
     {timeout:50000});
   await verifiedFrame.locator('style[data-esc-vb-item-pick-style]')
     .waitFor({state:'attached',timeout:45000});
   return page.frameLocator('#esc-vb-frame');
 };
 // A blank optional note has no public <p>, but the canonical value is
 // listed in the authenticated ESC Table text editor for its physical row.
 const hotlineFrame=await openSourcePage(findPageFor('pse_hotline_vi'));
 const labelSource=hotlineFrame.locator(
   '[data-tablepress-preview="pse_hotline_vi"] [data-esc-builder-cell-field="label"]').first();
 await labelSource.waitFor({state:'visible',timeout:25000});
 const noteRow=await labelSource.getAttribute('data-esc-builder-cell-row');
 if(!/^\d+$/.test(noteRow||''))throw Error('Hotline label lacks a canonical source row');
 await labelSource.click({force:true});
 await page.locator('#esc-vb-text-editor').waitFor({state:'visible',timeout:20000});
 for(const sourceOnlyField of ['group','note']){
   await page.waitForFunction(expected=>
     [...(document.querySelector('#esc-vb-edit-row')?.options||[])]
       .some(option=>option.value===expected),
     noteRow+':'+sourceOnlyField,{timeout:25000});
 }
 console.log('PSE_HOTLINE_OPTIONAL_SOURCE_SCHEMA=PASS source_row='+noteRow+
   ' group_and_note_selectable_in_Inspector=true public_placeholder=false NO_CMS_WRITE=true');
 await page.locator('#esc-vb-edit-cancel').click();
 // FAQ visible is a physical TablePress config cell, managed by the native
 // item-visibility control, never a fake text marker on a public question.
 const faqFrame=await openSourcePage(findPageFor('pse_faq_vi'));
 const question=faqFrame.locator(
   '[data-tablepress-preview="pse_faq_vi"] [data-esc-builder-cell-field="question"]').first();
 await question.waitFor({state:'visible',timeout:25000});
 await question.click({force:true,modifiers:['Alt']});
 const visibility=page.locator('#esc-vb-item-visibility-open');
 await visibility.waitFor({state:'visible',timeout:25000});
 if(await visibility.isDisabled())
   throw Error('FAQ source-owned visible column cannot open Inspector');
 await visibility.click();
 await page.locator('#esc-vb-visibility-dialog').waitFor({state:'visible',timeout:25000});
 await page.locator('#esc-vb-visibility-cancel').click();
 console.log('PSE_FAQ_NATIVE_VISIBLE_SCHEMA=PASS source_owned=true inspector_dry_only=true NO_CMS_WRITE=true');
 if(contactError)throw Error('PSE_CONTACT_SOURCE_QA=FAIL '+contactError+
   '; homepage QA completed independently; inspect PSE_CONTACT_RENDER_DIAGNOSTIC');
 console.log('PSE_ESC_BUILDER_LIVE=PASS text_click=PASS image_click=PASS banner_dot_click='+bannerDotResult+' distinct_editors=PASS PUBLIC_FOOTER_1440_768_390=PASS READ_ONLY=PASS NO_BUILD=PASS');
} finally { await browser.close(); }
