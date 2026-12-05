import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const LEGACY_HOST = 'pse.webnvn.com';
const envText = String(process.env.ENV_FILE || '');
const adminUser = String(process.env.WP_ADMIN_USERNAME || '');
const adminPassword = String(process.env.WP_ADMIN_PASSWORD || '');

function envOrigin(key) {
  const lines = envText.split(/\r?\n/).map(v => v.trim().replace(/^export\s+/, ''))
    .filter(v => v.startsWith(key + '='));
  if (lines.length !== 1) throw new Error('Expected exactly one ' + key);
  const raw = lines[0].slice(key.length + 1).trim().replace(/^['"]|['"]$/g, '');
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash ||
      !['', '/'].includes(u.pathname)) {
    throw new Error('Unsafe origin in ' + key);
  }
  return u.origin;
}

const wp = envOrigin('WC_URL');
const frontend = envOrigin('WC_URL_CLIENT');
if (!adminUser || !adminPassword) throw new Error('WordPress admin credentials unavailable');
if (new URL(frontend).hostname === LEGACY_HOST) {
  throw new Error('Configured frontend still points at legacy host');
}

const needle = LEGACY_HOST.toLowerCase();
const warnings = [];
const report = {
  generated_at: new Date().toISOString(),
  legacy_host: LEGACY_HOST,
  wordpress_origin: new URL(wp).hostname,
  frontend_origin: new URL(frontend).hostname,
  summary: {
    pages_scanned: 0,
    pages_matched: 0,
    products_scanned: 0,
    products_matched: 0,
    tablepress_scanned: 0,
    tablepress_matched: 0,
    editor_only_matches: 0,
  },
  matches: { pages: [], products: [], tablepress: [] },
  warnings,
};

function countNeedle(value) {
  const hay = String(value || '').toLowerCase();
  let n = 0;
  let from = 0;
  while (true) {
    const at = hay.indexOf(needle, from);
    if (at < 0) return n;
    n++;
    from = at + needle.length;
  }
}

function findPaths(value, path = '$', out = []) {
  if (typeof value === 'string') {
    const occurrences = countNeedle(value);
    if (occurrences) out.push({ path, occurrences });
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => findPaths(item, path + '[' + i + ']', out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      findPaths(item, path + '.' + key.replace(/[^a-zA-Z0-9_-]/g, '_'), out);
    }
  }
  return out;
}

function plainTitle(record) {
  const raw = record?.title?.raw ?? record?.title?.rendered ?? '';
  return String(raw).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

function uniqueRecords(records) {
  const map = new Map();
  for (const record of records) {
    if (record && record.id != null) map.set(String(record.id), record);
  }
  return [...map.values()];
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(30000);

async function login() {
  await page.goto(wp + '/wp-login.php', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('#user_login').fill(adminUser);
  await page.locator('#user_pass').fill(adminPassword);
  const formText = await page.locator('#loginform').innerText();
  const math = formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
    formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if (math) {
    const a = Number(math[1]);
    const b = Number(math[3]);
    const answer = math[2] === '+' ? a + b : math[2] === '-' ? a - b : a * b;
    const input = page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]').first();
    if (!(await input.count())) throw new Error('Arithmetic CAPTCHA input missing');
    await input.fill(String(answer));
  }
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.locator('#wp-submit').click(),
  ]);
  await page.goto(wp + '/wp-admin/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (!(await page.locator('#adminmenu').count())) throw new Error('WordPress admin authentication failed');
}

async function nonce() {
  return page.evaluate(async () => {
    if (window.wpApiSettings?.nonce) return window.wpApiSettings.nonce;
    const r = await fetch('/wp-admin/admin-ajax.php?action=rest-nonce', { credentials: 'same-origin' });
    if (!r.ok) throw new Error('REST nonce request failed HTTP ' + r.status);
    return (await r.text()).trim();
  });
}

async function getJson(path, restNonce) {
  const response = await context.request.get(wp + path, {
    headers: restNonce ? { 'X-WP-Nonce': restNonce, 'Cache-Control': 'no-cache' } : { 'Cache-Control': 'no-cache' },
    timeout: 60000,
  });
  const text = await response.text();
  if (!response.ok()) throw new Error(path + ' HTTP ' + response.status() + ' body=' + text.slice(0, 180));
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(path + ' returned invalid JSON'); }
  return { data, headers: response.headers() };
}

async function collectWpRecords(route, restNonce) {
  const all = [];
  for (const status of ['any', 'trash']) {
    let current = 1;
    try {
      while (true) {
        const fields = 'id,slug,status,title,content,excerpt,acf,meta,yoast_head,yoast_head_json,featured_media_url,gallery_images,link';
        const path = route + '?context=edit&status=' + status + '&per_page=100&page=' + current + '&_fields=' + encodeURIComponent(fields);
        const { data, headers } = await getJson(path, restNonce);
        if (!Array.isArray(data)) throw new Error(route + ' did not return an array');
        all.push(...data);
        const totalPages = Math.max(1, Number(headers['x-wp-totalpages'] || 1));
        if (current >= totalPages) break;
        current++;
      }
    } catch (error) {
      if (status === 'trash') {
        warnings.push(route + ' trash scan unavailable: ' + String(error?.message || error).slice(0, 180));
      } else {
        throw error;
      }
    }
  }
  return uniqueRecords(all);
}

async function editorBaseline(postType) {
  const r = await context.request.get(wp + '/wp-admin/post-new.php?post_type=' + encodeURIComponent(postType), { timeout: 60000 });
  if (!r.ok()) return 0;
  return countNeedle(await r.text());
}

async function editorHtmlOccurrences(id) {
  const r = await context.request.get(wp + '/wp-admin/post.php?post=' + encodeURIComponent(id) + '&action=edit', { timeout: 60000 });
  if (!r.ok()) return { http: r.status(), count: 0 };
  return { http: r.status(), count: countNeedle(await r.text()) };
}

async function auditRecords(kind, route, postType, restNonce) {
  const records = await collectWpRecords(route, restNonce);
  const baseline = await editorBaseline(postType);
  const matches = [];
  let editorOnly = 0;

  for (const record of records) {
    const restPaths = findPaths(record);
    const editor = await editorHtmlOccurrences(record.id);
    const extraEditorOccurrences = Math.max(0, editor.count - baseline);
    if (restPaths.length || extraEditorOccurrences > 0) {
      if (!restPaths.length && extraEditorOccurrences > 0) editorOnly++;
      matches.push({
        id: record.id,
        slug: String(record.slug || ''),
        status: String(record.status || ''),
        title: plainTitle(record),
        rest_paths: restPaths,
        editor_html_extra_occurrences: extraEditorOccurrences,
        editor_http: editor.http,
      });
    }
  }

  report.summary[kind + '_scanned'] = records.length;
  report.summary[kind + '_matched'] = matches.length;
  report.summary.editor_only_matches += editorOnly;
  report.matches[kind] = matches;
  return { records, baseline };
}

async function auditTablePress(restNonce) {
  const tables = [];
  let current = 1;
  while (true) {
    const path = '/wp-json/tablepress/v1/tables/prefix/all?per_page=50&page=' + current;
    const { data, headers } = await getJson(path, restNonce);
    if (!Array.isArray(data)) throw new Error('TablePress endpoint did not return an array');
    tables.push(...data);
    const totalPages = Math.max(1, Number(headers['x-wp-totalpages'] || 1));
    if (current >= totalPages) break;
    current++;
  }

  const matches = [];
  for (const table of tables) {
    const paths = findPaths(table);
    if (!paths.length) continue;
    matches.push({
      id: String(table?.id ?? ''),
      name: String(table?.name ?? table?.title ?? '').slice(0, 160),
      paths,
    });
  }
  report.summary.tablepress_scanned = tables.length;
  report.summary.tablepress_matched = matches.length;
  report.matches.tablepress = matches;
}

try {
  await login();
  const restNonce = await nonce();

  const pageResult = await auditRecords('pages', '/wp-json/wp/v2/pages', 'page', restNonce);
  const productResult = await auditRecords('products', '/wp-json/wp/v2/product', 'product', restNonce);
  await auditTablePress(restNonce);

  report.editor_baseline_legacy_occurrences = {
    page: pageResult.baseline,
    product: productResult.baseline,
  };

  mkdirSync('artifacts/pse-old-domain-content-audit', { recursive: true });
  writeFileSync(
    'artifacts/pse-old-domain-content-audit/report.json',
    JSON.stringify(report, null, 2),
    'utf8'
  );

  console.log('PSE_OLD_DOMAIN_AUDIT_SUMMARY=' + JSON.stringify(report.summary));
  for (const [kind, entries] of Object.entries(report.matches)) {
    for (const entry of entries) {
      console.log('PSE_OLD_DOMAIN_MATCH=' + JSON.stringify({
        kind,
        id: entry.id,
        slug: entry.slug,
        status: entry.status,
        title: entry.title,
        name: entry.name,
        paths: entry.rest_paths || entry.paths || [],
        editor_html_extra_occurrences: entry.editor_html_extra_occurrences || 0,
      }));
    }
  }

  const totalMatches = report.summary.pages_matched + report.summary.products_matched + report.summary.tablepress_matched;
  console.log('PSE_OLD_DOMAIN_AUDIT_TOTAL_MATCHED_RECORDS=' + totalMatches);
  console.log('PSE_OLD_DOMAIN_AUDIT_READ_ONLY=PASS');
} finally {
  await browser.close();
}
