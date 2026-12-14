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
const browser=await chromium.launch({headless:true});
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
   if(v.length<=40&&/^[0-9][0-9., ]*\\s*(?:bytes?|[KMGT]i?B|[KMGT]B|B)$/i.test(v)){
    diskValues[field]=v;
   }
  }
  return {rowsExamined:rows.length,values:safe,diskSizes:diskValues,
    diskCapacityReported:!!(diskValues.DISK_AVAILABLE&&diskValues.DISK_TOTAL),
    siteHealthUiPresent:!!document.querySelector(".health-check-accordion-trigger")};
 });
 console.log("PSE_HOST_SITE_HEALTH="+JSON.stringify(report));
 console.log("PSE_HOST_AUDIT_WP=PASS read_only=true no_record_write=true");
} finally {await context.close();await browser.close();}
