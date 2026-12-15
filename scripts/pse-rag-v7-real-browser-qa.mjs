/** RG2-051 real PSE chatbox QA against production, desktop+mobile.
 * Uses real SSE + real first-party WordPress responses. No mocked API,
 * persisted customer data, screenshots or raw message output. Two synthetic
 * browser sessions are always deleted and independently read back.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";

const origin = "https://pse.vn";
const samples = [
  {
    label:"desktop-2025",
    viewport:{width:1280,height:900},
    question:"Lợi nhuận trước thuế lũy kế 9 tháng năm 2025 của PSE là bao nhiêu?",
    amount:"21.766.639.761",
    path:"/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf",
  },
  {
    label:"mobile-2026",
    viewport:{width:390,height:844},
    question:"Lợi nhuận trước thuế lũy kế 9 tháng năm 2026 của PSE là bao nhiêu?",
    amount:"21.439.803.865",
    pathPrefix:"/wp-content/uploads/2026/11/20261104-",
  },
];
const browser = await chromium.launch({
  headless:true,
  ...(process.env.PSE_RAG_PW_BROWSER_CHANNEL==="chrome" ? {channel:"chrome"} : {}),
});
try {
  for (const sample of samples) {
    const context=await browser.newContext({viewport:sample.viewport,locale:"vi-VN"});
    const page=await context.newPage();
    let historyCleared=false;
    try {
      const home=await page.goto(origin+"/",{waitUntil:"domcontentloaded",timeout:60000});
      assert(home?.status()===200,"Production PSE homepage must return 200");
      assert.equal(await page.locator("html").getAttribute("lang"),"vi");
      await page.locator("#pse-agent-open").click({timeout:20000});
      const root=page.locator("#pse-agent-dialog");
      const input=root.locator("[data-pse-agent-input]");
      await input.waitFor({state:"visible",timeout:15000});
      const bot=root.locator(".pse-agent-bot:not(.pse-agent-provisional) .pse-agent-message-body");
      await input.fill(sample.question);
      const responsePromise=page.waitForResponse(r=>
        new URL(r.url()).pathname==="/api/agent/chat-stream"
        && r.request().method()==="POST",{timeout:80000});
      await root.locator(".pse-agent-form button[type=submit]").click({timeout:20000});
      const stream=await responsePromise;
      assert.equal(stream.status(),200,"Public Astro agent SSE HTTP failure");
      assert(/text\/event-stream/i.test(stream.headers()["content-type"]||""),
        "Expected real production SSE, not an intercepted/mock response");
      await page.waitForFunction(({amount})=>{
        const root=document.querySelector("#pse-agent-dialog");
        if(!root || root.querySelector(".pse-agent-error") || root.querySelector(".pse-agent-provisional")) return false;
        return [...root.querySelectorAll(".pse-agent-bot:not(.pse-agent-provisional) .pse-agent-message-body")]
          .some(x=>(x.textContent||"").includes(amount))
          && !root.querySelector(".pse-agent-form button[type=submit]:disabled");
      },{amount:sample.amount},{timeout:90000});
      assert.equal(await root.locator(".pse-agent-user").count(),1,
        "One question should produce exactly one visible user turn");
      const botContents=await bot.allTextContents();
      assert.equal(botContents.filter(s=>s.includes(sample.amount)).length,1,
        "Stream must finalize exactly one source-bound reply");
      assert.equal(await root.locator(".pse-agent-provisional").count(),0,
        "Provisional streamed response must be removed after done");
      assert.equal(await root.locator(".pse-agent-error").count(),0,"Unexpected UI error");
      const hrefs=await root.locator(".pse-agent-bot a[href]").evaluateAll(
        nodes=>nodes.map(x=>x.getAttribute("href")||""));
      const normalized=hrefs.map(href=>{
        const url=new URL(href,origin);
        assert.equal(url.origin,origin,"Citation must remain on public PSE origin");
        assert(!url.pathname.includes("..")&&!url.search&&!url.hash,"Unsafe citation");
        return url.pathname;
      });
      assert(normalized.some(path=>sample.path
        ?path===sample.path:path.startsWith(sample.pathPrefix)&&path.endsWith(".pdf")),
        "Actual cited financial PDF link is missing from final browser reply");
      console.log("RG2_051_BROWSER_"+sample.label+"=PASS real_sse=1 single_final=1 verified_pdf=1");
    } finally {
      try {
        // Cookie-bound first-party native clear, no privileged credentials
        // exposed in browser. Always execute even after failed assertions.
        const cleaned=await page.evaluate(async()=>{
          const clear=await fetch("/api/agent/history-clear",{
            method:"POST",headers:{"Content-Type":"application/json"},
            body:"{}",credentials:"same-origin",cache:"no-store",
          });
          if(!clear.ok) return false;
          const result=await fetch("/api/agent/history",{
            credentials:"same-origin",cache:"no-store",
          });
          if(!result.ok) return false;
          const items=await result.json();
          return Array.isArray(items)&&items.length===0;
        });
        historyCleared=cleaned===true;
      } catch {historyCleared=false;}
      console.log("RG2_051_BROWSER_"+sample.label+"_HISTORY_CLEARED="+String(historyCleared).toLowerCase());
      await context.close();
      assert(historyCleared,"Browser QA synthetic chat history cleanup was not verified");
    }
  }
} finally {
  await browser.close();
}
console.log("RG2_051_REAL_BROWSER_QA=PASS desktop=1 mobile=1 no_mocked_chat=1 sse=1 synthetic_history_clean=2");
