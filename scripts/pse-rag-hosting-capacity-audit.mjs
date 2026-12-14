/** Read-only authenticated WordPress Site Health capability audit, PSE only.
 * Never prints raw Site Health dump, credentials, full paths, server IPs or hostname.
 */
import {chromium} from "playwright";
import assert from "node:assert/strict";
const env={};
for (const line of String(process.env.ENV_FILE||"").split(/\r?\n/)) {
 const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/);
 if(m)env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.port&&!origin.search&&!origin.hash&&origin.pathname==="/");
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD,"Missing admin credentials");
const browser=await chromium.launch({
  headless:true,
  ...(process.env.PSE_RAG_PW_BROWSER_CHANNEL==="chrome" ? {channel:"chrome"} : {}),
});
const context=await browser.newContext({viewport:{width:1280,height:900},locale:"en-US"});
const page=await context.newPage();
try {
 await page.goto(origin.origin+"/wp-login.php",{waitUntil:"domcontentloaded",timeout:60000});
 if(await page.locator("#user_login").count()){
  await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
  await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
  const text=await page.locator("#loginform").innerText();
  const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
  if(m) {
   const a=Number(m[1]),b=Number(m[3]);
   const answer=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
   const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
   assert(await field.count(),"Challenge field missing");
   await field.fill(String(answer));
  }
  await page.locator("#wp-submit").click({noWaitAfter:true,timeout:40000});
  await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
 }
 const response=await page.goto(origin.origin+"/wp-admin/site-health.php?tab=debug",{waitUntil:"domcontentloaded",timeout:60000});
 assert(response&&response.status()===200,"Site Health non-200");
 assert(new URL(page.url()).origin===origin.origin,"Origin changed");
 assert(await page.locator("#adminmenu").count(),"Not authenticated as administrator");
 try { await page.locator(".health-check-accordion-trigger").first().waitFor({state:"attached",timeout:12000}); } catch {}
 const report=await page.evaluate(()=>{
  const rows=[];
  for(const tr of document.querySelectorAll("tr")) {
   const cells=Array.from(tr.querySelectorAll("td,th"));
   if(cells.length<2)continue;
   const key=(cells[0].textContent||"").trim().replace(/\s+/g," ");
   const value=(cells[1].textContent||"").trim().replace(/\s+/g," ");
   if(key.length<2||key.length>90||value.length>240)continue;
   rows.push({key,value});
  }
  const rules={
   PHP_VERSION:/^(PHP version|Phiên bản PHP)$/i,
   PHP_MEMORY_LIMIT:/^(PHP memory limit|Giới hạn bộ nhớ PHP)$/i,
   PHP_TIME_LIMIT:/^(PHP time limit|Giới hạn thời gian PHP)$/i,
   PHP_MAX_INPUT:/^(PHP max input variables|Số biến đầu vào PHP tối đa)$/i,
   PHP_UPLOAD_LIMIT:/^(Upload max filesize|Kích thước tối đa của tập tin tải lên)$/i,
   PHP_POST_LIMIT:/^(PHP post max size|Kích thước tối đa của bài gửi PHP)$/i,
   PHP_SAPI:/^(PHP SAPI|PHP SAPI)$/i,
   SERVER_ARCH:/^(Server architecture|Kiến trúc máy chủ)$/i,
   SERVER_SOFTWARE:/^(Web server|Máy chủ web)$/i,
   WORDPRESS_MEMORY:/^(WordPress memory limit|Giới hạn bộ nhớ WordPress)$/i,
   MAX_MEMORY:/^(WordPress max memory limit|Giới hạn bộ nhớ WordPress tối đa)$/i,
  };
  const safe={};
  for(const [field,re] of Object.entries(rules)){
   const match=rows.find(x=>re.test(x.key));
   if(!match)continue;
   const value=match.value;
   // Allow only system-version/memory numerics, no paths, emails, URLs or secrets.
   if(value.length<=85&&!/[\\@=]/.test(value)&&!value.includes("://")&&/^[\p{L}\p{N}\s.,()_:+-]+$/u.test(value))
     safe[field]=value;
  }
  // Directory sizes are sanitized numeric WordPress Site Health values, not
  // filesystem capacity. Never print directory locations, server paths, URLs
  // or unvalidated values. A missing free-space field is NOT zero free space.
  const diskRules={
   WP_DIRECTORY_SIZE:/^(?:WordPress directory size|Kích thước thư mục WordPress|Dung lượng thư mục WordPress)$/i,
   WP_UPLOADS_SIZE:/^(?:Uploads directory size|Kích thước thư mục tải lên|Dung lượng thư mục tải lên)$/i,
   WP_PLUGINS_SIZE:/^(?:Plugins directory size|Kích thước thư mục plugin|Dung lượng thư mục plugin)$/i,
   WP_THEMES_SIZE:/^(?:Themes directory size|Kích thước thư mục giao diện|Dung lượng thư mục giao diện)$/i,
   WP_DATABASE_SIZE:/^(?:Database size|Kích thước cơ sở dữ liệu|Dung lượng cơ sở dữ liệu)$/i,
   WP_INSTALLATION_SIZE:/^(?:Total installation size|Tổng kích thước cài đặt|Tổng dung lượng cài đặt)$/i,
   DISK_AVAILABLE:/^(?:Available disk space|Free disk space|Dung lượng đĩa còn trống|Dung lượng ổ đĩa khả dụng)$/i,
   DISK_TOTAL:/^(?:Total disk space|Dung lượng đĩa tổng cộng|Tổng dung lượng ổ đĩa)$/i,
  };
  const diskValues={};
  for(const [field,re] of Object.entries(diskRules)){
   const match=rows.find(x=>re.test(x.key));
   if(!match)continue;
   const v=match.value.trim();
   if(v.length<=40&&/^[0-9][0-9., ]*\s*(?:bytes?|[KMGT]i?B|[KMGT]B|B)$/i.test(v)){
    diskValues[field]=v;
   }
  }
  return {rowsExamined:rows.length,values:safe,diskSizes:diskValues,
    diskCapacityReported:!!(diskValues.DISK_AVAILABLE&&diskValues.DISK_TOTAL),
    siteHealthUiPresent:!!document.querySelector(".health-check-accordion-trigger")};
 });
 console.log("PSE_HOST_SITE_HEALTH="+JSON.stringify(report));
 // Read the existing capability-protected RAG diagnostics. Derive ONLY
 // aggregate cron counts/health flags and never print the administrator HTML,
 // post titles, source identities, model settings, or provider credentials.
 const ragResponse=await page.goto(origin.origin+"/wp-admin/tools.php?page=pse-rag",{
  waitUntil:"domcontentloaded",timeout:60000
 });
 assert(ragResponse?.status()===200,"Authenticated PSE RAG admin health not accessible");
 assert(new URL(page.url()).origin===origin.origin);
 const cron=await page.evaluate(()=>{
  const text=document.querySelector(".wrap")?.innerText||"";
  const expected=text.includes("PSE RAG — Local Knowledge Search")
    && text.includes("Theo dõi đồng bộ tự động");
  const m=text.match(/Tác vụ chờ:\s*(\d+)\s*\(bài viết\s*(\d+),\s*biên dịch\s*(\d+),\s*theo lô\s*(\d+)\)/iu);
  const overdue=text.match(/(\d+)\s+tác vụ đã quá hạn trên 5 phút/iu);
  const last=text.match(/Lần xử lý gần nhất:\s*[^\n]*?—\s*(Thành công|Thất bại)\s*—\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2})/iu);
  const queue=m?[Number(m[1]),Number(m[2]),Number(m[3]),Number(m[4])]:null;
  return {
   adminDiagnosticsPresent:expected,
   queueAvailable:!!queue,
   queueTotal:queue?.[0]??null,
   pendingSync:queue?.[1]??null,
   pendingPublish:queue?.[2]??null,
   pendingBuild:queue?.[3]??null,
   consistentQueue:!!queue&&queue[0]===queue[1]+queue[2]+queue[3],
   cronDisabled:text.includes("DISABLE_WP_CRON đang bật"),
   overdueCount:overdue?Number(overdue[1]):0,
   latestOperationType:last?((last[0].match(/Đồng bộ bài viết|Biên dịch chỉ mục|Xây dựng theo lô|Lên lịch WP-Cron|Tác vụ RAG/u)||[])[0]||"UNKNOWN"):"UNAVAILABLE",
   indexerWarning:text.includes("Có lỗi đồng bộ chưa được xác nhận phục hồi."),
   errorTypeMentioned:text.includes("Lỗi chưa phục hồi:"),
   latestOperationOutcome:last?(last[1]==="Thành công"?"SUCCESS":"FAILURE"):"UNAVAILABLE",
   latestOperationAt:last?last[2]:null,
  };
 });
 assert(cron.adminDiagnosticsPresent&&cron.queueAvailable&&cron.consistentQueue,
   "Private RAG cron diagnostic UI changed or returned inconsistent counts");
 console.log("PSE_RAG_CRON_LIVE_READONLY="+JSON.stringify(cron));
 console.log("PSE_HOST_AUDIT_WP=PASS read_only=true no_record_write=true");
} finally {await context.close();await browser.close();}
