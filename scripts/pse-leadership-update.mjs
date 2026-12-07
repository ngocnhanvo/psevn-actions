import {chromium} from "playwright";
import {createHash} from "node:crypto";

const sha=s=>createHash("sha256").update(String(s)).digest("hex");
const rows=String(process.env.ENV_FILE||"").split(/\r?\n/).map(s=>s.trim().replace(/^export\s+/,""));
const value=key=>{const x=rows.filter(v=>v.startsWith(key+"="));if(x.length!==1)throw Error("Missing config "+key);return x[0].slice(key.length+1).replace(/^['"]|['"]$/g,"")};
const wp=new URL(value("WC_URL"));
const front=new URL(value("WC_URL_CLIENT"));
if(wp.protocol!=="https:"||wp.username||wp.password||!["","/"].includes(wp.pathname)||wp.search||wp.hash)throw Error("Invalid WP origin");
if(front.protocol!=="https:"||front.username||front.password)throw Error("Invalid frontend origin");
const apply=process.env.PSE_LEADERSHIP_APPLY==="1";\nconst verify=process.env.PSE_LEADERSHIP_VERIFY==="1";
const specs=[
 {
  slug:"hoi-dong-quan-tri", key:"pse-company-hoi-dong-quan-tri",
  oldName:"Phạm Hùng", newName:"Nguyễn Cao Khải",
  oldValues:["17/12/1969","Quảng Nam","Thạc Sỹ Quản lý kinh tế công","Chủ tịch Hội đồng quản trị"],
  newValues:["18/11/1982","Cử nhân QTKD","Chủ tịch Hội đồng quản trị"],
  newRow:`<tr>
<td style="width: 160px;">
<p>Ông</p>
<p>Chức vụ</p>
<p>Năm sinh</p>
<p>Trình độ chuyên môn</p>
</td>
<td>
<p><span style="color: #339966;"><strong>Nguyễn Cao Khải</strong></span></p>
<p><span style="color: #ff6600;"><strong>Chủ tịch Hội đồng quản trị</strong></span></p>
<p>18/11/1982</p>
<p>Cử nhân QTKD</p>
</td>
</tr>`
 },
 {
  slug:"ban-kiem-soat", key:"pse-company-ban-kiem-soat",
  oldName:"Phạm Hoài Hương", newName:"Đào Thị Kim Anh",
  oldValues:["04/04/1976","Cử nhân kinh tế","Trưởng ban kiểm soát"],
  newValues:["10/02/1974","Cử nhân kế toán","Trưởng ban kiểm soát"],
  newRow:`<tr>
<td style="width: 160px;">
<p>Bà</p>
<p>Chức vụ</p>
<p>Năm sinh</p>
<p>Trình độ chuyên môn</p>
</td>
<td>
<p><span style="color: #339966;"><strong>Đào Thị Kim Anh</strong></span></p>
<p><span style="color: #ff6600;"><strong>Trưởng ban kiểm soát</strong></span></p>
<p>10/02/1974</p>
<p>Cử nhân kế toán</p>
</td>
</tr>`
 }
];

const rowsContaining=(html,name)=>{
 const out=[];
 const re=/<tr\b[^>]*>[\s\S]*?<\/tr>/gi;
 let m;
 while((m=re.exec(html))!==null)if(m[0].includes(name))out.push({index:m.index,html:m[0]});
 return out;
};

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
 const api=async(path,method="GET",body)=>page.evaluate(async({path,method,body,nonce})=>{
   const r=await fetch(path,{method,credentials:"same-origin",headers:{"X-WP-Nonce":nonce,Accept:"application/json","Cache-Control":"no-cache",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
   return{http:r.status,data:await r.json().catch(()=>null)};
 },{path,method,body,nonce});

 let changed=0,skipped=0;
 for(const sp of specs){
  const route="/wp-json/wp/v2/pages?context=edit&status=publish,draft,private&slug="+encodeURIComponent(sp.slug)+"&_fields=id,slug,status,acf,content,title,modified";
  const r=await api(route);
  if(r.http!==200||!Array.isArray(r.data)||r.data.length!==1)throw Error("Expected one WordPress Page for "+sp.slug);
  const p=r.data[0],raw=String(p.content?.raw||"");
  if(p.status!=="publish"||p.acf?.action!=="PublicPage"||p.acf?.key!==sp.key)throw Error("Unexpected Page identity "+sp.slug);
  const oldCount=raw.split(sp.oldName).length-1,newCount=raw.split(sp.newName).length-1;
  const i=Math.max(raw.indexOf(sp.oldName),raw.indexOf(sp.newName));
  const snippet=i>=0?raw.slice(Math.max(0,i-650),Math.min(raw.length,i+1200)).replace(/\s+/g," "):"";
  console.log("PSE_LEADERSHIP_PAGE="+JSON.stringify({slug:sp.slug,id:p.id,status:p.status,key:p.acf.key,modified:p.modified,oldCount,newCount,contentLength:raw.length,snippet}));
  if(!apply)continue;

  let next=raw;
  if(oldCount===1&&newCount===0){
   const matches=rowsContaining(raw,sp.oldName);
   if(matches.length!==1)throw Error("Expected one target row "+sp.slug);
   const row=matches[0].html;
   for(const v of sp.oldValues)if(!row.includes(v))throw Error("Old target row mismatch "+sp.slug+" missing "+v);
   const other=raw.slice(0,matches[0].index)+raw.slice(matches[0].index+row.length);
   if(other.includes(sp.oldName))throw Error("Old name outside target row "+sp.slug);
   next=raw.slice(0,matches[0].index)+sp.newRow+raw.slice(matches[0].index+row.length);
  }else if(oldCount===0&&newCount===1){
   const matches=rowsContaining(raw,sp.newName);
   if(matches.length!==1||!sp.newValues.every(v=>matches[0].html.includes(v)))throw Error("Existing new row mismatch "+sp.slug);
   skipped++;
   console.log("PSE_LEADERSHIP_SKIP="+JSON.stringify({slug:sp.slug,id:p.id,reason:"already-current"}));
   continue;
  }else throw Error("Unsafe old/new count "+sp.slug+" old="+oldCount+" new="+newCount);

  if(next===raw)throw Error("No content change "+sp.slug);
  const untouchedOld=specs.filter(x=>x.slug!==sp.slug).some(x=>next.includes(x.oldName)&&!raw.includes(x.oldName));
  if(untouchedOld)throw Error("Unexpected cross-page mutation");
  const save=await api("/wp-json/wp/v2/pages/"+p.id,"POST",{content:next});
  if(save.http!==200||Number(save.data?.id)!==Number(p.id))throw Error("WordPress save failed "+sp.slug+" HTTP "+save.http);
  const after=await api("/wp-json/wp/v2/pages/"+p.id+"?context=edit&_fields=id,slug,status,acf,content,modified");
  const saved=String(after.data?.content?.raw||"");
  if(after.http!==200||after.data?.status!=="publish"||after.data?.acf?.action!=="PublicPage"||after.data?.acf?.key!==sp.key)throw Error("Readback identity failed "+sp.slug);
  if(saved.split(sp.oldName).length-1!==0||saved.split(sp.newName).length-1!==1)throw Error("Readback name mismatch "+sp.slug);
  const newMatches=rowsContaining(saved,sp.newName);
  if(newMatches.length!==1||!sp.newValues.every(v=>newMatches[0].html.includes(v)))throw Error("Readback row mismatch "+sp.slug);
  if(saved!==next)throw Error("WordPress sanitized unexpected content outside exact update "+sp.slug);
  changed++;
  console.log("PSE_LEADERSHIP_SAVED="+JSON.stringify({slug:sp.slug,id:p.id,beforeSha:sha(raw),afterSha:sha(saved),modified:after.data.modified}));
 }
 if(!apply){
  console.log("PSE_LEADERSHIP_AUDIT=PASS; wp_write=false");
 }else{
  if(changed+skipped!==specs.length)throw Error("Not all leadership Pages processed");
  console.log("PSE_LEADERSHIP_APPLY=PASS; changed="+changed+"; skipped_unchanged="+skipped+"; temporary_created=0; cleanup_remaining=0");
 }
 if(verify){
  const expectedOther={
   "hoi-dong-quan-tri":["Trịnh Văn Chương","Nguyễn Quang Tuấn"],
   "ban-kiem-soat":["Phạm Thành Long","Lê Quỳnh Chang"]
  };
  for(const sp of specs){
   const publicPage=await context.newPage();
   const response=await publicPage.goto(new URL("/"+sp.slug,front.origin).href,{waitUntil:"domcontentloaded",timeout:60000});
   const body=(await publicPage.locator("body").innerText()).replace(/\s+/g," ");
   const ok=response?.status()===200 && body.includes(sp.newName) && !body.includes(sp.oldName)
     && sp.newValues.every(v=>body.includes(v))
     && expectedOther[sp.slug].every(v=>body.includes(v));
   console.log("PSE_LEADERSHIP_PUBLIC="+JSON.stringify({
     slug:sp.slug,http:response?.status()||0,newName:sp.newName,
     oldAbsent:!body.includes(sp.oldName),
     newValues:sp.newValues.map(v=>body.includes(v)),
     otherMembers:expectedOther[sp.slug].map(v=>body.includes(v)),ok
   }));
   await publicPage.close();
   if(!ok)throw Error("Public leadership QA failed "+sp.slug);
  }
  console.log("PSE_LEADERSHIP_PUBLIC_QA=PASS; pages=2");
 }
}finally{await browser.close()}
