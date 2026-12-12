import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const origin = new URL(env.WC_URL_CLIENT || "");
assert.equal(origin.protocol, "https:");
assert.equal(origin.hostname, "pse.vn");
assert(!origin.username && !origin.password && !origin.search && !origin.hash);
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "vi-VN" });
  try {
    const page = await context.newPage();
    const response = await page.goto(origin.origin + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
    assert.equal(response?.status(), 200, "PSE homepage accessible");
    await page.locator("#pse-agent-open").click();
    const dialog = page.locator("#pse-agent-dialog");
    const input = dialog.locator("[data-pse-agent-input]");
    await input.waitFor({ state: "visible", timeout: 15000 });
    await dialog.locator(".pse-agent-history-skeleton").waitFor({ state: "detached", timeout: 20000 });
    const beforeFinal = await dialog.locator(".pse-agent-message-copy").count();

    // Observe browser-visible progressive text and transport frames independently.
    // The instrumentation only clones the public same-origin response and never
    // issues a second chat request or accesses the WordPress Bearer credential.
    await page.evaluate(() => {
      const root = document.querySelector("#pse-agent-dialog");
      const wire = {
        events: [], firstDeltaMs: null, firstDoneMs: null, draftObserved: false,
        draftPainted: false, fetchCount: 0, finished: false, invalid: false,
        readChunks: 0, firstStatusMs: null, lastDeltaMs: null, deltaCount: 0,
      };
      window.__pseNativeStreamQA = wire;
      const observer = new MutationObserver(records => {
        const addedDraft = records.some(record =>
          [...record.addedNodes].some(node => node.nodeType === 1 && (
            node.classList?.contains("pse-agent-provisional") ||
            node.querySelector?.(".pse-agent-provisional")
          )));
        if (addedDraft || root.querySelector(".pse-agent-provisional")) {
          wire.draftObserved = true;
          requestAnimationFrame(() => {
            if (root.querySelector(".pse-agent-provisional")) wire.draftPainted = true;
          });
        }
      });
      observer.observe(root, { childList: true, subtree: true, characterData: true });
      const realFetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const res = await realFetch(...args);
        const candidate = args[0];
        const url = typeof candidate === "string" ? candidate : candidate?.url;
        if (!url || new URL(url, location.href).pathname !== "/api/agent/chat-stream") return res;
        wire.fetchCount++;
        if (!res.ok || !res.body) return res;
        const clone = res.clone();
        void (async () => {
          const reader = clone.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          try {
            while (true) {
              const next = await reader.read();
              if (!next.done) wire.readChunks++;
              buffer += next.done ? decoder.decode() : decoder.decode(next.value, { stream: true });
              buffer = buffer.replace(/\r\n/g, "\n");
              if (buffer.length > 150000) throw new Error("Exceeded SSE test limit");
              let split = buffer.indexOf("\n\n");
              while (split >= 0) {
                const frame = buffer.slice(0, split);
                buffer = buffer.slice(split + 2);
                const event = frame.split("\n").find(row => row.startsWith("event:"))?.slice(6).trim() ?? "";
                if (event) {
                  const elapsed = performance.now();
                  wire.events.push(event);
                  if (event === "status" && wire.firstStatusMs === null) wire.firstStatusMs = elapsed;
                  if (event === "delta") {
                    wire.deltaCount++;
                    wire.lastDeltaMs = elapsed;
                    if (wire.firstDeltaMs === null) wire.firstDeltaMs = elapsed;
                  }
                  if (event === "done" && wire.firstDoneMs === null) wire.firstDoneMs = elapsed;
                }
                split = buffer.indexOf("\n\n");
              }
              if (next.done) break;
            }
            wire.finished = true;
          } catch {
            wire.invalid = true;
            wire.finished = true;
          } finally { try { await reader.cancel(); } catch {} }
        })();
        return res;
      };
    });
    const question = "Hãy tổng hợp và so sánh tầm nhìn với sứ mệnh của PSE dựa trên tài liệu đã công bố, dẫn nguồn.";
    await input.fill(question);
    const awaited = page.waitForResponse(
      item => new URL(item.url()).pathname === "/api/agent/chat-stream" && item.request().method() === "POST",
      { timeout: 75000 },
    );
    await dialog.locator(".pse-agent-form button[type=submit]").click();
    const wireResponse = await awaited;
    assert.equal(wireResponse.status(), 200, "Astro SSE HTTP 200");
    assert((wireResponse.headers()["content-type"] || "").includes("text/event-stream"));

    await page.waitForFunction(count => {
      const root = document.querySelector("#pse-agent-dialog");
      return root && root.querySelectorAll(".pse-agent-message-copy").length > count &&
        !root.querySelector(".pse-agent-provisional");
    }, beforeFinal, { timeout: 75000 });
    await page.waitForFunction(() => window.__pseNativeStreamQA?.finished, null, { timeout: 10000 });
    const diagnostics = await page.evaluate(() => {
      const info = window.__pseNativeStreamQA;
      return {
        events: info.events.slice(0, 200),
        fetchCount: info.fetchCount,
        firstDeltaMs: info.firstDeltaMs,
        firstDoneMs: info.firstDoneMs,
        draftObserved: info.draftObserved,
        draftPainted: info.draftPainted,
        invalid: info.invalid,
        readChunks: info.readChunks, deltaCount: info.deltaCount,
        deltaLeadMs: info.firstDeltaMs !== null && info.firstDoneMs !== null ? Math.round(info.firstDoneMs - info.firstDeltaMs) : null,
        lastDeltaLeadMs: info.lastDeltaMs !== null && info.firstDoneMs !== null ? Math.round(info.firstDoneMs - info.lastDeltaMs) : null,
        statusToFirstDeltaMs: info.firstStatusMs !== null && info.firstDeltaMs !== null ? Math.round(info.firstDeltaMs - info.firstStatusMs) : null,
        provisionalRemaining: document.querySelectorAll(".pse-agent-provisional").length,
      };
    });
    console.log("PSE_SSE_QA_SIGNAL=" + JSON.stringify({
      requestCount: diagnostics.fetchCount, eventNames: diagnostics.events,
      modelDeltaBeforeFinal: diagnostics.firstDeltaMs !== null &&
        diagnostics.firstDoneMs !== null && diagnostics.firstDeltaMs < diagnostics.firstDoneMs,
      draftObserved: diagnostics.draftObserved, draftPainted: diagnostics.draftPainted,
      invalid: diagnostics.invalid, provisionalRemaining: diagnostics.provisionalRemaining,
      readChunks: diagnostics.readChunks, modelDeltaCount: diagnostics.deltaCount,
      firstToDoneMs: diagnostics.deltaLeadMs, lastToDoneMs: diagnostics.lastDeltaLeadMs,
      statusToDeltaMs: diagnostics.statusToFirstDeltaMs,
    }));

    assert.equal(diagnostics.fetchCount, 1, "Must issue one Agent request only");
    assert.equal(diagnostics.invalid, false, "SSE must end with valid wire framing");
    assert(diagnostics.events.includes("delta"), "Provider must emit real model chunks, not status+final JSON");
    assert(diagnostics.events.includes("done"), "Authoritative final must arrive");
    assert(diagnostics.events.indexOf("delta") < diagnostics.events.indexOf("done"), "Model deltas must precede final");
    assert(diagnostics.firstDeltaMs < diagnostics.firstDoneMs, "Deltas and final must be observed separately");
    assert.equal(diagnostics.draftObserved, true, "Provisional model text must render in browser");
    assert.equal(diagnostics.draftPainted, true, "Provisional model text must survive a browser animation frame");
    assert.equal(diagnostics.provisionalRemaining, 0, "Provisional draft must be removed on final");

    const responseText = await dialog.locator(".pse-agent-bot").last().innerText();
    assert(responseText.length >= 25 && /PSE/i.test(responseText), "Final answer must be PSE-grounded");
    assert(!/blue[\s-]?sea|xuongmunonbaohiem|(?:nón|mũ) bảo hiểm/iu.test(responseText), "No inherited company identity");
    const history = await page.evaluate(async () => {
      const res = await fetch("/api/agent/history", { credentials: "same-origin", cache: "no-store" });
      return res.ok ? res.json() : null;
    });
    assert(Array.isArray(history), "Session history must be readable");
    assert.equal(history.filter(row => row.sender === "user" && row.message === question).length, 1,
      "Exactly one persisted user turn");
    assert.equal(history.filter(row => row.sender === "bot").length, 1,
      "Exactly one authoritative bot turn, no saved provisional output");
    assert.equal(history.filter(row => row.sender === "bot")[0].message.trim(),
      responseText.replace(/Sao chép\s*$/,"").trim(),
      "Persisted final and displayed final must be equal");
    console.log("PSE_NATIVE_MODEL_SSE_LIVE=PASS true_deltas_before_done=true draft_visible=true history_once=true no_cms_content_write=true");
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
