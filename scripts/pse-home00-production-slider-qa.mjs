/** Read-only browser QA of the actual PSE Pse_00 ESC Table hero carousel. */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const config = Object.fromEntries(String(process.env.ENV_FILE || '')
  .split(/\r?\n/).map(s => s.trim()).filter(s => s.startsWith('WC_URL_CLIENT='))
  .map(s => ['WC_URL_CLIENT', s.slice('WC_URL_CLIENT='.length).replace(/^['"]|['"]$/g, '')]));
const base = new URL(config.WC_URL_CLIENT || '');
if (base.protocol !== 'https:' || !base.hostname || base.username || base.password ||
    !['', '/'].includes(base.pathname) || base.search || base.hash || base.port) {
  throw new Error('Invalid configured public PSE origin');
}
const target = new URL('/trang-chu', base.origin).href;
mkdirSync('artifacts/pse-home00', {recursive:true});
const browser = await chromium.launch({headless:true, args:['--no-sandbox', '--disable-dev-shm-usage']});
const output = [];
try {
  for (const scenario of [
    {name:'desktop',width:1440,height:900},
    {name:'mobile',width:390,height:844},
    {name:'small-mobile',width:320,height:720},
  ]) {
    const page = await browser.newPage({viewport:{width:scenario.width,height:scenario.height}, deviceScaleFactor:1});
    try {
      const response = await page.goto(target, {waitUntil:'domcontentloaded',timeout:45000});
      if (!response?.ok()) throw new Error(scenario.name + ' HTTP ' + response?.status());
      const slider = page.locator('[data-pse-slider]').first();
      await slider.waitFor({state:'visible',timeout:20000});
      const items = slider.locator('[data-pse-slide]');
      const count = await items.count();
      if (count < 2) throw new Error(scenario.name + ' expected 2+ ESC Table slides: '+count);
      const first = await items.first().evaluate(el => ({
        active:el.classList.contains('is-active'),
        alt:el.querySelector('img')?.alt || '',
      }));
      if (!first.active) throw new Error(scenario.name + ' first slide was not active');
      const deferred = await slider.locator('source[data-deferred-media]').count();
      if (deferred < 1) throw new Error(scenario.name + ' published inactive desktop source missing');

      await page.waitForFunction(() => {
        const img = document.querySelector('[data-pse-slider] [data-pse-slide].is-active img');
        return Boolean(img?.complete && img.naturalWidth > 1 && !img.currentSrc.startsWith('data:'));
      }, null, {timeout:20000});

      // The single CMS asset must be visible in full at both viewport widths.
      // A 490px fixed mobile frame or object-fit: cover would fail this proof.
      const measureUncropped = async () => slider.evaluate((root) => {
        const slide = root.querySelector('[data-pse-slide].is-active');
        const img = slide?.querySelector('img');
        const frame = root.getBoundingClientRect();
        const style = img ? getComputedStyle(img) : null;
        const ratio = img?.naturalWidth && img?.naturalHeight
          ? img.naturalWidth / img.naturalHeight : 0;
        return {
          objectFit: style?.objectFit || null,
          frameWidth: frame.width,
          frameHeight: frame.height,
          imageRatio: ratio,
          imageSrc: img?.getAttribute('src') || '',
          expectedHeight: ratio > 0 ? frame.width / ratio : 0,
        };
      });
      // Regression for the two exact Lighthouse Accessibility findings.
      // Keep the physical controls keyboard reachable even when 14 dots
      // cannot all fit on a 320px viewport.
      const touchTargets = await slider.locator('[data-pse-dot]').evaluateAll(buttons =>
        buttons.map(button => {
          const box=button.getBoundingClientRect();
          return {name:button.getAttribute('aria-label'),width:box.width,height:box.height};
        }));
      if (scenario.width < 768 && touchTargets.some(item => item.width < 24 || item.height < 24)) {
        throw new Error(scenario.name + ' Lighthouse target-size FAIL: ' +
          JSON.stringify(touchTargets.filter(item => item.width < 24 || item.height < 24)));
      }
      const launcher = page.locator('#pse-agent-open');
      if (await launcher.count()) {
        const visibleName = (await launcher.innerText()).trim().replace(/\\s+/g,' ');
        const accessibleName = await launcher.getAttribute('aria-label') || '';
        if (!visibleName || !accessibleName.includes(visibleName)) {
          throw new Error('PSE agent accessible name must include visible label: ' +
            JSON.stringify({visibleName,accessibleName}));
        }
      }
      if (scenario.width === 320) {
        const pagination = await slider.locator('.pse-hero__pagination').evaluate(el => ({
          clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,
          overflowX:getComputedStyle(el).overflowX,
        }));
        if (pagination.scrollWidth <= pagination.clientWidth || pagination.overflowX !== 'auto') {
          throw new Error('320px banner dot list must remain scrollable: '+JSON.stringify(pagination));
        }
      }
      const firstGeometry = await measureUncropped();
      if (firstGeometry.objectFit !== 'contain' ||
          firstGeometry.imageRatio <= 0 ||
          Math.abs(firstGeometry.frameHeight - firstGeometry.expectedHeight) > 4) {
        throw new Error(scenario.name + ' banner is cropped or distorted: ' +
          JSON.stringify(firstGeometry));
      }
      if (output[0] && output[0].firstGeometry.imageSrc !== firstGeometry.imageSrc) {
        throw new Error('Desktop and mobile resolved different WordPress banner sources');
      }
      if (scenario.name === 'mobile' && firstGeometry.frameHeight > scenario.height * 0.85) {
        throw new Error('Mobile still renders a portrait-height landscape banner: ' +
          JSON.stringify(firstGeometry));
      }

      await slider.locator('[data-pse-dot="1"]').click();
      await page.waitForFunction(() => {
        const slider = document.querySelector('[data-pse-slider]');
        const second = slider?.querySelectorAll('[data-pse-slide]')[1];
        const img = second?.querySelector('img');
        return Boolean(second?.classList.contains('is-active') &&
          img?.complete && img.naturalWidth > 1 && !img.currentSrc.startsWith('data:'));
      }, null, {timeout:20000});

      const changedGeometry = await measureUncropped();
      if (changedGeometry.objectFit !== 'contain' || changedGeometry.imageRatio <= 0 ||
          Math.abs(changedGeometry.frameHeight - changedGeometry.expectedHeight) > 4) {
        throw new Error(scenario.name + ' second CMS banner crops after slide change: ' +
          JSON.stringify(changedGeometry));
      }
      const second = await items.nth(1).locator('img').evaluate(img => ({
        naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,
        srcPath:(()=>{try{return new URL(img.currentSrc).pathname}catch{return ''}})(),
      }));
      await slider.locator('[data-pse-dot="0"]').click();
      await page.waitForFunction(() => Boolean(
        document.querySelector('[data-pse-slider] [data-pse-slide]')?.classList.contains('is-active')
      ),null,{timeout:10000});
      const secondGeometry = await measureUncropped();
      // The active first image's original source is still the exact same
      // WordPress image on mobile and desktop. Responsive srcset variants are allowed.
      const check={scenario:scenario.name,count,first,deferred,second,prevWorks:true,
        firstGeometry,secondGeometry,origin:base.origin};
      output.push(check);
      console.log('PSE_REAL_HERO_LIVE_QA='+JSON.stringify(check));
    } finally {
      await page.close();
    }
  }
  writeFileSync('artifacts/pse-home00/qa.json',JSON.stringify(output,null,2)+'\n');
  console.log('PSE_REAL_HERO_DESKTOP_MOBILE_INTERACTION=PASS');
} finally {await browser.close();}
