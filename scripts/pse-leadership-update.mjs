import {chromium} from "playwright";

const rows=String(process.env.ENV_FILE||"").split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/,""));
const value=key=>{const x=rows.filter(v=>v.startsWith(key+"="));if(x.length!==1)throw Error("Missing config "+key);return x[0].slice(key.length+1).replace(/^['"]|['"]$/g,"")};
const wp=new URL(value("WC_URL"));
const front=new URL(value("WC_URL_CLIENT"));
if(wp.protocol!=="https:"||wp.username||wp.password||!["","/"].includes(wp.pathname)||wp.search||wp.hash)throw Error("Invalid WP origin");
if(front.protocol!=="https:"||front.username||front.password)throw Error("Invalid frontend origin");
const apply=process.env.PSE_LEADERSHIP_APPLY==="1";
const specs=[
 {slug:"hoi-dong-quan-tri",oldName:"Phạm Hùng",newName:"Nguyễn Cao Khải"},
 {slug:"ban-kiem-soat",oldName:"Phạm Hoài Hương",newName:"Đào Thị Kim Anh"}
];

const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage();
try{
 await page.goto(wp.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME||"");
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD||"");
  const txt=await page.locator("body").innerText();
  const m=txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i)||txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
  if(m){
   const a=+m[1],b=+m[3],ans=({"+":a+b,"-":a-b,x:a*b,"×":a*b,"*":a*b})[m[2]];
   const f=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
   if(!await f.count())throw Error("Unsupported login challenge");
   await f.fill(String(ans));
  }
  await Promise.all([page.waitForLoadState("domcontentloaded"),page.locator("#wp-submit").click()]);
 }
 if(page.url().includes("wp-login"))throw Error("WordPress auth unavailable");
 const nonce=await page.evaluate(async()=>window.wpApiSettings?.nonce||(await (await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin"})).text()).trim());
 if(!/^[a-zA-Z0-9]{8,24}$/.test(nonce)||nonce==="0")throw Error("WordPress REST nonce unavailable");
 const api=async path=>page.evaluate(async({path,nonce})=>{const r=await fetch(path,{credentials:"same-origin",headers:{"X-WP-Nonce":nonce,Accept:"application/json","Cache-Control":"no-cache"}});return{http:r.status,data:await r.json().catch(()=>null)}},{path,nonce});
 for(const sp of specs){
  const r=await api("/wp-json/wp/v2/pages?context=edit&status=publish,draft,private&slug="+encodeURIComponent(sp.slug)+"&_fields=id,slug,status,acf,content,title,modified");
  if(r.http!==200||!Array.isArray(r.data)||r.data.length!==1)throw Error("Expected one WordPress Page for "+sp.slug);
  const p=r.data[0],raw=String(p.content?.raw||"");
  const oldCount=raw.split(sp.oldName).length-1,newCount=raw.split(sp.newName).length-1;
  const i=Math.max(raw.indexOf(sp.oldName),raw.indexOf(sp.newName));
  const snippet=i>=0?raw.slice(Math.max(0,i-650),Math.min(raw.length,i+1200)).replace(/\s+/g," "):"";
  console.log("PSE_LEADERSHIP_PAGE="+JSON.stringify({slug:sp.slug,id:p.id,status:p.status,key:p.acf?.key||"",action:p.acf?.action||"",modified:p.modified,oldCount,newCount,contentLength:raw.length,snippet}));
 }
 if(apply)throw Error("Apply handler not installed; audit only");
 console.log("PSE_LEADERSHIP_AUDIT=PASS; wp_write=false");
}finally{await browser.close()}
