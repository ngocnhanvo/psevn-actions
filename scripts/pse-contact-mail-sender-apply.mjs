import { chromium } from 'playwright';

if (process.env.GITHUB_REPOSITORY !== 'ngocnhanvo/psevn-actions' || process.env.GITHUB_REF !== 'refs/heads/main') throw Error('Wrong project/ref');
if (!process.env.WP_ADMIN_USERNAME || !process.env.WP_ADMIN_PASSWORD) throw Error('Missing WordPress credentials');
const candidates = String(process.env.ENV_FILE || '').split(/\r?\n/).map(s => s.trim().replace(/^export\s+/, '')).filter(s => s.startsWith('WC_URL='));
if (candidates.length !== 1) throw Error('Unexpected WordPress origin configuration');
const wp = new URL(candidates[0].slice(7).trim().replace(/^['"]|['"]$/g, ''));
if (wp.protocol !== 'https:' || !['admin-pse.webnvn.com','admin.pse.vn'].includes(wp.hostname) || wp.port || wp.username || wp.password || wp.search || wp.hash || !['','/'].includes(wp.pathname)) throw Error('Wrong PSE CMS origin');

const browser = await chromium.launch({headless:true});
const page = await browser.newPage({viewport:{width:1280,height:800}});
async function visit(path) {
  const response = await page.goto(wp.origin + path, {waitUntil:'domcontentloaded',timeout:60000});
  if (new URL(page.url()).origin !== wp.origin) throw Error('Unexpected redirect origin');
  if (!response || response.status() !== 200) throw Error('Page HTTP ' + response?.status());
}
const target = '[_site_title] <wordpress@pse.vn>';
const old = {
  'wpcf7-mail[sender]': '[_site_title] <wordpress@xuongmunonbaohiem.io.vn>',
  'wpcf7-mail-2[sender]': '[_site_title] <wordpress@admin.escvn.com>'
};
try {
  await visit('/wp-login.php');
  if (await page.locator('#user_login').count()) {
    await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME);
    await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD);
    const loginText = await page.locator('#loginform').innerText();
    const challenge = loginText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (challenge) {
      const a=Number(challenge[1]), b=Number(challenge[3]);
      const solution=challenge[2]==='+'?a+b:challenge[2]==='-'?a-b:a*b;
      const field=page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[type="number"]').first();
      if (!await field.count()) throw Error('Unsupported login challenge');
      await field.fill(String(solution));
    }
    await page.locator('#wp-submit').click({noWaitAfter:true,timeout:90000});
    await page.waitForFunction(() => location.pathname.startsWith('/wp-admin/') && !document.querySelector('#loginform'),null,{timeout:65000});
  }
  await visit('/wp-admin/');
  if (!await page.locator('#adminmenu').count()) throw Error('Admin authentication failed');
  const registry=await page.evaluate(async () => {
    const r=await fetch('/wp-json/pse/v1/contact-form-id',{cache:'no-store'});
    return {status:r.status,body:await r.json().catch(()=>null)};
  });
  if (registry.status !== 200 || Number(registry.body?.id) !== 49442) throw Error('Contact Form registry mismatch');
  const editPath='/wp-admin/admin.php?page=wpcf7&post=49442&action=edit';
  await visit(editPath);
  const expectedNames=Object.keys(old);
  const observed={};
  for (const name of expectedNames) {
    const field=page.locator('[name="'+name+'"]');
    if (await field.count()!==1) throw Error('CF7 sender field missing/ambiguous: '+name);
    observed[name]=await field.inputValue();
    if (observed[name]!==old[name] && observed[name]!==target) throw Error('Unexpected preexisting sender at '+name);
  }
  const before=await page.locator('input[name="wpcf7-mail[recipient]"]').count()
    ? await page.locator('input[name="wpcf7-mail[recipient]"]').inputValue()
    : await page.locator('textarea[name="wpcf7-mail[recipient]"]').inputValue();
  if (before !== '[_site_admin_email]') throw Error('Recipient mismatch; refusing write');
  const mail2=page.locator('input[name="wpcf7-mail-2[active]"]');
  if (await mail2.count() !== 1 || !await mail2.isChecked()) throw Error('Mail 2 not active as expected');
  if (expectedNames.every(name=>observed[name]===target)) {
    console.log('PSE_CF7_SENDER_ALREADY_CORRECT form=49442 both=wordpress@pse.vn');
  } else {
    const tabs=await page.evaluate(()=>[...document.querySelectorAll('a,button,[role="tab"]')].filter(e=>/mail|thư|email|form/i.test((e.textContent||'').trim())||/mail/i.test(e.getAttribute('href')||'')).map(e=>({tag:e.tagName,text:(e.textContent||'').trim().slice(0,65),href:e.getAttribute('href')||'',id:e.id||''})).slice(0,25));
    console.log('PSE_CF7_TAB_DISCOVERY='+JSON.stringify(tabs));
    const mailTab=page.locator('#contact-form-editor-tabs a[href*="mail"], #contact-form-editor-tabs a').filter({hasText:/^(Mail|Thư|Email)$/i}).first();
    if (await mailTab.count()) await mailTab.click();
    else {
      const candidate=page.locator('a[href*="mail-panel"], a[href*="#mail"], [role="tab"]').filter({hasText:/Mail|Thư|Email/i}).first();
      if (await candidate.count()) await candidate.click();
      else throw Error('Mail tab not found; see PSE_CF7_TAB_DISCOVERY');
    }
    for (const name of expectedNames) await page.locator('[name="'+name+'"]').fill(target);
    const save=page.locator('#wpcf7-save, input[name="wpcf7-save"], button[name="wpcf7-save"]').first();
    if (!await save.count()) throw Error('Contact Form 7 save button not found');
    const visibleSave=page.locator('input[name="wpcf7-save"]:visible, button[name="wpcf7-save"]:visible, #wpcf7-save:visible').first();
    if (await visibleSave.count()) await visibleSave.click({timeout:30000});
    else await page.evaluate(()=>{
      const input=document.querySelector('input[name="wpcf7-save"]');
      if (!input?.form) throw Error('Contact Form save submitter has no form');
      input.form.requestSubmit(input);
    });
    await page.waitForTimeout(1800);
  }
  await visit(editPath);
  for (const name of expectedNames) {
    const value=await page.locator('[name="'+name+'"]').inputValue();
    if (value !== target) throw Error('Persisted sender mismatch for '+name);
  }
  const after=await page.locator('input[name="wpcf7-mail[recipient]"]').count()
    ? await page.locator('input[name="wpcf7-mail[recipient]"]').inputValue()
    : await page.locator('textarea[name="wpcf7-mail[recipient]"]').inputValue();
  if (after!==before || !await page.locator('input[name="wpcf7-mail-2[active]"]').isChecked()) throw Error('Unrelated CF7 mail settings changed');
  console.log('PSE_CF7_SENDER_APPLY_PASS form=49442 mail_from=wordpress@pse.vn mail2_from=wordpress@pse.vn recipient_unchanged=true mail2_active=true no_test_mail_sent=true');
} finally {
  await browser.close();
}
