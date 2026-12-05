/** Read-only live QA for the PSE Post-detail SSR critical-path release. */
import { chromium } from "playwright";
import { readFile, mkdir, writeFile } from "node:fs/promises";

const marker = (await readFile(".pse-post-detail-live-qa-request", "utf8")).trim();
const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
const match = marker.match(/^MODE=READONLY\r?\nEXPECTED_ASTRO_SHA=([a-f0-9]{40})$/);
if (!match || String(event.head_commit?.message || "").split("\n")[0] !== "test(pse): verify live Post detail SSR performance release") {
  throw Error("Missing exact read-only Post detail QA authorization");
}

const lines = String(process.env.ENV_FILE || "").split(/\r?\n/).map(x => x.trim());
function origin(key) {
  const values = lines.filter(x => x.startsWith(key + "="));
  if (values.length !== 1) throw Error("Expected exactly one " + key);
  const value = values[0].slice(key.length + 1).trim().replace(/^['"]|['"]$/g, "");
  const url = new URL(value);
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.port ||
      !["", "/"].includes(url.pathname) || url.search || url.hash) {
    throw Error("Invalid origin " + key);
  }
  return url.origin;
}

const site = origin("WC_URL_CLIENT");
const slug = "trao-tang-200-phan-qua-tet-cho-nguoi-ngheo";
const articleUrl = site + "/" + slug;
const navUrl = site + "/api/posts/navigation?slug=" + encodeURIComponent(slug);
const report = {
  checkedAt: new Date().toISOString(),
  readonly: true,
  expectedAstroSHA: match[1],
  siteHost: new URL(site).hostname,
  article: {},
  navigation: {},
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
try {
  const rawResponse = await context.request.get(articleUrl, { timeout: 60000, failOnStatusCode: false });
  const rawHtml = await rawResponse.text();
  if (rawResponse.status() !== 200) throw Error("Post SSR HTTP " + rawResponse.status());
  if (!rawHtml.includes('id="article-content"')) throw Error("Article content missing from initial SSR HTML");
  if (!/<h1\b[^>]*>[\s\S]*?<\/h1>/i.test(rawHtml)) throw Error("H1 missing from initial SSR HTML");
  if (!/<title>[^<]+<\/title>/i.test(rawHtml)) throw Error("Title missing from initial SSR HTML");
  if (!/rel=["']canonical["']/i.test(rawHtml)) throw Error("Canonical missing from initial SSR HTML");
  if (rawHtml.length < 20000) throw Error("Initial SSR HTML unexpectedly small: " + rawHtml.length);
  report.article.initialHtmlBytes = rawHtml.length;
  report.article.initialSsr = true;
  console.log("PSE_POST_DETAIL_INITIAL_SSR=PASS bytes=" + rawHtml.length);

  const navResponse = await context.request.get(navUrl, { timeout: 30000, failOnStatusCode: false });
  const nav = await navResponse.json().catch(() => null);
  if (navResponse.status() !== 200 || !nav?.ok) throw Error("Navigation API failed HTTP " + navResponse.status());
  const apiItems = [nav.prev, nav.next].filter(item => item?.slug && item?.title);
  if (apiItems.length < 1) throw Error("Navigation API returned no adjacent Post");
  report.navigation.apiItems = apiItems.length;
  console.log("PSE_POST_DETAIL_NAV_API=PASS links=" + apiItems.length);

  const page = await context.newPage();
  try {
    const response = await page.goto(articleUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    if (response?.status() !== 200) throw Error("Browser article HTTP " + response?.status());
    const h1 = (await page.locator("h1").first().innerText()).trim();
    const body = (await page.locator("#article-content").innerText()).replace(/\s+/g, " ").trim();
    if (!h1 || body.length < 100) throw Error("Rendered article content incomplete");

    await page.waitForFunction(() => {
      const nav = document.querySelector("#post-navigation");
      if (!(nav instanceof HTMLElement) || nav.hidden) return false;
      return [...nav.querySelectorAll("a[href]")].some(
        a => a instanceof HTMLElement && !a.hidden && a.getAttribute("href") !== "#"
      );
    }, null, { timeout: 15000 });

    const links = await page.locator("#post-navigation a[href]").evaluateAll(nodes =>
      nodes.filter(a => a instanceof HTMLElement && !a.hidden && a.getAttribute("href") !== "#")
        .map(a => ({ text: (a.textContent || "").replace(/\s+/g, " ").trim(), href: a.href }))
    );
    if (links.length < 1 || links.some(link => !link.href.startsWith(site + "/"))) {
      throw Error("Hydrated navigation invalid: " + JSON.stringify(links));
    }
    report.article.h1 = h1;
    report.article.bodyLength = body.length;
    report.navigation.hydratedLinks = links.length;
    console.log("PSE_POST_DETAIL_NAV_HYDRATE=PASS links=" + links.length);
  } finally {
    await page.close();
  }

  console.log("PSE_POST_DETAIL_LIVE_QA=PASS");
} finally {
  await mkdir("artifacts/pse-post-detail-live-qa", { recursive: true });
  await writeFile(
    "artifacts/pse-post-detail-live-qa/report.json",
    JSON.stringify(report, null, 2) + "\n"
  );
  await browser.close();
}
