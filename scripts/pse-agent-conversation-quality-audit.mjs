/**
 * One-off encrypted, read-only PSE Agent historical Q&A audit.
 * Never log raw questions, answers, session UUIDs, cookies, or credentials.
 * Report sealed to analyst's ephemeral RSA3072 public key using AES256-GCM.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomBytes, createCipheriv, publicEncrypt, constants } from "node:crypto";
import { gzipSync } from "node:zlib";

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEArClw6G3r0YjiB49uiQRX
DYp4/UOkkR+ihh2kB3F72jz5+DpYJgLxvYydJWh4TXplquQiRxA/Y1/CRnosk3a2
dec1OVvoKBTe0H+P4EL9PrTVmOsY5jVMFj0d0olRMX85e6HaQUpg92/Hf8V2fy+8
BfIE5YpVIZms0irAM7rqnCiMOrnbH2YrbwDF267VDyva8I4USzzKiseRSjnPBS71
kU81a98SpZflrTFSie8IygJQX75z6p1KpQ0rAfGlt65/gtcuIvB4MsTnOLEB+ZRo
SjEDQtdTM5dZj0mGXy9iVn5wIbJxpqIjU1fZgxcZ8GUbqYS4QvO4LCsiX7Kxyi9Z
wDL50OK19jXQrGSNMkHIDmckg4/mLQMwRzSaFUQm5/ZOLKT1NpwFZO/96t3WnFrN
VT/8PmAeqvY6yZrQjuTilSzRPSbY6I9GlAWDi6E1Cd/nkk5H4IlmSsBXjdwYpSHp
LbkbAMwSTZaXNt8ONrUFUtFWPkHjplzm2ieHx4P7LLVzAgMBAAE=
-----END PUBLIC KEY-----`;
const kv = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const m = line.trim().match(/^(?:export\s+)?(WC_URL)\s*=\s*(.*)$/);
  if (m) kv[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const wp = new URL(kv.WC_URL || "");
assert.equal(wp.protocol, "https:");
assert(["admin.pse.vn", "admin-pse.webnvn.com"].includes(wp.hostname));
assert(["", "/"].includes(wp.pathname) && !wp.username && !wp.password && !wp.hash && !wp.search);
assert(process.env.WP_ADMIN_USERNAME && process.env.WP_ADMIN_PASSWORD, "Missing administrator permissions");

const MAX_LIST_PAGES = 25; // Max 500 sessions, all dates from newest to oldest.
const MAX_SESSIONS = 400;
const MAX_DETAIL_PAGES = 8; // Max 800 messages/session.
const MAX_PAIRS = 2000;
const SOURCE_PAGE = "/wp-admin/tools.php?page=pse-agent-conversations";
const start = Date.now();
const lower = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

function classify(q, a) {
  const nq = lower(q), na = lower(a), rules = [];
  const add = (id, severity) => rules.push({ id, severity });
  if (!a.trim()) add("MISSING_ASSISTANT_REPLY", "high");
  if (a.trim() && a.trim().length < 16 && !/^(xin chao|chao|hi|hello|cam on)/i.test(na)) add("TOO_SHORT", "medium");
  if (/(khong the ket noi|khong the tra cuu|khong the xu ly|khong the tong hop|da xay ra loi|loi ket noi|backend|internal server error|api key|rate.limit|quota exceeded|quota_exceeded|server error)/i.test(na)) add("UNAVAILABLE_OR_ERROR_TEXT", "high");
  if (/(chua the tong hop|chua the tra cuu|chua co du lieu|khong tim thay du lieu)/i.test(na) &&
      /(pse|bao cao|san pham|co dong|thanh lap|lien he|so dt)/i.test(nq)) add("PUBLIC_FACT_NOT_RETRIEVED", "high");
  if (/\[(table|tablepress)\s+id\s*=/i.test(a) || /\[\/?(?:vc_row|tablepress|table)\b/i.test(a)) add("RAW_CMS_SHORTCODE", "high");
  if (/\b(?:example\.com|localhost|127\.0\.0\.1|test\.invalid)\b/i.test(a)) add("PLACEHOLDER_URL", "high");
  if (/\b(?:blue sea|xuongmunonbaohiem|esc\.vn|esc agent)\b/i.test(na)) add("WRONG_TENANT", "high");
  if (/(khong ho tro lap trinh|khong ho tro viet.*ma nguon)/i.test(na)
    && !/(lap trinh|code|python|javascript|api|source|php)/i.test(nq)) add("IRRELEVANT_PROGRAMMING_REFUSAL", "high");
  if (/(bao cao tai chinh|bctc)/i.test(nq) && /2026/.test(nq) && /(q1[\/\s-]*2020|nam 2020|quy 1 nam 2020)/i.test(na))
    add("REPORT_WRONG_YEAR_2020", "high");
  if (/(ln(ttps?| truoc thue)|loi nhuan truoc thue|lai truoc thue)/i.test(nq) &&
      /(9t|9 thang|luy ke)/i.test(nq) && /2025/.test(nq) && /\b\d/.test(a) &&
      !/21[.,\s]?766[.,\s]?639[.,\s]?761/.test(a)) add("2025_9M_PBT_MISMATCH", "medium");
  if (/(ln(ttps?| truoc thue)|loi nhuan truoc thue|lai truoc thue)/i.test(nq) &&
      /(9t|9 thang|luy ke)/i.test(nq) && /2026/.test(nq) && /\b\d/.test(a) &&
      !/21[.,\s]?439[.,\s]?803[.,\s]?865/.test(a)) add("2026_9M_PBT_MISMATCH", "medium");
  if (/(moi nhat|gan day nhat|vua cong bo)/i.test(nq) && /(tin tuc|co dong|bao cao|san pham|tai lieu)/i.test(nq)) {
    if (a.length > 55 && !/https?:\/\/|\]\(\/|\/20\d{6}/.test(a)) add("LATEST_MISSING_PUBLIC_SOURCE_LINK", "medium");
    if (/2020|2021/.test(a) && !/2025|2026/.test(a)) add("LATEST_ONLY_OLD_YEARS", "high");
  }
  if (/thanh lap bao nhieu nam|thanh lap tu nam nao|pse.*thanh lap/.test(nq)
    && !/(19\d{2}|20\d{2}|\d+\s*nam)/.test(na) && !/hoi dong|dia chi/.test(nq))
    add("FOUNDED_YEAR_NOT_ANSWERED", "medium");
  if (/so dien thoai|so dt|hotline|lien he/.test(nq) &&
    /(khong co thong tin|khong the|chua co)/.test(na)) add("CONTACT_NOT_ANSWERED", "medium");
  if (q.trim() && a.trim() === q.trim()) add("EXACT_ECHO", "medium");
  return rules;
}
const browser = await chromium.launch({ headless:true, channel:"chrome" });
const page = await browser.newPage({ viewport:{width:1440,height:900},locale:"vi-VN" });
const report={
  audit_date: new Date().toISOString(),
  site:"PSE WordPress protected conversation audit screen",
  sampling:"All displayed conversation sessions oldest and newest across paginated list up to caps",
  constraints:{MAX_LIST_PAGES,MAX_SESSIONS,MAX_DETAIL_PAGES,MAX_PAIRS},
  sessions:[], pairs:[], session_failures:[],
  totals:{session_pages:0,sessions_listed:0,sessions_processed:0,history_rows:0,questions:0,
          missing_reply:0,flagged:0,session_with_more_history:0,truncated:false},
};
function seal() {
  const bytes = gzipSync(Buffer.from(JSON.stringify(report),"utf8"), {level:9});
  const key=randomBytes(32), iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",key,iv);
  const ct=Buffer.concat([cipher.update(bytes),cipher.final()]);
  const wrapped=publicEncrypt({key:PUBLIC_KEY,oaepHash:"sha256",padding:constants.RSA_PKCS1_OAEP_PADDING},key);
  const envelope={v:1,alg:"RSA-OAEP-SHA256+AES-256-GCM+GZIP",key:wrapped.toString("base64"),
    iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),ct:ct.toString("base64")};
  const b64=Buffer.from(JSON.stringify(envelope)).toString("base64");
  const chunks=b64.match(/.{1,3200}/g) || [];
  console.log("PSE_HISTORY_AUDIT_SEALED_CHUNKS="+chunks.length);
  for (let i=0;i<chunks.length;i++) console.log("PSE_HISTORY_AUDIT_CHUNK_"+String(i).padStart(4,"0")+"="+chunks[i]);
  console.log("PSE_HISTORY_AUDIT_SUMMARY="+JSON.stringify({
    ...report.totals, elapsed_s:Math.round((Date.now()-start)/1000),
    encrypted_bytes:bytes.length, no_raw_messages_logged:true, read_only:true
  }));
}
try {
  await page.goto(wp.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  if (await page.locator("#user_login").count()) {
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const text=await page.locator("#loginform").innerText();
    const m=text.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/i) ||
      text.match(/(\d+)\s*([+\-x×*])\s*(\d+)/i);
    if (m) {
      const a=+m[1],b=+m[3],v=({"+":a+b,"-":a-b,"x":a*b,"×":a*b,"*":a*b})[m[2]];
      const input=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      assert(await input.count(),"CAPTCHA_FIELD_MISSING");
      await input.fill(String(v));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:90000});
    await page.waitForFunction(() => !!document.querySelector("#adminmenu") &&
      !document.querySelector("#loginform"),null,{timeout:45000});
  }
  // PSE authenticated audit page is GET-only. No delete/clear buttons are used.
  const identifiers=[];
  for(let pg=1;pg<=MAX_LIST_PAGES;pg++){
    const u=wp.origin+SOURCE_PAGE+(pg===1?"":"&paged="+pg);
    const response=await page.goto(u,{waitUntil:"domcontentloaded",timeout:50000});
    assert(response?.status()===200 && !page.url().includes("wp-login"),"AUDIT_ADMIN_PAGE_DENIED");
    assert.equal((await page.locator(".wrap h1").first().innerText()).trim(),"Hội thoại AI PSE");
    const ids=await page.evaluate(() => [...document.querySelectorAll(".wrap table.widefat tbody tr")].map(row => {
      const link=[...row.querySelectorAll("a")].find(x=>x.textContent.trim()==="Xem hội thoại");
      if(!link) return null;
      const params=new URL(link.href).searchParams;
      const id=params.get("session");
      return /^[a-f0-9-]{36}$/i.test(id||"")?id:null;
    }).filter(Boolean));
    report.totals.session_pages++;
    for(const id of ids) if(!identifiers.includes(id)) identifiers.push(id);
    if(ids.length<20) break;
    if(pg===MAX_LIST_PAGES) report.totals.truncated=true;
  }
  report.totals.sessions_listed=identifiers.length;
  for (const session of identifiers.slice(0,MAX_SESSIONS)) {
    if(report.pairs.length>=MAX_PAIRS){report.totals.truncated=true;break;}
    const pages=[];
    try {
      for(let p=1;p<=MAX_DETAIL_PAGES;p++){
        const response=await page.goto(wp.origin+SOURCE_PAGE+
          "&session="+encodeURIComponent(session)+(p>1?"&turn_page="+p:""),
          {waitUntil:"domcontentloaded",timeout:50000});
        if(response?.status()!==200 || page.url().includes("wp-login"))
          throw new Error("SESSION_PAGE_DENIED");
        const part=await page.evaluate(() => ({
          rows:[...document.querySelectorAll(".wrap > div")].map(node=>{
            const who=node.querySelector(":scope > strong")?.textContent?.trim()||"";
            const body=node.querySelector(':scope > div[style*="white-space"]')?.innerText||"";
            if(!["Khách hỏi","Trợ lý trả lời"].includes(who))return null;
            const times=node.textContent?.slice(0,100).match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
            return {kind:who==="Khách hỏi"?"user":"bot",text:body,time:times?.[0]||""};
          }).filter(Boolean),
          has_older:[...document.querySelectorAll(".wrap a")].some(x=>x.textContent.trim()==="Cũ hơn"),
        }));
        pages.push(part.rows);
        if(!part.has_older)break;
        if(p===MAX_DETAIL_PAGES) report.totals.session_with_more_history++;
      }
      // Page 1 has newest 100 turns (in chronological DOM order).
      // Reverse pagination (not the order inside each page) for true chronology.
      const rows=pages.reverse().flat();
      report.totals.history_rows+=rows.length;
      let question=null,order=0;
      for(const item of rows) {
        if(item.kind==="user"){
          if(question) {
            const flags=classify(question.text,"");
            report.pairs.push({session:session.slice(0,8),order:order++,time:question.time,
              question:question.text,answer:"",flags});
            report.totals.questions++; report.totals.missing_reply++; report.totals.flagged++;
          }
          question=item;
        } else if(question){
          const flags=classify(question.text,item.text);
          report.pairs.push({session:session.slice(0,8),order:order++,time:question.time,
            question:question.text,answer:item.text,flags});
          report.totals.questions++;
          if(flags.length) report.totals.flagged++;
          question=null;
        }
        if(report.pairs.length>=MAX_PAIRS){report.totals.truncated=true;break;}
      }
      if(question&&report.pairs.length<MAX_PAIRS){
        const flags=classify(question.text,"");
        report.pairs.push({session:session.slice(0,8),order:order++,time:question.time,
          question:question.text,answer:"",flags});
        report.totals.questions++;report.totals.missing_reply++;report.totals.flagged++;
      }
      report.totals.sessions_processed++;
      report.sessions.push({session:session.slice(0,8),messages:rows.length,questions:order});
    } catch (e){
      report.session_failures.push({session:session.slice(0,8),error_type:e?.name||"Error"});
    }
  }
  if(identifiers.length>MAX_SESSIONS || report.session_failures.length ||
    report.totals.session_with_more_history) report.totals.truncated=true;
  console.log("PSE_HISTORY_AUDIT_READ_ONLY=PASS");
} catch(e){
  report.totals.truncated=true;
  report.fatal_error_type=e?.name||"Error";
  console.log("PSE_HISTORY_AUDIT_READ_ONLY=PARTIAL");
} finally {
  seal();
  await browser.close();
}
