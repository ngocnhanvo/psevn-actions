import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const LEGACY_HOST = 'pse.webnvn.com';
const LEGACY_ADMIN_HOST = 'admin-pse.webnvn.com';
const TARGETS = [
  { id: 83674, slug: 'kali-phu-my-bot-mop-mo-ta-va-hdsd', status: 'publish', expected: 6 },
  { id: 83572, slug: 'kali-phu-my-mo-ta-cac-bien-the', status: 'publish', expected: 8 },
  { id: 83528, slug: 'kali-phu-my-bot-canada-mo-ta-va-hdsd', status: 'publish', expected: 6 },
  { id: 81050, slug: 'thong-tin-tai-chinh', status: 'publish', expected: 3 },
  { id: 81045, slug: 'kenh-phan-phoi', status: 'publish', expected: 3 },
  { id: 81043, slug: 'he-thong-phan-phoi-san-pham-tai-cac-tinh-mien-dong-nam-bo', status: 'publish', expected: 1 },
  { id: 81039, slug: 'quy-che-nha-phan-phoi', status: 'publish', expected: 2 },
  { id: 81029, slug: 'tai-lieu-huong-dan-su-dung-phan-bon', status: 'publish', expected: 7 },
  { id: 83593, slug: 'npk-phu-my', status: 'publish', expected: 22 },
  { id: 83524, slug: 'kali-phu-my-mo-ta-va-hdsd__trashed', status: 'trash', expected: 6 },
];

const envText = String(process.env.ENV_FILE || '');
const adminUser = String(process.env.WP_ADMIN_USERNAME || '');
const adminPassword = String(process.env.WP_ADMIN_PASSWORD || '');
const outDir = 'artifacts/pse-old-domain-relative-apply';
const sha256 = value => createHash('sha256').update(String(value || '')).digest('hex');

