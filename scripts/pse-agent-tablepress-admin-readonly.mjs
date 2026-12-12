/**
 * PSE TablePress source provenance audit through existing WP Admin access.
 * GET-only: no form submission, REST mutation, content edits, or screenshots.
 * Output: public Page IDs/slugs and TablePress identifiers, never raw CMS content.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";

const envLines = String(process.env.ENV_FILE || "").split(/\r?\n/)
  .map(line => line.trim().replace(/^export\s+/, ""));
function readEnv(name) {
  const hits = envLines.filter(line => line.startsWith(name + "="));
  assert.equal(hits.length, 1, "Missing or duplicate origin " + name);
  return hits[0].slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
}
function origin(name, allowed) {
  const url = new URL(readEnv(name));
  assert(url.protocol === "https:" && allowed.includes(url.hostname) && !url.username &&
    !url.password && !url.search && !url.hash && (!url.port || url.port === "443") &&
    ["", "/"].includes(url.pathname), "Unexpected PSE origin for " + name);
  return url.origin;
}
const wp = origin("WC_URL", ["admin.pse.vn", "admin-pse.webnvn.com"]);
const publicSite = origin("WC_URL_CLIENT", ["pse.vn", "www.pse.vn"]);
assert.notEqual(wp, publicSite);
const username = process.env.WP_ADMIN_USERNAME;
const password = process.env.WP_ADMIN_PASSWORD;
assert(username && password, "Missing WordPress Admin credentials");

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "vi-VN" });
try {
  await page.goto(wp + "/wp-admin/", { waitUntil: "domcontentloaded", timeout: 65000 });
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(username);
    await page.locator("#user_pass").fill(password);
    const text = await page.locator("#loginform").innerText();
    const match = text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)
      || text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if (match) {
      const a = +match[1], b = +match[3];
      const answer = ({ "+": a + b, "-": a - b, "x": a * b, "×": a * b, "*": a * b })[match[2]];
      const captcha = page.locator('#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]').first();
      assert(await captcha.count(), "Captcha input missing");
      await captcha.fill(String(answer));
    }
    await page.locator("#wp-submit").click({ noWaitAfter: true, timeout: 25000 });
    await page.waitForFunction(
      () => location.pathname.startsWith("/wp-admin") && !document.querySelector("#loginform"),
      null, { timeout: 45000 },
    );
  }
  const admin = await page.goto(wp + "/wp-admin/admin.php?page=tablepress",
    { waitUntil: "domcontentloaded", timeout: 65000 });
  assert.equal(admin?.status(), 200, "TablePress admin screen not HTTP 200");
  assert(!page.url().includes("wp-login.php"), "WordPress session expired");
  const adminTables = await page.evaluate(() => {
    const root = document.querySelector("#wpbody-content") || document.body;
    const rows = [...root.querySelectorAll("table tbody tr")];
    const linkPaths = [...root.querySelectorAll('a[href*="tablepress"]')].map(a => {
      const url = new URL(a.href);
      if (url.origin !== location.origin) return null;
      return {
        table_id: url.searchParams.get("table_id") || url.searchParams.get("table"),
        action: url.searchParams.get("action"),
      };
    }).filter(Boolean).slice(0, 250);
    const ids = [...new Set([
      ...rows.flatMap(row => {
        const attr = row.getAttribute("data-table-id") || "";
        const id = row.getAttribute("id") || "";
        const entry = id.match(/(?:tablepress|table)-row-([a-zA-Z0-9_-]+)/);
        const code = (row.innerText || "").match(/\[table\s+id=["']?([a-zA-Z0-9_-]+)/i);
        return [attr, entry?.[1], code?.[1]];
      }),
      ...linkPaths.map(link => link.table_id),
    ].filter(id => /^[a-zA-Z0-9_-]{1,90}$/.test(id || "")))].sort();
    return {
      title: (root.querySelector("h1")?.textContent || "").trim().slice(0, 65),
      row_count: rows.length,
      ids,
      editor: Boolean(root.querySelector("#tablepress-page, #tablepress, [id*=tablepress]")),
      denied: Boolean(document.querySelector(".wp-die-message, #error-page")),
    };
  });
  console.log("PSE_TABLEPRESS_ADMIN_AUTH=PASS");
  console.log("PSE_TABLEPRESS_ADMIN_LIST=" + JSON.stringify(adminTables));

  // REST cookie authentication requires a valid WordPress nonce; never print it.
  const result = await page.evaluate(async ({ publicSite }) => {
    const nonceResp = await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",
      { credentials: "same-origin", cache: "no-store" });
    const nonce = (await nonceResp.text()).trim();
    if (!nonceResp.ok || !/^[a-zA-Z0-9]{6,20}$/.test(nonce)) {
      return { error: "REST_NONCE_UNAVAILABLE" };
    }
    const GET = async path => {
      const response = await fetch(path, {
        credentials: "same-origin", cache: "no-store",
        headers: { "Accept": "application/json", "X-WP-Nonce": nonce },
      });
      if (!response.ok) return { http: response.status };
      return { http: 200, total: Number(response.headers.get("X-WP-Total") || "0"), body: await response.json() };
    };
    const sourceTypes = {};
    const posts = [];
    for (const type of ["pages", "posts", "tablepress_table"]) {
      let result = { http: 0, total: 0 };
      for (let pageNo = 1; pageNo <= (type === "posts" ? 8 : 4); pageNo++) {
        const path = "/wp-json/wp/v2/" + type +
          "?context=edit&status=publish&per_page=100&page=" + pageNo +
          "&_fields=id,slug,link,status,content,acf";
        result = await GET(path);
        if (pageNo === 1) sourceTypes[type] = { http: result.http, total: result.total || 0 };
        if (result.http !== 200 || !Array.isArray(result.body)) break;
        for (const post of result.body) posts.push({
          type, id: post.id, slug: post.slug, content: post.content, acf: post.acf,
        });
        if (result.body.length < 100) break;
      }
    }

    function collect(value, output, depth = 0) {
      if (depth > 8 || output.length > 2000 || value === null || value === undefined) return;
      if (typeof value === "string") { if (value.includes("[table") || value.includes("tablepress")) output.push(value.slice(0, 180000)); return; }
      if (Array.isArray(value)) { for (const entry of value.slice(0, 150)) collect(entry, output, depth + 1); return; }
      if (typeof value === "object") {
        for (const [key, entry] of Object.entries(value).slice(0, 150)) {
          if (/^raw$|^content$|^rendered$|^value$|^html$|^text$|^content_\w+$/.test(key) ||
              depth <= 3) collect(entry, output, depth + 1);
        }
      }
    }
    const placements = [];
    for (const post of posts) {
      if (post.type === "tablepress_table") continue;
      const chunks = [];
      collect(post.content, chunks);
      collect(post.acf, chunks);
      const ids = [...new Set(chunks.flatMap(raw => {
        const matches = [...raw.matchAll(/\[\s*table\s+[^\]]{0,250}?\bid\s*=\s*["']?([a-zA-Z0-9_-]+)/ig)];
        return matches.map(x => x[1]);
      }))].sort();
      if (!ids.length) continue;
      const slug = typeof post.slug === "string" ? post.slug : "";
      placements.push({ type: post.type, id: post.id, slug, table_ids: ids,
        // Candidate route only; do NOT claim verified until independently fetched.
        candidate_public_path: post.type === "pages" && slug === "trang-chu" ? "/" : "/" + slug + "/" });
    }
    const cptEntries = posts.filter(post => post.type === "tablepress_table").map(post => ({
      id: post.id, slug: post.slug,
    }));
    return { source_types: sourceTypes, source_count: posts.length,
      shortcode_placements: placements, cpt_entries: cptEntries, site: new URL(publicSite).hostname };
  }, { publicSite });
  if (result.error) throw new Error(result.error);
  console.log("PSE_TABLEPRESS_ADMIN_CPT_PROBE=" + JSON.stringify(result.source_types));
  console.log("PSE_TABLEPRESS_ADMIN_SOURCE_SCANNED=" + result.source_count);
  console.log("PSE_TABLEPRESS_ADMIN_SHORTCODE_PLACEMENTS=" +
    JSON.stringify(result.shortcode_placements.slice(0, 70)));
  console.log("PSE_TABLEPRESS_ADMIN_CPT_ENTRIES=" + JSON.stringify(result.cpt_entries.slice(0, 70)));
  // WordPress-only hidden Tools diagnostic: it must never be exposed by a
  // public REST endpoint and must never modify the index as a side effect.
  const auditPage = await page.goto(wp + "/wp-admin/admin.php?page=pse-agent-knowledge-audit",
    {waitUntil:"domcontentloaded", timeout:65000});
  assert.equal(auditPage?.status(), 200, "Authenticated knowledge audit must load");
  assert(!page.url().includes("wp-login.php"), "Knowledge audit requires valid administrator session");
  const indexAudit = await page.evaluate(() => {
    const root = document.querySelector("#wpbody-content") || document.body;
    const heading = root.querySelector("h1")?.textContent?.trim() || "";
    const summary = [...root.querySelectorAll("p")].map(p => p.textContent?.trim() || "")
      .filter(x => x.includes("Bảng đã xuất bản:"))[0] || "";
    const rows = [...root.querySelectorAll("table.widefat tbody tr")].map(tr => {
      const c = [...tr.querySelectorAll("td")].map(td => td.textContent?.trim() || "");
      return {post_id:c[0],table_id:c[1],post_slug:c[2],json_rows:Number(c[3]),
        potential_chunks:Number(c[4]),content_bytes:Number(c[5]),chunks:Number(c[6]),
        stale_empty:Number(c[7]),indexed_urls:Number(c[8]),page_path:c[9]};
    });
    return {heading,summary,rows};
  });
  assert(indexAudit.heading.includes("Kiểm toán nguồn RAG PSE"), "Missing read-only WP audit title");
  assert(indexAudit.rows.length > 0 && indexAudit.rows.length <= 500, "No published TablePress CPT provenance");
  console.log("PSE_TABLEPRESS_INDEX_READONLY_SUMMARY="+JSON.stringify(indexAudit.summary));
  console.log("PSE_TABLEPRESS_INDEX_READONLY_ROWS="+JSON.stringify(indexAudit.rows));
  console.log("PSE_TABLEPRESS_INDEX_READONLY=PASS ADMIN_ONLY=true CMS_WRITES=0");
  // Read the protected one-time repair preflight. No POST here, ever.
  const recovery = await page.goto(wp + "/wp-admin/admin.php?page=pse-agent-tablepress-repair-once",
    { waitUntil: "domcontentloaded", timeout: 65000 });
  const recoveryInfo = await page.evaluate(() => {
    const root = document.querySelector("#wpbody-content") || document.body;
    const text = root.textContent || "";
    const match = text.match(/Chặn thao tác:\s*([^.(]{1,100})(?:\s*\(ID\s*(\d+)\))?/);
    const count = text.match(/Đang thiếu\s*(\d+)\s*nguồn\s*\/\s*(\d+)\s*chunk/);
    return { title: root.querySelector("h1")?.textContent?.trim() || "",
      denied_reason: match?.[1]?.trim() || "",
      source_id: match?.[2] || "",
      missing_sources: count ? Number(count[1]) : null,
      missing_chunks: count ? Number(count[2]) : null,
      form_count: root.querySelectorAll('form[action*="admin-post.php"] input[name="confirm_scope"]').length,
      has_nonce: !!root.querySelector('input[name="_wpnonce"]'),
      php_error: !!document.querySelector("#error-page,.wp-die-message"),
    };
  });
  console.log("PSE_TABLEPRESS_REPAIR_PREFLIGHT_HTTP="+(recovery?.status()||0));
  console.log("PSE_TABLEPRESS_REPAIR_PREFLIGHT_READONLY="+JSON.stringify(recoveryInfo));
  console.log("PSE_TABLEPRESS_REPAIR_PREFLIGHT_CMS_WRITES=0");
  console.log("PSE_TABLEPRESS_ADMIN_AUDIT=PASS REST_GET_ONLY=true CMS_WRITES=0 NO_DEPLOY=true");
} finally {
  await browser.close();
}
