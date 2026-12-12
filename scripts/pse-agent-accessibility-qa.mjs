import { chromium } from "playwright";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { URL } from "node:url";

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const config = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (match) config[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
}
const target = new URL(config.WC_URL_CLIENT || "");
assert.equal(target.protocol, "https:");
assert.equal(target.pathname, "/");
assert(!target.username && !target.password && !target.search && !target.hash);
assert(["pse.vn", "www.pse.vn"].includes(target.hostname), "PSE public origin only");
const browser = await chromium.launch({headless: true});
let failures = 0;
try {
  for (const [label, viewport] of [
    ["DESKTOP", {width: 1366, height: 900}],
    ["MOBILE", {width: 390, height: 844}],
  ]) {
    const context = await browser.newContext({viewport, locale: "vi-VN"});
    const page = await context.newPage();
    try {
      const response = await page.goto(target.origin + "/", {waitUntil: "domcontentloaded", timeout: 60000});
      assert.equal(response?.status(), 200, "PSE live page must load");
      await page.locator("#pse-agent-open").click();
      const dialog = page.locator("#pse-agent-dialog");
      await dialog.locator("[data-pse-agent-input]").waitFor({state:"visible", timeout: 25000});
      await dialog.locator(".pse-agent-history-skeleton").waitFor({state:"detached", timeout: 20000}).catch(() => {});
      await page.addScriptTag({content: axeSource});
      const results = await page.evaluate(async () => window.axe.run(
        document.querySelector("#pse-agent-dialog"),
        {runOnly: {type:"tag", values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}
      ));
      console.log("PSE_AGENT_A11Y_"+label+"_CHECKS="+results.passes.length);
      console.log("PSE_AGENT_A11Y_"+label+"_INCOMPLETE="+results.incomplete.length);
      for (const item of results.violations) {
        const targets = item.nodes.slice(0,5).map(n => n.target.join(" ")).join(" | ");
        console.error("PSE_AGENT_A11Y_"+label+"_FAIL="+JSON.stringify({
          rule:item.id, impact:item.impact, count:item.nodes.length, targets,
        }));
      }
      failures += results.violations.length;
      if (await dialog.isVisible()) {
        await page.keyboard.press("Escape");
        if (await dialog.isVisible()) {
          console.error("PSE_AGENT_A11Y_"+label+"_FAIL=escape_does_not_close");
          failures++;
        }
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
if (failures > 0) {
  console.error("PSE_AGENT_A11Y_AUDIT=FAIL violations="+failures);
  process.exit(1);
}
console.log("PSE_AGENT_A11Y_AUDIT=PASS NO_CMS_WRITES=true");