function envOrigin(key) {
  const lines = envText.split(/\r?\n/).map(v => v.trim().replace(/^export\s+/, ''))
    .filter(v => v.startsWith(key + '='));
  if (lines.length !== 1) throw new Error('Expected exactly one ' + key);
  const raw = lines[0].slice(key.length + 1).trim().replace(/^['"]|['"]$/g, '');
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash ||
      !['', '/'].includes(u.pathname)) throw new Error('Unsafe origin in ' + key);
  return u.origin;
}

const wp = envOrigin('WC_URL');
const frontend = envOrigin('WC_URL_CLIENT');
if (!adminUser || !adminPassword) throw new Error('WordPress admin credentials unavailable');
if (new URL(frontend).hostname === LEGACY_HOST) throw new Error('Frontend is still configured to legacy host');

const legacyUrlPattern = /(?:https?:)?\/\/(?:admin-pse\.webnvn\.com|pse\.webnvn\.com)(?=\/|["'?#\s<]|$)/gi;

function countHost(value) {
  return (String(value || '').match(legacyUrlPattern) || []).length;
}

function toRelative(value) {
  const source = String(value || '');
  let replacements = 0;
  legacyUrlPattern.lastIndex = 0;
  const output = source.replace(legacyUrlPattern, () => {
    replacements++;
    return '';
  });
  return { output, replacements };
}

function safeRecord(record) {
  return {
    id: Number(record?.id),
    slug: String(record?.slug || ''),
    status: String(record?.status || ''),
    content: String(record?.content?.raw || ''),
  };
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(30000);

async function login() {
  await page.goto(wp + '/wp-admin/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (await page.locator('#user_login').count()) {
    await page.locator('#user_login').fill(adminUser);
    await page.locator('#user_pass').fill(adminPassword);
    const formText = await page.locator('#loginform').innerText();
    const math = formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
      formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (math) {
      const a = Number(math[1]), b = Number(math[3]);
      const answer = math[2] === '+' ? a + b : math[2] === '-' ? a - b : a * b;
      const input = page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]').first();
      if (!(await input.count())) throw new Error('Arithmetic CAPTCHA input missing');
      await input.fill(String(answer));
    }
    await Promise.all([
      page.waitForLoadState('domcontentloaded'),
      page.locator('#wp-submit').click({ timeout: 90000 }),
    ]);
  }
  await page.goto(wp + '/wp-admin/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (!(await page.locator('#adminmenu').count())) throw new Error('WordPress admin authentication failed');
}

async function nonce() {
  return page.evaluate(async () => {
    if (globalThis.wpApiSettings?.nonce) return globalThis.wpApiSettings.nonce;
    const r = await fetch('/wp-admin/admin-ajax.php?action=rest-nonce', { credentials: 'same-origin' });
    if (!r.ok) throw new Error('REST nonce request failed HTTP ' + r.status);
    return (await r.text()).trim();
  });
}

async function getPage(id, restNonce) {
  const result = await page.evaluate(async ({ id, restNonce }) => {
    const r = await fetch('/wp-json/wp/v2/pages/' + id + '?context=edit&_fields=id,slug,status,content', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-WP-Nonce': restNonce, 'Cache-Control': 'no-cache', 'Accept': 'application/json' },
    });
    const text = await r.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch {}
    return { http: r.status, payload, excerpt: text.slice(0, 180) };
  }, { id, restNonce });
  if (result.http !== 200 || Number(result.payload?.id) !== Number(id)) {
    throw new Error('Page ' + id + ' read failed HTTP ' + result.http + ' body=' + result.excerpt);
  }
  return safeRecord(result.payload);
}

async function updatePage(id, content, restNonce) {
  const result = await page.evaluate(async ({ id, content, restNonce }) => {
    const r = await fetch('/wp-json/wp/v2/pages/' + id + '?context=edit&_fields=id,slug,status,content', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-WP-Nonce': restNonce, 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ content }),
    });
    const text = await r.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch {}
    return { http: r.status, payload, excerpt: text.slice(0, 180) };
  }, { id, content, restNonce });
  if (result.http !== 200 || Number(result.payload?.id) !== Number(id)) {
    throw new Error('Page ' + id + ' update failed HTTP ' + result.http + ' body=' + result.excerpt);
  }
  return safeRecord(result.payload);
}

const report = {
  generated_at: new Date().toISOString(),
  legacy_hosts: [LEGACY_HOST, LEGACY_ADMIN_HOST],
  frontend_host: new URL(frontend).hostname,
  scope_ids: TARGETS.map(v => v.id),
  expected_total_occurrences: TARGETS.reduce((n, v) => n + v.expected, 0),
  changed: [],
  skipped_unchanged: [],
  rollback: [],
};

let restNonce = '';
const plans = [];
const written = [];

try {
  await login();
  restNonce = await nonce();

  // Full read-before-write preflight. No mutation happens until every target matches
  // the just-completed audit identity/status/occurrence contract.
  for (const target of TARGETS) {
    const before = await getPage(target.id, restNonce);
    if (before.slug !== target.slug || before.status !== target.status) {
      throw new Error('Page identity drift id=' + target.id + ' slug=' + before.slug + ' status=' + before.status);
    }
    const oldCount = countHost(before.content);
    if (oldCount === 0) {
      plans.push({ target, before, after: before.content, replacements: 0, alreadyClean: true });
      continue;
    }
    if (oldCount !== target.expected) {
      throw new Error('Page occurrence drift id=' + target.id + ' expected=' + target.expected + ' actual=' + oldCount);
    }
    const converted = toRelative(before.content);
    if (converted.replacements !== oldCount || countHost(converted.output) !== 0) {
      const lower = before.content.toLowerCase();
      const contexts = [];
      let from = 0;
      while (true) {
        const at = lower.indexOf(LEGACY_HOST, from);
        if (at < 0) break;
        contexts.push(before.content.slice(Math.max(0, at - 48), Math.min(before.content.length, at + LEGACY_HOST.length + 96))
          .replace(/\s+/g, ' '));
        from = at + LEGACY_HOST.length;
      }
      console.log('PSE_RELATIVE_UNCONVERTIBLE=' + JSON.stringify({ id: target.id, contexts }));
      throw new Error('Page has non-convertible legacy hostname form id=' + target.id +
        ' occurrences=' + oldCount + ' convertible=' + converted.replacements);
    }
    plans.push({ target, before, after: converted.output, replacements: converted.replacements, alreadyClean: false });
  }

  const preflightTotal = plans.reduce((n, p) => n + p.replacements, 0);
  const dirty = plans.filter(p => !p.alreadyClean);
  if (dirty.length && preflightTotal !== report.expected_total_occurrences) {
    throw new Error('Expected exactly ' + report.expected_total_occurrences +
      ' convertible occurrences before first write, found ' + preflightTotal);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(outDir + '/backup.json', JSON.stringify({
    generated_at: report.generated_at,
    records: plans.filter(p => !p.alreadyClean).map(p => ({
      id: p.target.id,
      slug: p.before.slug,
      status: p.before.status,
      content_sha256: sha256(p.before.content),
      content: p.before.content,
    })),
  }, null, 2), 'utf8');

  for (const plan of plans) {
    if (plan.alreadyClean) {
      report.skipped_unchanged.push({ id: plan.target.id, slug: plan.target.slug });
      continue;
    }
    const saved = await updatePage(plan.target.id, plan.after, restNonce);
    if (saved.slug !== plan.before.slug || saved.status !== plan.before.status ||
        countHost(saved.content) !== 0 || saved.content !== plan.after) {
      throw new Error('Immediate readback mismatch id=' + plan.target.id);
    }
    written.push(plan);
    report.changed.push({
      id: plan.target.id,
      slug: plan.target.slug,
      status: saved.status,
      replacements: plan.replacements,
      before_sha256: sha256(plan.before.content),
      after_sha256: sha256(saved.content),
    });
    console.log('PSE_RELATIVE_PAGE_CHANGED=' + JSON.stringify({
      id: plan.target.id, slug: plan.target.slug, status: saved.status, replacements: plan.replacements,
    }));
  }

  // Independent final readback from WordPress, not the POST response.
  for (const target of TARGETS) {
    const finalRecord = await getPage(target.id, restNonce);
    if (finalRecord.slug !== target.slug || finalRecord.status !== target.status ||
        countHost(finalRecord.content) !== 0) {
      throw new Error('Final readback failed id=' + target.id);
    }
  }

  writeFileSync(outDir + '/report.json', JSON.stringify(report, null, 2), 'utf8');
  console.log('PSE_RELATIVE_PAGE_SUMMARY=' + JSON.stringify({
    changed: report.changed.length,
    skipped_unchanged: report.skipped_unchanged.length,
    replacements: report.changed.reduce((n, v) => n + v.replacements, 0),
    residual: 0,
  }));
  console.log('PSE_RELATIVE_PAGE_APPLY=PASS');
} catch (error) {
  let rollbackFailure = null;
  if (restNonce && written.length) {
    for (const plan of [...written].reverse()) {
      try {
        const restored = await updatePage(plan.target.id, plan.before.content, restNonce);
        const ok = restored.slug === plan.before.slug &&
          restored.status === plan.before.status &&
          sha256(restored.content) === sha256(plan.before.content);
        report.rollback.push({ id: plan.target.id, restored: ok });
        if (!ok) throw new Error('rollback readback mismatch id=' + plan.target.id);
      } catch (rollbackError) {
        rollbackFailure = rollbackFailure || rollbackError;
        report.rollback.push({ id: plan.target.id, restored: false });
      }
    }
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outDir + '/report.json', JSON.stringify({
    ...report,
    error: String(error?.message || error),
    rollback_error: rollbackFailure ? String(rollbackFailure?.message || rollbackFailure) : null,
  }, null, 2), 'utf8');
  if (rollbackFailure) throw new Error('Apply failed and rollback was incomplete: ' + String(error?.message || error));
  if (written.length) console.log('PSE_RELATIVE_PAGE_ROLLBACK=PASS restored=' + written.length);
  throw error;
} finally {
  await browser.close();
}
