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
      // Verify the real keyboard navigation contract before automated axe checks.
      const suggestions = dialog.locator(".pse-agent-suggestions");
      if ((await suggestions.getAttribute("role")) !== "group" ||
          (await suggestions.getAttribute("aria-label")) !== "Câu hỏi gợi ý") {
        console.error("PSE_AGENT_A11Y_"+label+"_FAIL=suggestions_group_role");
        failures++;
      } else console.log("PSE_AGENT_A11Y_"+label+"_SUGGESTIONS_GROUP=PASS");
      const input = dialog.locator("[data-pse-agent-input]");
      await input.focus();
      assert.equal(await input.evaluate((node) => node === document.activeElement), true,
        "Chat input must accept keyboard focus");
      await page.keyboard.press("Tab");
      assert.equal(await dialog.locator("button[type=submit]").evaluate((node) => node === document.activeElement), true,
        "Tab from textarea must reach Send");
      await page.keyboard.press("Shift+Tab");
      assert.equal(await input.evaluate((node) => node === document.activeElement), true,
        "Shift+Tab from Send must return to textarea");
      console.log("PSE_AGENT_A11Y_"+label+"_KEYBOARD_TAB_ORDER=PASS");
      // Ensure the first visible reply is not cut by the message area's scrolling
      // boundary. Axe cannot compute contrast through a partially obscured node.
      const firstReply = dialog.locator(".pse-agent-message-body").first();
      if (await firstReply.count()) await firstReply.scrollIntoViewIfNeeded();
      const geometry = await dialog.evaluate(root => {
        const node = root.querySelector(".pse-agent-message-body");
        const box = node?.getBoundingClientRect();
        const scroller = root.querySelector(".pse-agent-messages");
        const visible = scroller?.getBoundingClientRect();
        return box && visible ? {
          fullyInsideScroller: box.top >= visible.top && box.bottom <= visible.bottom,
          nodeHeight: Math.round(box.height), scrollHeight: scroller.scrollHeight,
          viewHeight: Math.round(visible.height),
          computedColor: getComputedStyle(node).color,
        } : null;
      });
      console.log("PSE_AGENT_A11Y_"+label+"_REPLY_GEOMETRY="+JSON.stringify(geometry));
      const probe = await dialog.evaluate(root => {
        const node = root.querySelector(".pse-agent-message-body");
        if (!node) return {missing:true};
        const box = node.getBoundingClientRect();
        const styles = [];
        let el = node;
        for (let i = 0; i < 4 && el; i++, el = el.parentElement) {
          const css = getComputedStyle(el);
          styles.push({tag:el.tagName,classes:String(el.className||"").slice(0,100),
            color:css.color,background:css.backgroundColor,opacity:css.opacity,
            position:css.position,zIndex:css.zIndex});
        }
        const samples=[];
        for (const [x,y] of [
          [box.left+8,box.top+8], [box.left+box.width/2,box.top+box.height/2],
          [box.right-8,box.bottom-8]]) {
          const atop=document.elementsFromPoint(x,y).slice(0,4).map(e=>({
            tag:e.tagName,classes:String(e.className||"").slice(0,95),
            isMessage:e===node||node.contains(e)||e.contains(node),
          }));
          samples.push({insideViewport:x>=0&&y>=0&&x<innerWidth&&y<innerHeight,atop});
        }
        return {styles,samples};
      });
      console.log("PSE_AGENT_A11Y_"+label+"_CONTRAST_PROBE="+JSON.stringify(probe));
      // Axe cannot always infer an inherited transparent foreground surface on
      // mobile. Separately assert the real computed foreground against the opaque
      // message-bubble parent, plus actual hit-testing at multiple text points.
      const parsedRgb = value => {
        const m = String(value||"").match(/^rgb\\((\\d+),\\s*(\\d+),\\s*(\\d+)\\)$/);
        return m ? m.slice(1).map(Number) : null;
      };
      const luminance = rgb => rgb.reduce((sum,n,i) => {
        const v=n/255;
        const linear=v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4;
        return sum+linear*[0.2126,0.7152,0.0722][i];
      },0);
      const foreground=parsedRgb(probe.styles?.[0]?.color);
      const background=parsedRgb(probe.styles?.[1]?.background);
      const clearSamples=probe.samples?.length===3&&probe.samples.every(
        sample=>sample.insideViewport && sample.atop?.[0]?.isMessage===true
      );
      const contrast=foreground&&background
        ? (Math.max(luminance(foreground),luminance(background))+0.05)/
          (Math.min(luminance(foreground),luminance(background))+0.05)
        : 0;
      if (!clearSamples || contrast<4.5) {
        console.error("PSE_AGENT_A11Y_"+label+"_FAIL=message_text_contrast_or_visual_overlap " +
          JSON.stringify({contrast:Number(contrast.toFixed(2)),clearSamples}));
        failures++;
      } else console.log("PSE_AGENT_A11Y_"+label+"_MESSAGE_TEXT_CONTRAST=PASS ratio="+contrast.toFixed(2));
      await page.addScriptTag({content: axeSource});
      const results = await page.evaluate(async () => window.axe.run(
        document.querySelector("#pse-agent-dialog"),
        {runOnly: {type:"tag", values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}
      ));
      console.log("PSE_AGENT_A11Y_"+label+"_CHECKS="+results.passes.length);
      // The role issue is a known real production accessibility defect and
      // cannot be silently demoted to an axe incomplete warning.
      if (results.incomplete.some(item => item.id === "aria-prohibited-attr")) {
        console.error("PSE_AGENT_A11Y_"+label+"_FAIL=aria_prohibited_incomplete");
        failures++;
      }
      console.log("PSE_AGENT_A11Y_"+label+"_INCOMPLETE="+results.incomplete.length);
      for (const item of results.incomplete) {
        console.log("PSE_AGENT_A11Y_"+label+"_REVIEW="+JSON.stringify({
          rule:item.id, impact:item.impact, nodes:item.nodes.length,
          targets:item.nodes.slice(0,6).map(n=>n.target.join(" ")),
          checks:item.nodes.slice(0,3).flatMap(n=>[...(n.any||[]),...(n.all||[]),...(n.none||[])].map(c=>({id:c.id,message:String(c.message||"").slice(0,200),data:c.data}))).slice(0,6),
        }));
      }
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
        else {
          const returned = await page.locator("#pse-agent-open").evaluate(
            (node) => node === document.activeElement && node.getAttribute("aria-expanded") === "false"
          );
          if (!returned) {
            console.error("PSE_AGENT_A11Y_"+label+"_FAIL=escape_does_not_restore_launcher_focus");
            failures++;
          } else console.log("PSE_AGENT_A11Y_"+label+"_ESCAPE_FOCUS_RESTORE=PASS");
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
