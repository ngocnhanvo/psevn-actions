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
const verify = process.env.PSE_DEPUTY_VERIFY === "1";
if (!apply && !audit && !verify) throw Error("Explicit deputy-director mode required");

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
  if (p.acf?.action !== "PublicPage" || p.acf?.key !== "pse-company-ban-giam-doc") throw Error("Unexpected Page identity");
  const memberRows = [...raw.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map(m => ({html:m[0],index:m.index}));
  const labels = ["Trịnh Văn Chương","Nguyễn Tiến Sỹ","Nguyễn Công Bằng"];
  const correctStructure = memberRows.length===5
    && memberRows[0].html.includes(labels[0]) && memberRows[0].html.includes("Giám đốc Công ty")
    && memberRows[1].html.includes("&nbsp;") && !labels.some(n=>memberRows[1].html.includes(n))
    && memberRows[2].html.includes(labels[1])
    && memberRows[3].html.includes("&nbsp;") && !labels.some(n=>memberRows[3].html.includes(n))
    && memberRows[4].html.includes(labels[2])
    && labels.every(name=>occurrences(name)===1);
  const name = "Hoàng Tuấn Vinh";
  const newRow = `<tr>
<td>
<p>Ông</p>
<p>Chức vụ</p>
<p>Năm sinh</p>
<p>Trình độ chuyên môn</p>
</td>
<td>
<p><span style="color: #339966;"><strong>Hoàng Tuấn Vinh</strong></span></p>
<p><span style="color: #ff6600;"><strong>Phó Giám đốc Công ty</strong></span></p>
<p>1973</p>
<p>Thạc sỹ Quản trị Kinh doanh</p>
</td>
</tr>`;
  const spacer = `<tr>
<td>&nbsp;</td>
<td>&nbsp;</td>
</tr>`;
  const validAdded = rows => {
    const positions = ["Trịnh Văn Chương",name,"Nguyễn Tiến Sỹ","Nguyễn Công Bằng"].map(n=>rows.indexOf(n));
    return positions.every(n=>n>=0) && positions.every((n,i)=>i===0||positions[i-1]<n)
      && rows.split(name).length===2 && rows.includes("Thạc sỹ Quản trị Kinh doanh")
      && rows.includes("1973") && rows.includes("Phó Giám đốc Công ty");
  };
  if (occurrences(name)===1) {
    if (!validAdded(raw)) throw Error("Existing deputy data does not match expected order");
    console.log("PSE_DEPUTY_SKIP=already-current; wp_write=false");
  } else if (!apply) {
    if (!correctStructure) throw Error("Unexpected director table structure; audit aborted");
    console.log("PSE_DEPUTY_AUDIT=PASS; wp_write=false");
  } else {
    if (occurrences(name)!==0 || !correctStructure) throw Error("Unexpected director table structure; refusing write");
    const insertionPoint=memberRows[2].index;
    const updated=raw.slice(0,insertionPoint)+newRow+"\n"+spacer+"\n"+raw.slice(insertionPoint);
    if (!validAdded(updated)) throw Error("Insertion preflight failed");
    const save=await api("/wp-json/wp/v2/pages/"+p.id,"POST",{content:updated});
    if(save.http!==200||Number(save.data?.id)!==Number(p.id)) throw Error("WordPress save failed HTTP "+save.http);
    const after=await api("/wp-json/wp/v2/pages/"+p.id+"?context=edit&_fields=id,slug,status,acf,content");
    const saved=String(after.data?.content?.raw||"");
    if(after.http!==200||after.data?.slug!==p.slug||after.data?.status!=="publish"
      ||after.data?.acf?.action!=="PublicPage"||after.data?.acf?.key!=="pse-company-ban-giam-doc"
      ||saved!==updated||!validAdded(saved)) throw Error("Saved Page readback mismatch");
    console.log("PSE_DEPUTY_SAVED=PASS; page_id="+p.id+"; changed=1; skipped_unchanged=0; temporary_created=0; cleanup_remaining=0");
  }
  if (verify) {
    const front = new URL(config("WC_URL_CLIENT"));
    if (front.protocol!=="https:" || front.username || front.password || !["","/"].includes(front.pathname) || front.search || front.hash) throw Error("Invalid frontend origin");
    const publicPage=await context.newPage();
    try {
      const response=await publicPage.goto(new URL("/ban-giam-doc",front.origin).href,{waitUntil:"domcontentloaded",timeout:60000});
      const body=(await publicPage.locator("body").innerText()).replace(/\\s+/g," ");
      const order=["Trịnh Văn Chương","Hoàng Tuấn Vinh","Nguyễn Tiến Sỹ","Nguyễn Công Bằng"];
      const indexes=order.map(n=>body.indexOf(n));
      const nearby=body.slice(indexes[1],indexes[1]+250);
      const ok=response?.status()===200 && indexes.every(n=>n>=0)
        && indexes.every((n,i)=>i===0||indexes[i-1]<n)
        && nearby.includes("Phó Giám đốc Công ty") && nearby.includes("1973")
        && nearby.includes("Thạc sỹ Quản trị Kinh doanh");
      console.log("PSE_DEPUTY_PUBLIC="+JSON.stringify({http:response?.status(),order,indexes,nearby,ok}));
      if(!ok)throw Error("PSE deputy director production QA failed");
      console.log("PSE_DEPUTY_PUBLIC_QA=PASS; no_write=true");
    } finally {await publicPage.close();}
  }
} finally {await browser.close();}
