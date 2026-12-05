import { chromium } from 'playwright';
import { createHmac } from 'node:crypto';

const ADMIN_URL = process.env.WC_URL;
const USERNAME = process.env.WP_ADMIN_USERNAME;
const PASSWORD = process.env.WP_ADMIN_PASSWORD;

if (!ADMIN_URL || !USERNAME || !PASSWORD) {
  throw new Error('Missing WC_URL / WP_ADMIN_USERNAME / WP_ADMIN_PASSWORD secrets.');
}

const origin = new URL(ADMIN_URL).origin;
const BUILD_URL = `${origin}/wp-admin/admin.php?page=vcs-build-trigger`;
const chromeChannel = process.env.PSE_CHROME_CHANNEL || '';
if (chromeChannel && chromeChannel !== 'chrome') throw new Error('Unsupported Playwright browser channel');
const browser = await chromium.launch(chromeChannel === 'chrome'
  ? { headless: true, channel: 'chrome' }
  : { headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();

async function visible(locator) {
  try {
    return await locator.first().isVisible({ timeout: 1000 });
  } catch {
    return false;
  }
}

function solveArithmetic(text) {
  const match = text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)
    || text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[3]);
  switch (match[2]) {
    case '+': return a + b;
    case '-': return a - b;
    case 'x':
    case '×':
    case '*': return a * b;
    default: return null;
  }
}

async function findCaptchaInput() {
  const selectors = [
    'input[name*="captcha" i]',
    'input[id*="captcha" i]',
    'input[name*="math" i]',
    'input[id*="math" i]',
    'input[name*="arith" i]',
    'input[id*="arith" i]',
    'input[type="number"]',
  ];

  for (const selector of selectors) {
    const candidate = page.locator(`#loginform ${selector}`).first();
    if (await visible(candidate)) return candidate;
  }

  const candidates = page.locator('#loginform input:visible:not(#user_login):not(#user_pass):not(#wp-submit):not([type="hidden"]):not([type="checkbox"]):not([type="submit"])');
  const count = await candidates.count();
  if (count === 1) return candidates.first();

  if (count > 1) {
    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      const type = (await candidate.getAttribute('type') || '').toLowerCase();
      const autocomplete = (await candidate.getAttribute('autocomplete') || '').toLowerCase();
      if (type === 'number' || autocomplete === 'off') return candidate;
    }
  }

  return null;
}

async function gotoAdminWithRetry(url, label) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    } catch (error) {
      lastError = error;
      const text = String(error?.message || error);
      const transient = /Timeout|ERR_TIMED_OUT|ECONNRESET|ECONNREFUSED|ENETUNREACH/i.test(text);
      if (!transient || attempt === 3) throw error;
      console.log(`PSE_WP_ADMIN_NAV_RETRY label=${label} attempt=${attempt} reason=transient`);
      await page.waitForTimeout(attempt * 1800);
    }
  }
  throw lastError;
}

