import { chromium } from "playwright";
import assert from "node:assert/strict";

// Read-only QA for the RAG monitoring screen. Do not submit the rebuild form.
const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const wp = new URL(env.WC_URL || "");
assert.equal(wp.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(wp.hostname));
assert(!wp.username && !wp.password && !wp.search && !wp.hash);
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: "vi-VN", viewport: { width: 1366, height: 900 } });
try {
  let response = await page.goto(wp.origin + "/wp-login.php", {
    waitUntil: "domcontentloaded", timeout: 60000,
  });
  assert(response && response.status() < 400, "WordPress login page unavailable");
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const formText = await page.locator("#loginform").innerText();
    const challenge = formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/) ||
      formText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (challenge) {
      const a = +challenge[1], b = +challenge[3];
      const value = challenge[2] === "+" ? a+b : challenge[2] === "-" ? a-b : a*b;
      const selector = '#loginform input[name*="captcha" i], #loginform input[name*="math" i], #loginform input[name*="arith" i], #loginform input[type="number"]';
      assert(await page.locator(selector).count(), "Unknown WordPress login challenge");
      await page.locator(selector).first().fill(String(value));
    }
    await page.locator("#wp-submit").click({ noWaitAfter: true, timeout: 30000 });
    await page.waitForFunction(() =>
      location.pathname.startsWith("/wp-admin/") && !document.querySelector("#loginform"),
      null, { timeout: 60000 });
  }
  response = await page.goto(wp.origin + "/wp-admin/tools.php?page=pse-rag", {
    waitUntil: "domcontentloaded", timeout: 60000,
  });
  assert.equal(response?.status(), 200, "RAG Admin monitor unavailable");
  assert.equal(new URL(page.url()).origin, wp.origin);
  // The admin toolbar may be disabled for authenticated accounts.
  // The privileged Tools page, exact RAG title, and guarded admin-only form
  // below are the meaningful read-only authorization checks.
  assert.equal(new URL(page.url()).pathname, "/wp-admin/tools.php");
  assert.equal(new URL(page.url()).searchParams.get("page"), "pse-rag");
  assert.equal(await page.locator("#loginform").count(), 0);
  assert((await page.locator(".wrap h1").first().innerText()).includes("PSE RAG"));
  const body = await page.locator(".wrap").innerText();
  // RG2-043: verify the new admin-only, honest incremental source counters.
  // These are last-sync journal observations, not an invented full-rebuild total.
  const journalCounts = body.match(
    /Kiểm kê nguồn theo nhật ký đồng bộ gần nhất:\s*(\d+)\s*bản ghi quan sát;\s*Có nội dung:\s*(\d+)\s*;\s*Trống, loại trừ hợp lệ:\s*(\d+)\s*;\s*Trạng thái khác\/cần xác minh:\s*(\d+)\s*\./u,
  );
  assert(journalCounts, "Production admin is missing the new incremental source counters");
  const [observed, indexed, empty, other] = journalCounts.slice(1).map(Number);
  assert(observed > 0, "Expected real last-sync journal observations on production");
  assert.equal(observed, indexed + empty + other, "Source status counts do not reconcile");
  assert(body.includes("không phải tổng số xuất bản"), "Admin source counts falsely imply a full-rebuild census");
  console.log("RG2_043_ADMIN_SOURCE_COUNTS_LIVE=PASS " +
    JSON.stringify({ observed, indexed, empty, other, read_only: true, fake_rebuild: false }));
  // Safe, label-only diagnostic: no admin text, cookies or credentials in logs.
  const fieldLabels = [
    "Theo dõi đồng bộ tự động", "PDF đang cần OCR:",
    "Phân loại sức khỏe:", "Trạng thái:", "Tác vụ chờ:",
    "Lần xử lý gần nhất:", "Làm mới trạng thái",
  ];
  console.log("RG2_043_ADMIN_MONITOR_FIELD_FLAGS=" + JSON.stringify({
    page_text_length: body.length,
    fields: Object.fromEntries(fieldLabels.map(label => [label, body.includes(label)])),
  }));
  // The existing PHP monitor shows an explicit warning INSTEAD of "Trạng thái"
  // when health requires attention; both are valid and must remain visible.
  assert(body.includes("Trạng thái:") || body.includes("Cần kiểm tra:"),
    "Missing both normal RAG state and actionable health warning");
  for (const phrase of [
    "Theo dõi đồng bộ tự động", "Phân loại sức khỏe:", "Tác vụ chờ:",
    "Lần xử lý gần nhất:", "Làm mới trạng thái",
  ]) assert(body.includes(phrase), "Missing live RAG monitoring field: " + phrase);
  assert.equal(await page.locator('input[name="action"][value="pse_rag_rebuild"]').count(), 1);
  assert.equal(await page.locator('input[type="submit"][value="Xây dựng lại chỉ mục"]').count(), 1,
    "Rebuild button must be present, but must never be clicked by QA");
  assert.equal(await page.locator('a[href*="tools.php?page=pse-rag"]').count() >= 1, true);
  const pending = Number(body.match(/Tác vụ chờ:\s*(\d+)/)?.[1] || 0);
  if (pending > 0) {
    assert(await page.locator(".wrap table.widefat tbody tr").count() > 0,
      "Queued work must appear with post IDs and schedule timestamps");
  }
  assert(!/(?:sk-[a-zA-Z0-9]{18,}|gsk_[a-zA-Z0-9]{18,}|AIza[a-zA-Z0-9_-]{20,})/.test(body),
    "Secret leaked in RAG admin");
  console.log("PSE_RAG_MONITOR_STATE=" + JSON.stringify({
    indexVersion: Number(body.match(/Phiên bản chỉ mục:\\s*(\\d+)/)?.[1] || 0),
    cronDisabled: body.includes("DISABLE_WP_CRON đang bật"),
    overdueTasks: Number(body.match(/(\\d+) tác vụ đã quá hạn trên 5 phút/)?.[1] || 0),
    buildOver15Min: body.includes("Lần xây dựng toàn bộ đã kéo dài trên 15 phút"),
    indexerErrors: body.includes("Có lỗi đồng bộ chưa được xác nhận phục hồi"),
    ocrPending: Number(body.match(/PDF đang cần OCR:\\s*(\\d+)/)?.[1] || 0),
    pending,
  }));
  // Private health log is inspected only through a narrowly redacted admin UI summary.
  const unresolvedLine = body.match(/Lỗi chưa phục hồi:\s*([^\n]+)/u)?.[1] || "";
  const safeOps = ["Đồng bộ bài viết", "Biên dịch chỉ mục", "Xây dựng theo lô",
    "Lên lịch WP-Cron", "Tác vụ RAG"];
  const safeOperation = safeOps.find(op => unresolvedLine.startsWith(op)) || "unknown";
  const safeClass = unresolvedLine.match(/—\s*([A-Za-z_][A-Za-z0-9_\\]*)\s*—/u)?.[1] || "unknown";
  const safeDate = unresolvedLine.match(/\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2}/u)?.[0] || "";
  console.log("PSE_RAG_LAST_UNRESOLVED_SAFE=" + JSON.stringify({
    present: Boolean(unresolvedLine), operation: safeOperation,
    error_class: safeClass, last_at_local: safeDate,
  }));
  console.log("PSE_RAG_MONITOR_ADMIN_QA=PASS " +
    JSON.stringify({ status: 200, pending, warning: body.includes("Cần kiểm tra"),
      authenticated: true, writes: 0, model_calls: 0 }));
} finally {
  await page.close();
  await browser.close();
}
