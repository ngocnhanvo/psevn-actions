/**
 * Compare direct authenticated WordPress origin SSE network timing to Astro UI.
 * One test chat turn only; NO WordPress Page/Post edits and no LLM secrets logged.
 */
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { strict as assert } from "node:assert";

const env = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const wp = new URL(env.WC_URL || "");
assert.equal(wp.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(wp.hostname), "Unsafe WP origin");
assert.equal(wp.pathname, "/");
assert(!wp.username && !wp.password && !wp.search && !wp.hash && !wp.port);
const secret = String(env.WOO_SECRET || "");
const wooKey = String(env.WOO_KEY || "");
assert(secret.length >= 12 && wooKey.length >= 8, "Required server-only Woo credentials unavailable");

const sessionId = randomUUID();
const started = performance.now();
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 75000);
try {
  const res = await fetch(new URL("/wp-json/esc-agent/v1/chat-stream", wp), {
    method: "POST",
    redirect: "manual",
    headers: {
      Authorization: "Bearer " + secret,
      "X-ESC-Woo-Key": wooKey,
      "Content-Type": "application/json",
      "X-ESC-Locale": "vi",
      Accept: "text/event-stream",
      // SSE cannot be progressively decoded if Apache compresses the entire
      // provider stream as one tiny gzip response. Request HTTP identity.
      "Accept-Encoding": "identity",
    },
    body: JSON.stringify({
      sessionId,
      session_id: sessionId,
      message: "Hãy so sánh tầm nhìn với sứ mệnh của PSE theo nguồn đã công bố, dẫn nguồn.",
    }),
    cache: "no-store",
    signal: controller.signal,
  });
  const responseAt = performance.now();
  const type = res.headers.get("content-type") || "";
  const headers = {
    contentType: type,
    contentEncoding: res.headers.get("content-encoding") || "",
    transferEncoding: res.headers.get("transfer-encoding") || "",
    accelBuffering: res.headers.get("x-accel-buffering") || "",
    cacheControl: res.headers.get("cache-control") || "",
    server: res.headers.get("server") || "",
  };
  assert.equal(res.status, 200, "WordPress native SSE authenticated route did not respond HTTP 200");
  assert(type.includes("text/event-stream"), "WordPress origin did not return native SSE");
  assert(res.body, "Missing WordPress response body");

  let pending = "", readChunks = 0, done = 0, delta = 0, errors = 0;
  const names = [];
  let firstStatusAt = null, firstDeltaAt = null, lastDeltaAt = null, doneAt = null;
  const readTimings = [], chunkSizes = [];
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  try {
    while (true) {
      const chunk = await reader.read();
      if (!chunk.done) {
        readChunks++;
        if (readTimings.length < 20) readTimings.push(Math.round(performance.now()-started));
        if (chunkSizes.length < 20) chunkSizes.push(chunk.value.length);
      }
      pending += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      pending = pending.replace(/\r\n/g, "\n");
      if (pending.length > 150000) throw new Error("Excessive WordPress SSE frame size");
      let next = pending.indexOf("\n\n");
      while (next !== -1) {
        const frame = pending.slice(0,next);
        pending = pending.slice(next+2);
        const event = frame.split("\n").find(row=>row.startsWith("event:"))?.slice(6).trim() || "";
        if (event) {
          if (names.length < 12) names.push(event);
          const now = performance.now();
          if (event === "status" && firstStatusAt === null) firstStatusAt = now;
          if (event === "delta") {
            delta++;
            lastDeltaAt = now;
            if (firstDeltaAt === null) firstDeltaAt = now;
          }
          if (event === "done") {done++; if (doneAt===null) doneAt=now;}
          if (event === "error") errors++;
        }
        next=pending.indexOf("\n\n");
      }
      if (chunk.done) break;
    }
  } finally {
    await reader.cancel().catch(()=>undefined);
  }
  const deltaToDoneMs = firstDeltaAt === null || doneAt === null
    ? null : Math.round(doneAt-firstDeltaAt);
  const statusToDeltaMs = firstStatusAt === null || firstDeltaAt === null
    ? null : Math.round(firstDeltaAt-firstStatusAt);
  console.log("PSE_WP_ORIGIN_STREAM_NETWORK_DIAGNOSTIC=" + JSON.stringify({
    httpStatus: res.status, headers, requestedAcceptEncoding:"identity",
    headersAtMs:Math.round(responseAt-started),
    totalMs:Math.round(performance.now()-started),
    readChunks, firstChunkTimesMs:readTimings,
    firstChunkSizes:chunkSizes, firstEvents:names,
    deltas:delta, done, errors, statusToDeltaMs, deltaToDoneMs,
    realProgressiveNetwork: deltaToDoneMs !== null && deltaToDoneMs >= 30 && readChunks>=3,
  }));
  assert.equal(done, 1, "WordPress origin missing single authoritative final event");
  assert.equal(errors, 0, "WordPress origin signaled upstream error");
  assert(delta > 0, "Native model SSE did not provide any real delta");
  console.log("PSE_WP_ORIGIN_SSE_FRAMING=PASS; PROGRESSIVE_NETWORK="+(deltaToDoneMs !== null && deltaToDoneMs >= 30 && readChunks>=3));
} finally {
  clearTimeout(timeout);
}