async function loginAndOpenBuildPage() {
  const started = Date.now();
  // Retain the proven WordPress dashboard login and arithmetic CAPTCHA flow.
  // After authentication, verify directly on the protected Build Website page;
  // only use the legacy Post admin page if that verification fails.
  await gotoAdminWithRetry(`${origin}/wp-admin/`, 'dashboard');
  const userInput = page.locator('#user_login');
  if (await visible(userInput)) {
    await userInput.fill(USERNAME);
    await page.locator('#user_pass').fill(PASSWORD);
    const answer = solveArithmetic(await page.locator('#loginform').innerText());
    if (answer !== null) {
      const captchaInput = await findCaptchaInput();
      if (!captchaInput) throw new Error('Arithmetic CAPTCHA detected but input was not found.');
      await captchaInput.fill(String(answer));
    }
    // PSE WordPress login response can exceed Playwright's 30s action default.
    // Keep navigation semantics intact, but use the same bounded 90s login limit
    // already proven by the guarded CMS importer and backup workflows.
    await page.locator('#wp-submit').click({ timeout: 90000 });
  }

  // Verify the authenticated admin session first. The plugin localizes
  // vcsBuild on every wp-admin page for edit_pages users via the admin bar, so
  // the heavy Build Website screen is not required to obtain a server nonce.
  if (!(await visible(page.locator('#adminmenu')))) {
    console.log('PSE_WP_AUTH_FALLBACK=PROTECTED_POST_GET');
    await gotoAdminWithRetry(`${origin}/wp-admin/post.php?post=248&action=edit`, 'protected-post');
  }
  if (!(await visible(page.locator('#adminmenu')))) {
    throw new Error('WordPress admin session is not authenticated');
  }

  let nonceReady = false;
  try {
    await page.waitForFunction(() => {
      const cfg = globalThis.vcsBuild;
      if (!cfg?.ajax_url || !cfg?.nonce) return false;
      try {
        return new URL(cfg.ajax_url, location.origin).origin === location.origin;
      } catch {
        return false;
      }
    }, null, { timeout: 30000 });
    nonceReady = true;
    console.log('PSE_WP_BUILD_NONCE_SOURCE=ADMIN_TOOLBAR');
  } catch {
    console.log('PSE_WP_BUILD_NONCE_FALLBACK=BUILD_PAGE');
  }

  // Keep the existing Build Website page only as a compatibility fallback.
  // AJAX still enforces the same server nonce, edit_pages capability and build lock.
  if (!nonceReady) {
    await gotoAdminWithRetry(BUILD_URL, 'build-page-fallback');
    if (!(await visible(page.locator('#adminmenu')))) {
      throw new Error('WordPress Build Website menu/permissions are not available');
    }
    await page.waitForFunction(() => Boolean(globalThis.vcsBuild?.ajax_url && globalThis.vcsBuild?.nonce), null, {
      timeout: 30000,
    });
  }
  console.log('PSE_WP_TRIGGER_TIMING phase=login_admin elapsed_ms=' + (Date.now() - started));
}

