import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const transition = JSON.parse(readFileSync(new URL('../config/pse-domain-transition.json', import.meta.url), 'utf8'));
const oldHost = transition.from;
const newHost = transition.to;
const adminUser = process.env.WP_ADMIN_USERNAME;
const adminPassword = process.env.WP_ADMIN_PASSWORD;
if (!adminUser || !adminPassword) throw new Error('PSE WordPress admin credentials are not configured');
if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(oldHost) ||
    !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(newHost) ||
    oldHost === newHost || oldHost.includes('..') || newHost.includes('..')) {
  throw new Error('Invalid approved SEO migration host pair');
}
const rawEnv = process.env.ENV_FILE || '';
const values = Object.fromEntries(rawEnv.split(/\r?\n/).map(line => {
  const m = line.trim().replace(/^export\s+/, '').match(/^([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/i);
  return m ? [m[1], m[2].trim().replace(/^['"]|['"]$/g, '')] : [null, null];
}).filter(([key]) => key));
const wordpress = new URL(values.WC_URL);
const frontend = new URL(values.WC_URL_CLIENT);
for (const u of [wordpress, frontend]) {
  if (u.protocol !== 'https:' || u.username || u.password || u.port ||
      (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash) {
    throw new Error('Unsafe WordPress/frontend origin in signed release ENV_FILE');
  }
}
if (frontend.hostname !== newHost || wordpress.hostname === newHost) {
  throw new Error('SEO migration target differs from configured frontend site');
}

const oldOrigin = 'https://' + oldHost;
const newOrigin = 'https://' + newHost;
const endpoint = wordpress.origin + '/wp-json/esc-seo-files/v1/public';
async function readConfig() {
  const response = await fetch(endpoint, {
    headers: { 'Accept': 'application/json', 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new Error('SEO REST read failed HTTP ' + response.status);
  const data = await response.json();
  if (data.version !== 1 || data.site !== newOrigin ||
      !['auto','manual'].includes(data?.sitemap?.mode) ||
      !Array.isArray(data?.sitemap?.extra) || !Array.isArray(data?.sitemap?.exclude) ||
      typeof data.robots !== 'string' || typeof data.llms !== 'string') {
    throw new Error('Unexpected WordPress SEO contract or frontend domain');
  }
  return data;
}
function rebaseText(input) {
  if (typeof input !== 'string') throw new Error('Invalid SEO text');
  // Replace only the approved complete HTTPS hostname and leave all paths
  // untouched. Other domains must never be rewritten automatically.
  return input.replaceAll(oldOrigin + '/', newOrigin + '/');
}
function xmlUrls(xml) {
  if (!xml || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsafe manual sitemap XML');
  const values = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(m => m[1].trim());
  if (!values.length || !xml.includes('<urlset') || !xml.includes('</urlset>')) {
    throw new Error('Missing valid-looking sitemap content');
  }
  const set = new Set();
  for (const raw of values) {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || ![oldHost, newHost].includes(u.hostname) ||
        u.username || u.password || u.port || u.search || u.hash) {
      throw new Error('Sitemap includes unapproved URL origin or query');
    }
    if (set.has(raw)) throw new Error('Sitemap has duplicate loc');
    set.add(raw);
  }
  return values;
}

const before = await readConfig();
if (before.sitemap.mode !== 'manual') throw new Error('SEO migration expects existing manual sitemap');
const originalXml = before.sitemap.xml;
const oldUrls = xmlUrls(originalXml);
const newXml = rebaseText(originalXml);
const newUrls = xmlUrls(newXml);
if (oldUrls.length !== newUrls.length ||
    !newUrls.includes(newOrigin + '/') ||
    newUrls.some(s => !s.startsWith(newOrigin + '/'))) {
  throw new Error('Migrated sitemap must keep every URL on the canonical domain with homepage');
}
const oldXmlCount = oldUrls.filter(s => s.startsWith(oldOrigin + '/')).length;
const newRobots = rebaseText(before.robots);
const newLlms = rebaseText(before.llms);
if (!/^User-agent:\s*\S+/mi.test(newRobots) ||
    !newLlms.includes('](' + newOrigin + '/') ||
    newXml.includes(oldOrigin + '/') ||
    newRobots.includes(oldOrigin + '/') ||
    newLlms.includes(oldOrigin + '/')) {
  throw new Error('SEO migration content integrity violation');
}
console.log('PSE_SEO_MIGRATION_PREFLIGHT=PASS manual_urls=' + newUrls.length +
  ' old_host_urls=' + oldXmlCount +
  ' robots_change=' + (newRobots !== before.robots) +
  ' llms_change=' + (newLlms !== before.llms));

if (!oldXmlCount && newRobots === before.robots && newLlms === before.llms) {
  console.log('PSE_SEO_MIGRATION_ALREADY_COMPLETE=PASS; no CMS writes');
  process.exit(0);
}

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
async function goto(url) {
  return page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
}
async function authorize() {
  await goto(wordpress.origin + '/wp-admin/');
  if (await page.locator('#user_login').count()) {
    await page.locator('#user_login').fill(adminUser);
    await page.locator('#user_pass').fill(adminPassword);
    const loginText = await page.locator('#loginform').innerText();
    const match = loginText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (match) {
      const a=+match[1], b=+match[3], op=match[2];
      const answer = op==='+'?a+b:op==='-'?a-b:a*b;
      const input=page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[type="number"]').first();
      if (!await input.count()) throw new Error('Login arithmetic CAPTCHA input missing');
      await input.fill(String(answer));
    }
    await page.locator('#wp-submit').click({timeout:90000});
  }
  if (!await page.locator('#adminmenu').count()) {
    await goto(wordpress.origin + '/wp-admin/options-general.php?page=esc-seo-files&tab=sitemap');
  }
  if (!await page.locator('#adminmenu').count()) {
    throw new Error('Authenticated WordPress admin session unavailable');
  }
}
async function saveTab(tab, name, oldValue, newValue) {
  if (oldValue === newValue) return;
  const fresh = await readConfig();
  const actual = tab==='sitemap' ? fresh.sitemap.xml : fresh[tab];
  if (actual !== oldValue) throw new Error('SEO settings changed during migration: ' + tab);
  await goto(wordpress.origin + '/wp-admin/options-general.php?page=esc-seo-files&tab=' + tab);
  if (!await page.locator('#adminmenu').count() ||
      !await page.locator('.esc-seo-files input[name="action"][value="esc_seo_files_save"]').count()) {
    throw new Error('SEO Files WordPress admin form not available: ' + tab);
  }
  const form=page.locator('.esc-seo-files form:has(input[name="action"][value="esc_seo_files_save"])').first();
  const field=form.locator('textarea[name="' + name + '"]').first();
  if (!await field.count()) throw new Error('Missing SEO field ' + name);
  const current = await field.inputValue();
  if (current.trim() !== oldValue.trim()) throw new Error('SEO editor field mismatch: ' + tab);
  if (tab==='sitemap') {
    const radio=form.locator('input[name="sitemap_mode"][value="manual"]');
    if (!await radio.isChecked()) throw new Error('Manual sitemap mode changed');
  }
  await field.fill(newValue);
  if (tab==='sitemap') {
    const box=form.locator('input[name="confirm_large_drop"]');
    if (await box.count()) await box.check();
  }
  await Promise.all([
    page.waitForNavigation({waitUntil:'domcontentloaded',timeout:60000}),
    form.locator('input[type="submit"], button[type="submit"]').last().click(),
  ]);
  const saved = await readConfig();
  const stored = tab==='sitemap' ? saved.sitemap.xml : saved[tab];
  if (stored.trim() !== newValue.trim()) {
    const pageText = (await page.locator('body').innerText()).slice(0,500);
    console.error('PSE_SEO_MIGRATION_SAVE_FAILED tab='+tab+' body_excerpt='+pageText.replace(/\s+/g,' ').slice(0,250));
    throw new Error('SEO Save/readback mismatch for ' + tab);
  }
  console.log('PSE_SEO_MIGRATION_' + tab.toUpperCase() + '=SAVED_READBACK_PASS');
}
try {
  await authorize();
  // Save sitemap first, since it is the source of the canonical error.
  await saveTab('sitemap','sitemap_manual',originalXml,newXml);
  await saveTab('robots','robots',before.robots,newRobots);
  await saveTab('llms','llms',before.llms,newLlms);
  const result=await readConfig();
  if (result.sitemap.xml !== newXml ||
      result.robots.trim() !== newRobots.trim() ||
      result.llms.trim() !== newLlms.trim()) throw new Error('Final SEO REST readback failed');
  console.log('PSE_SEO_MIGRATION_DONE=PASS scoped_writes=esc_seo_files_v1');
} finally {
  await browser.close();
}
