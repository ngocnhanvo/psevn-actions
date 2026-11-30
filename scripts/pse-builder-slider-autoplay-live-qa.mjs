/** Read-only browser proof: selected ESC banner never autoplays while editing. */
import { chromium } from 'playwright';

const line = String(process.env.ENV_FILE || '').split(/\r?\n/)
  .map(x => x.trim().replace(/^export\s+/, ''))
  .filter(x => x.startsWith('WC_URL='));
if (line.length !== 1) throw Error('Expected one configured WordPress URL');
const wp = new URL(line[0].slice('WC_URL='.length).replace(/^['"]|['"]$/g, ''));
if (wp.protocol !== 'https:' || !wp.hostname || wp.username || wp.password ||
    wp.port || wp.search || wp.hash || !['', '/'].includes(wp.pathname))
  throw Error('Unexpected WordPress URL');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage({viewport: {width: 1480, height: 950}});
try {
  await page.goto(wp.origin + '/wp-admin/', {waitUntil: 'domcontentloaded', timeout: 60000});
  if (await page.locator('#user_login').count()) {
    await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME || '');
    await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD || '');
    const body = await page.locator('body').innerText();
    const math = body.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i) ||
      body.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if (math) {
      const a=Number(math[1]), b=Number(math[3]);
      const value = {'+':a+b,'-':a-b,'x':a*b,'×':a*b,'*':a*b}[math[2]];
      const input=page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]').first();
      if (!(await input.count())) throw Error('Unable to resolve WordPress arithmetic login');
      await input.fill(String(value));
    }
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.locator('#wp-submit').click()]);
  }
  if (page.url().includes('wp-login')) throw Error('WordPress login failed');

  await page.goto(wp.origin + '/wp-admin/edit.php?post_type=page&page=esc-visual-builder',
    {waitUntil:'domcontentloaded', timeout:60000});
  const pages=page.locator('#esc-vb-page');
  await pages.waitFor({state:'visible',timeout:30000});
  const home=await pages.locator('option').evaluateAll(options=>
    options.map(x=>({value:x.value,label:x.textContent?.trim()||''}))
      .find(x=>/PSE[.]VN\s*[–-]\s*TRANG CHỦ|TRANG CHỦ/i.test(x.label)));
  if (!home?.value) throw Error('Homepage unavailable in Builder picker');
  await pages.selectOption(home.value);
  await Promise.all([page.waitForLoadState('domcontentloaded'),
    page.getByRole('button',{name:'Mở trang'}).click()]);
  const frame=page.frameLocator('#esc-vb-frame');
  // The SSR banner can paint before Builder's authenticated selection
  // handlers hydrate. A visible image alone is NOT a ready editor.
  await frame.locator('style[data-esc-vb-item-pick-style]')
    .waitFor({state:'attached',timeout:90000});
  await frame.locator('html.esc-builder-preview')
    .waitFor({state:'attached',timeout:90000});
  const slider=frame.locator('[data-pse-slider]').first();
  await slider.waitFor({state:'visible',timeout:90000});
  const slides=slider.locator('[data-pse-slide]');
  const count=await slides.count();
  if(count<2)throw Error('Expected at least two production banner items');
  const flag=()=>frame.locator('html[data-esc-builder-autoplay-paused]');
  if(await flag().count())throw Error('Unselected Builder banner is incorrectly paused');

  const photo=slider.locator('[data-pse-slide].is-active img[data-esc-builder-image-row]').first();
  await photo.waitFor({state:'visible',timeout:25000});
  await photo.click({force:true});
  await page.waitForTimeout(700);
  const diagnostic=await frame.locator('body').evaluate(body=>({
    builderPreview:document.documentElement.classList.contains('esc-builder-preview'),
    paused:document.documentElement.hasAttribute('data-esc-builder-autoplay-paused'),
    selected:[...document.querySelectorAll('[data-esc-builder-selected]')]
      .map(el=>({tag:el.tagName.toLowerCase(),role:el.getAttribute('data-esc-vb-region-state')||'',
        hasImage:el.hasAttribute('data-esc-builder-image-row'),
        hasTable:el.hasAttribute('data-tablepress-preview')})).slice(0,8),
    imageCount:body.querySelectorAll('[data-pse-slider] img[data-esc-builder-image-row]').length,
    activeCount:body.querySelectorAll('[data-pse-slide].is-active').length,
    editableCount:body.querySelectorAll('[data-esc-vb-region-state="editable"]').length
  }));
  const inspector=await page.locator('#esc-vb-image-editor').isVisible().catch(()=>false);
  console.log('PSE_BUILDER_PAUSE_DIAGNOSTIC='+JSON.stringify({...diagnostic,inspector}));
  await flag().waitFor({state:'attached',timeout:12000});
  await page.locator('#esc-vb-image-editor').waitFor({state:'visible',timeout:20000});
  const index=()=>slider.locator('[data-pse-slide].is-active').evaluate(el=>
    el.getAttribute('data-esc-builder-row'));
  const before=await index();
  if(before===null)throw Error('Active banner has no canonical source row');

  // Reproduce the reported failure: leave the iframe and inspect WordPress controls.
  await page.locator('#esc-vb-image-editor').hover();
  await page.waitForTimeout(7300);
  if(await index()!==before)throw Error('Banner advanced automatically while image inspector was active');
  if(!(await flag().count()))throw Error('Builder edit pause disappeared after hover loss');
  console.log('PSE_BUILDER_BANNER_AUTOPLAY_PAUSE=PASS 7300ms mouse_in_inspector=true');

  // Manual control still works while edit lock stays in place.
  await slider.locator('[data-pse-next]').click({force:true});
  if(!/^[0-9]+$/.test(before))throw Error('Unusable canonical banner row');
  await slider.locator('[data-pse-slide].is-active:not([data-esc-builder-row="'+before+'"])')
    .waitFor({state:'attached',timeout:20000});
  const after=await index();
  if(after===before)throw Error('Manual banner arrow did not work during editing');
  if(!(await flag().count()))throw Error('Manual banner navigation cleared edit lock');
  console.log('PSE_BUILDER_BANNER_MANUAL_WHILE_PAUSED=PASS source_rows='+count+' NO_CMS_WRITE=true');

  // Reproduce the production gap regression without writing to WordPress.
  // The Builder must paint red/green selection on the original absolutely
  // positioned slide nodes, not reflow them below the carousel frame.
  const tableId=await slider.evaluate(node=>
    node.closest('[data-tablepress-preview]')?.getAttribute('data-tablepress-preview')||'');
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(tableId))
    throw Error('Hero carousel has no verified ESC Table source');
  const sendPick=async(type,extra={})=>page.evaluate(({type,extra})=>{
    const iframe=document.querySelector('#esc-vb-frame');
    if(!(iframe instanceof HTMLIFrameElement)||!iframe.contentWindow)
      throw Error('Missing authenticated Visual Builder Preview');
    iframe.contentWindow.postMessage({type,...extra},new URL(iframe.src,location.href).origin);
  },{type,extra});
  const sourceRow=Number(after);
  const requestId=930100;
  await sendPick('esc-vb-item-pick-start',{tableId,sourceRow,count,requestId});
  try {
    await slider.locator('[data-pse-slide][data-esc-vb-item-source]')
      .waitFor({state:'attached',timeout:12000});
    await slider.locator('[data-pse-next]').click({force:true});
    const destination=slider.locator(
      '[data-pse-slide].is-active:not([data-esc-builder-row="'+after+'"])');
    await destination.waitFor({state:'attached',timeout:20000});
    // Wait until the 480ms slide transition has finished. A forced click
    // can hit the outgoing slide while two slides overlap during the fade;
    // the real user click must hit the now-active destination.
    await page.waitForTimeout(650);
    await destination.click({timeout:12000});
    const pickDiagnostic=await slider.evaluate(host=>({
      picking:document.documentElement.hasAttribute('data-esc-vb-item-picking'),
      active:host.querySelector('[data-pse-slide].is-active')?.getAttribute('data-esc-builder-row'),
      source:[...host.querySelectorAll('[data-esc-vb-item-source]')].map(x=>x.getAttribute('data-esc-builder-row')),
      target:[...host.querySelectorAll('[data-esc-vb-item-target]')].map(x=>x.getAttribute('data-esc-builder-row')),
      tableId:host.closest('[data-tablepress-preview]')?.getAttribute('data-tablepress-preview'),
    }));
    console.log('PSE_BUILDER_BANNER_PICK_DIAGNOSTIC='+JSON.stringify(pickDiagnostic));
    await slider.locator('[data-pse-slide][data-esc-vb-item-target]')
      .waitFor({state:'attached',timeout:12000});
    const layout=await slider.evaluate(host=>{
      const rect=host.getBoundingClientRect();
      return [...host.querySelectorAll('[data-pse-slide]')]
        .filter(slide=>slide.hasAttribute('data-esc-vb-item-source')||
          slide.hasAttribute('data-esc-vb-item-target'))
        .map(slide=>({
          role:slide.hasAttribute('data-esc-vb-item-source')?'source':'target',
          position:getComputedStyle(slide).position,
          topOffset:Math.round(slide.getBoundingClientRect().top-rect.top),
          wronglyRelativized:slide.hasAttribute('data-esc-vb-item-static-position')
        }));
    });
    if(layout.length!==2||layout.some(item=>item.position!=='absolute'||
      Math.abs(item.topOffset)>2||item.wronglyRelativized))
      throw Error('Banner reflowed when selecting red/green Builder items: '+
        JSON.stringify(layout));
    console.log('PSE_BUILDER_BANNER_SWAP_LAYOUT=PASS NO_GAP=true NO_CMS_WRITE=true '+
      JSON.stringify(layout));
  } finally {
    await sendPick('esc-vb-item-pick-clear');
  }

} finally {
  await browser.close();
}