try {
  await loginAndOpenBuildPage();
  const statusStarted = Date.now();

  // Reconcile completed GitHub run through WordPress' existing AJAX status API
  // before making a new dispatch; only the server may release its matching lock.
  // The status endpoint is strictly read-only and safe to retry on transient
  // network/5xx/429 errors. Never retry vcs_trigger_build (non-idempotent).
  // Failed status reads must still abort BEFORE dispatch rather than guessing.
  let state;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      state = await page.evaluate(async () => {
        const form = new URLSearchParams({
          action: 'vcs_check_build_status',
          nonce: globalThis.vcsBuild.nonce,
        });
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
          const response = await fetch(globalThis.vcsBuild.ajax_url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: form.toString(),
            signal: controller.signal,
          });
          if (!response.ok) throw new Error('WordPress build status API HTTP ' + response.status);
          const json = await response.json();
          if (json?.success !== true) throw new Error('WordPress build status API refused status check');
          return {
            state: String(json?.data?.status || 'unknown'),
            active: json?.data?.build_active === true,
            pending: Number(json?.data?.pending_count ?? 0),
            requestId: String(json?.data?.request_id || ''),
            lastBuildStatus: String(json?.data?.last_build_status || ''),
            durationSeconds: Number.isFinite(Number(json?.data?.duration_seconds))
              ? Number(json.data.duration_seconds) : null,
          };
        } finally {
          clearTimeout(timeout);
        }
      });
      break;
    } catch (error) {
      const message = String(error?.message || error);
      const transient = /Failed to fetch|NetworkError|AbortError|HTTP (?:429|5\d{2})/i.test(message);
      if (!transient || attempt === 3) throw error;
      console.warn('PSE_WP_STATUS_RETRY attempt=' + attempt + ' reason=transient_read_error');
      await page.waitForTimeout(750 * attempt);
    }
  }
  if (!state) throw new Error('WordPress status read returned no verified result');
  console.log('PSE_WP_TRIGGER_TIMING phase=status_check elapsed_ms=' + (Date.now() - statusStarted));
  console.log('PSE_WP_BUILD_STATUS_CHECK=' + state.state);
  console.log('PSE_WP_BUILD_SHARED_ACTIVE=' + (state.active ? 'true' : 'false'));
  console.log('PSE_WP_BUILD_LAST_REQUEST_ID=' + (state.requestId || 'none'));
  console.log('PSE_WP_BUILD_LAST_RECORDED_STATUS=' + (state.lastBuildStatus || 'none'));
  console.log('PSE_WP_BUILD_DURATION_SECONDS=' + (state.durationSeconds ?? 'none'));
  if (state.active || ['loading', 'queued', 'in_progress'].includes(state.state)) {
    throw new Error('WordPress still reports an active build; do not dispatch another one');
  }
  console.log('PSE_WP_PENDING_CHANGE_COUNT=' + state.pending);
  if (process.env.PSE_WP_STATUS_ONLY === 'true') {
    // Validate the live Build Website UI without dispatching a build.
    // A ready VPS must enable the website control even without GitHub credentials.
    const configured = await page.evaluate(() => {
      const value = globalThis.vcsBuild?.build_configured;
      return value === true || value === '1' || value === 1;
    });
    console.log('PSE_WP_WEBSITE_BUILD_CONFIGURED=' + (configured ? 'true' : 'false'));
    if (!configured) throw new Error('Live WordPress Build Website is not configured for any transport');
    await gotoAdminWithRetry(BUILD_URL, 'build-website-ui-readonly');
    if (!(await visible(page.locator('#vcs-force-build')))) {
      throw new Error('Protected Build Website UI lacks the force-build checkbox');
    }
    const forceCheckbox = page.locator('#vcs-force-build');
    const buildButton = page.locator('#vcs-build-btn-main');
    if (!(await forceCheckbox.isEnabled())) throw new Error('Force-build control is locked without an active build');
    await forceCheckbox.check();
    if (!(await buildButton.isEnabled())) throw new Error('Build button stays locked after selecting force-build');
    await forceCheckbox.uncheck();
    console.log('PSE_WP_BUILD_UI_ENABLEMENT=PASS; read_only=true; no_dispatch=true');
    // Read Site Health's core PHP server clock from an existing authenticated
    // WordPress screen. This performs no state changes, exposes no credentials
    // and avoids deploying a temporary public clock/debug endpoint.
    if (process.env.PSE_WP_CHECK_SERVER_TIME === 'true') {
      await gotoAdminWithRetry(`${origin}/wp-admin/site-health.php?tab=debug`, 'site-health-clock');
      if (!(await visible(page.locator('#adminmenu')))) {
        throw new Error('Protected Site Health clock screen is not authenticated');
      }
      const rows = await page.locator('#health-check-accordion-block-wp-server tr').allTextContents();
      console.log('PSE_WP_SITE_HEALTH_ROWS=' + rows.length
        + ' page_is_site_health=' + String(new URL(page.url()).pathname.endsWith('/wp-admin/site-health.php')));
      // WordPress core stores only the three clock fields at the end of the
      // wp-server table. Never print other Site Health metadata or credentials.
      console.log('PSE_WP_SITE_HEALTH_CLOCK_ROWS=' + rows.slice(-3).map(value =>
        value.replace(/\s+/g, ' ').trim().slice(0, 140)).join(' | '));
      const isoTimes = rows
        .map(row => row.match(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})\b/))
        .filter(Boolean)
        .map(match => Date.parse(match[0]));
      if (isoTimes.length >= 2 && isoTimes.every(Number.isFinite)) {
        const skew = isoTimes.map(stamp => Math.round((stamp - Date.now()) / 1000));
        console.log('PSE_WP_PHP_CURRENT_SKEW_SECONDS=' + skew[0]);
        console.log('PSE_WP_PHP_REQUEST_SKEW_SECONDS=' + skew[skew.length - 1]);
        console.log('PSE_WP_SITE_HEALTH_CLOCK=PASS; read_only=true');
      } else {
        console.log('PSE_WP_SITE_HEALTH_CLOCK=UNAVAILABLE; no public PHP diagnostics added');
      }
    }
    if (process.env.PSE_WP_SIGNED_DIAG === 'true') {
      const token = process.env.SOURCE_REPO_PAT || '';
      if (token.length < 20) throw new Error('Signed check needs existing SOURCE_REPO_PAT');
      const clientLines = (process.env.ENV_FILE || '').split(/\r?\n/)
        .filter(line => line.trim().startsWith('WC_URL_CLIENT='));
      if (clientLines.length !== 1) throw new Error('Expected one frontend origin');
      const frontend = clientLines[0].trim().split('=', 2)[1].trim().replace(/^['"]|['"]$/g, '');
      const frontendUrl = new URL(frontend);
      if (frontendUrl.protocol !== 'https:' || frontendUrl.hostname !== 'pse.vn'
          || !['', '/'].includes(frontendUrl.pathname) || frontendUrl.search) {
        throw new Error('Unexpected PSE frontend in signed probe');
      }
      const payload = JSON.stringify({
        action: 'check', allow_override: false, host: frontendUrl.hostname,
        target: '/domains/' + frontendUrl.hostname + '/public_html/',
      });
      const stamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256', token).update(stamp + '\n' + payload).digest('hex');
      // BrowserContext.request reuses only the already authenticated WP cookies.
      // This is the signed read-only "check" action; never send "unpack".
      const response = await context.request.post(origin + '/pse-unzip.php', {
        data: payload,
        headers: {
          'Content-Type': 'application/json',
          'X-Esc-Deploy-Timestamp': stamp,
          'X-Esc-Deploy-Signature': signature,
        },
        timeout: 30000,
      });
      const h = response.headers();
      console.log('PSE_ADMIN_SIGNED_UNZIP_CHECK_HTTP=' + response.status()
        + ' stage=' + String(h['x-pse-unzip-auth-hint'] || 'unavailable'));
      console.log('PSE_ADMIN_SIGNED_UNZIP_CHECK_READ_ONLY=true; no activation performed');
    }
    console.log('PSE_WP_BUILD_AUTH_READONLY=PASS; no build requested');
  } else {
  // Explicit one-shot owner approval flows only through this WordPress/PHP
  // authenticated endpoint. The plugin still enforces nonce, privilege and lock.
  const approvedException = process.env.PSE_FORCE_BUILD_ONCE === 'true';
  if (!Number.isInteger(state.pending) || (state.pending <= 0 && !approvedException)) {
    console.log('PSE_WP_BUILD=NO_PENDING_CHANGES; no owner-approved exception on this event');
    process.exitCode = 2;
  } else {

  const isExceptional = state.pending <= 0 && approvedException;
  console.log('PSE_WP_BUILD_REQUEST_MODE=' + (isExceptional ? 'owner-approved-exception' : 'normal'));
  const dispatchStarted = Date.now();
  const result = await page.evaluate(async (forceBuild) => {
    const body = new URLSearchParams({
      action: 'vcs_trigger_build',
      nonce: globalThis.vcsBuild.nonce,
      force_build: forceBuild ? '1' : '0',
    });

    const response = await fetch(globalThis.vcsBuild.ajax_url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body.toString(),
    });

    const raw = await response.text();
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = { raw };
    }

    return { status: response.status, payload };
  }, isExceptional);

  if (result.status !== 200 || result.payload?.success !== true) {
    const message = result.payload?.data?.message || result.payload?.raw || JSON.stringify(result.payload);
    throw new Error(`Build Website trigger failed (HTTP ${result.status}): ${message}`);
  }

  console.log('PSE_WP_TRIGGER_TIMING phase=dispatch elapsed_ms=' + (Date.now() - dispatchStarted));
  console.log(`WordPress Build Website accepted the GitHub dispatch: ${result.payload?.data?.message || 'success'}`);
  }
  }
} finally {
  await browser.close();
}
