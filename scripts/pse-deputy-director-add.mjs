import { chromium } from "playwright";

const rows = String(process.env.ENV_FILE || "").split(/\r?\n/).map(s => s.trim().replace(/^export\s+/, ""));
const config = name => {
  const matches = rows.filter(s => s.startsWith(name + "="));
  if (matches.length !== 1) throw Error("Missing config " + name);
  return matches[0].slice(name.length + 1).replace(/^['"]|['"]$/g, "");
};
const wp = new URL(config("WC_URL"));
if (wp.protocol !== "https:" || wp.username || wp.password || !["", "/"].includes(wp.pathname) || wp.search || wp.hash) throw Error("Invalid WordPress origin");
const apply = process.env.PSE_DEPUTY_APPLY === "1";
const audit = process.env.PSE_DEPUTY_AUDIT === "1";
if (!apply && !audit) throw Error("Explicit deputy-director mode required");

const browser = await chromium.launch({headless:true});
const context = await browser.newContext({viewport:{width:1440,height:900}});
const page = await context.newPage();
try {
  await page.goto(wp.origin + "/wp-admin/", {waitUntil:"domcontentloaded", timeout:60000});
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME || "");
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD || "");
    const txt = await page.locator("body").innerText();
    const m = txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i) || txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if (m) {
      const a = +m[1], b = +m[3], ans = ({"+":a+b,"-":a-b,x:a*b,"×":a*b,"*":a*b})[m[2]];
      const f = page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      if (!await f.count()) throw Error("Unsupported login challenge");
      await f.fill(String(ans));
    }
    await Promise.all([page.waitForLoadState("domcontentloaded"),page.locator("#wp-submit").click()]);
  }
  if (page.url().includes("wp-login")) throw Error("WordPress auth unavailable");
  const nonce = await page.evaluate(async () => window.wpApiSettings?.nonce || (await (await fetch("/wp-admin/admin-ajax.php?action=rest-nonce", {credentials:"same-origin"})).text()).trim());
  if (!/^[a-zA-Z0-9]{8,24}$/.test(nonce) || nonce === "0") throw Error("WordPress REST nonce unavailable");
  const api = async(path, method="GET", body) => page.evaluate(async ({path, method, body, nonce}) => {
    const r=await fetch(path,{method,credentials:"same-origin",headers:{"X-WP-Nonce":nonce,Accept:"application/json","Cache-Control":"no-cache",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
    return {http:r.status,data:await r.json().catch(()=>null)};
  },{path,method,body,nonce});
  const res = await api("/wp-json/wp/v2/pages?context=edit&status=publish,draft,private&slug=ban-giam-doc&_fields=id,slug,status,acf,content,title,modified");
  if (res.http!==200 || !Array.isArray(res.data) || res.data.length!==1) throw Error("Expected exactly one WordPress Page ban-giam-doc");
  const p=res.data[0], raw=String(p.content?.raw || "");
  const names=["Trịnh Văn Chương","Nguyễn Tiến Sỹ","Nguyễn Công Bằng","Hoàng Tuấn Vinh"];
  const occurrences=name=>raw.split(name).length-1;
  const positions=names.map(name=>({name,count:occurrences(name),index:raw.indexOf(name)}));
  const idx=raw.indexOf("Trịnh Văn Chương");
  if (p.status!=="publish" || !raw || idx<0) throw Error("Unexpected Page state or missing director");
  console.log("PSE_DEPUTY_PAGE="+JSON.stringify({id:p.id,slug:p.slug,status:p.status,key:p.acf?.key,action:p.acf?.action,modified:p.modified,length:raw.length,positions}));
  console.log("PSE_DEPUTY_DIRECTOR_HTML="+JSON.stringify(raw.slice(Math.max(0,idx-700),Math.min(raw.length,idx+3000))));
  if (!apply) {console.log("PSE_DEPUTY_AUDIT=PASS; wp_write=false");}
  else {throw Error("Apply not enabled until HTML structure preflight is reviewed");}
} finally {await browser.close();}
