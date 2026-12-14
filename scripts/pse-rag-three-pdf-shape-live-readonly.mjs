/** Read-only private WordPress diagnostic for three missed small PDF source links.
 * Only structural counters and ID are logged; no URLs, content or credentials.
 */
import {chromium} from "playwright";
import assert from "node:assert/strict";

const owners=[82410,82548,82777];
const config={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
  const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if(m)config[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(config.WC_URL||"");
assert(origin.protocol==="https:"&&["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(origin.pathname==="/"&&!origin.username&&!origin.password&&!origin.port&&!origin.search&&!origin.hash);
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({locale:"vi-VN",viewport:{width:1200,height:800}});
  const res=await page.goto(origin.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  assert(res?.status()<400);
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const txt=await page.locator("#loginform").innerText();
    const m=txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||txt.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){
      const value=m[2]==="+"?Number(m[1])+Number(m[3]):
        m[2]==="-"?Number(m[1])-Number(m[3]):Number(m[1])*Number(m[3]);
      const input=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      assert(await input.count());
      await input.fill(String(value));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:35000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
  }
  assert(new URL(page.url()).pathname.startsWith("/wp-admin/"));
  const nonce=await page.evaluate(async()=>{
    const r=await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin",cache:"no-store"});
    return r.ok?(await r.text()).trim():"";
  });
  assert(/^[a-z0-9]{6,20}$/i.test(nonce));
  let printed=0;
  for(const id of owners){
    const response=await page.request.get(origin.origin+"/wp-json/wp/v2/posts/"+id+
      "?context=edit&_fields=id,status,content,excerpt",{
        timeout:40000,headers:{"X-WP-Nonce":nonce,"Accept":"application/json"},
        failOnStatusCode:false
      });
    assert(response.status()===200,"Private REST post unavailable");
    const post=await response.json();
    assert(post.id===id&&post.status==="publish","Not a published authorized post");
    const c=post.content||{};
    const html=typeof c==="string"?c:String(c.raw||c.rendered||"");
    const unescapeHtml=html.replace(/&amp;|&#0*38;|&#x0*26;/gi,"&")
      .replace(/&quot;|&#0*34;|&#x0*22;/gi,'"')
      .replace(/&apos;|&#0*39;|&#x0*27;/gi,"'");
    const expected=[...html.matchAll(/(?:https?:\/\/[^\s"'<>]{0,180})?\/wp-content\/uploads\/[^\s"'<>]{1,300}\.pdf(?:\?[^\s"'<>]{0,80})?/giu)]
      .map(m=>m[0]).filter(x=>x.length<420);
    const expectedPaths=[...new Set(expected.map(x=>{
      try{return new URL(x,origin.origin).pathname;}catch{return "";}
    }).filter(x=>x.startsWith("/wp-content/uploads/")))];
    const tokens=[...unescapeHtml.matchAll(/(?:https?:\/\/|\/)[^\s"'<>]+/giu)]
      .map(m=>m[0].replace(/[.,);]+$/g,""));
    for(const target of expectedPaths){
      let rawToken=0,exactPath=0,queryContains=0,fragmentContains=0,
        parsedOtherOrigin=0,parseFailed=0,encodedPath=0,quotedOrSeparated=0;
      for(const t of tokens){
        let plain="";
        try{plain=decodeURIComponent(target);}catch{plain=target;}
        if(!t.includes(target)&&!t.includes(plain))continue;
        rawToken++;
        try{
          const u=new URL(t,origin.origin);
          const parsedPath=decodeURIComponent(u.pathname);
          if(parsedPath===plain)exactPath++;
          if(u.search.includes(target)||u.search.includes(plain))queryContains++;
          if(u.hash.includes(target)||u.hash.includes(plain))fragmentContains++;
          if(!["pse.vn","www.pse.vn","admin.pse.vn","admin-pse.webnvn.com"].includes(u.hostname))parsedOtherOrigin++;
          if(/%[0-9a-f]{2}/i.test(t))encodedPath++;
        }catch{parseFailed++;}
      }
      if(rawToken===0){
        const position=unescapeHtml.indexOf(target);
        if(position>=0){
          const around=unescapeHtml.slice(Math.max(0,position-18),position);
          quotedOrSeparated=/[\\&?=]/.test(around)?1:0;
        }
      }
      const suffixCodepoints=[...new Set(tokens.filter(t=>t.includes(target)).map(t=>
        [...t.slice(t.indexOf(target)+target.length, t.indexOf(target)+target.length+10)]
        .map(c=>c.codePointAt(0)).join(",")).filter(Boolean))].slice(0,6);
      const prefixPathCodes=[...new Set(tokens.filter(t=>t.includes(target)).map(t=>{
        try{const p=new URL(t,origin.origin).pathname;const at=p.indexOf(target);
          return at<0?"unmatched":"count="+at+";codes="+
            [...p.slice(0,at)].map(c=>c.codePointAt(0)).slice(0,12).join(",");
        }catch{return "invalid";}
      }))].slice(0,5);
      console.log("RG2_001_SMALL_PDF_LINK_SHAPE="+JSON.stringify({
        owner:id, expected_document_link:1,token_includes_path:rawToken,
        exact_parsed_path:exactPath,embedded_in_query:queryContains,
        embedded_in_fragment:fragmentContains,other_origin:parsedOtherOrigin,
        parse_error:parseFailed,encoded_path_token:encodedPath,
        has_quoted_or_query_prefix_hint:quotedOrSeparated,
        pdf_token_trailing_char_codes:suffixCodepoints,
        parsed_path_prefix_codes:prefixPathCodes,
        raw_content_available:typeof c.raw==="string",
        read_only:true,no_source_url_or_body:true
      }));
      printed++;
    }
  }
  assert(printed===3,"Must audit exactly three previously verified missing links");
  console.log("RG2_001_THREE_SMALL_PDF_SHAPE=OBSERVED source_count=3 CMS_WRITES=0");

  // Two published pages have no parent chunk. A rendered text signal alone
  // must not override the authoritative WP importer reason "empty_body".
  for(const id of [79300,80968]){
    const response=await page.request.get(origin.origin+"/wp-json/wp/v2/pages/"+id+
      "?context=edit&_fields=id,status,content,excerpt",{
        timeout:40000,headers:{"X-WP-Nonce":nonce,"Accept":"application/json"},
        failOnStatusCode:false
      });
    assert(response.status()===200,"Verified source page unavailable");
    const result=await response.json();
    assert(result.id===id&&result.status==="publish");
    const raw=String(result.content?.raw??"");
    const rendered=String(result.content?.rendered??"");
    const excerpt=String(result.excerpt?.raw??"");
    const decode=s=>s.replace(/&nbsp;|&#160;|&#x0*a0;/gi," ");
    const stripHtml=s=>decode(s).replace(/<(script|style|noscript)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi," ")
      .replace(/<[^>]*>/g," ").replace(/\\s+/g," ").trim();
    const shortcodeCount=(raw.match(/\\[[A-Za-z][^\\]\\r\\n]{0,240}\\]/g)||[]).length;
    const stripShortcodeHint=stripHtml(raw.replace(/\\[[A-Za-z][^\\]\\r\\n]{0,240}\\]/g," "));
    const rawText=stripHtml(raw+" "+excerpt);
    const renderedText=stripHtml(rendered);
    console.log("RG2_002_EMPTY_PAGE_SHAPE="+JSON.stringify({
      owner:id,published:true,raw_chars:raw.length,raw_text_chars:rawText.length,
      raw_without_shortcodes_chars:stripShortcodeHint.length,
      rendered_text_chars:renderedText.length,shortcode_tokens:shortcodeCount,
      has_table_shortcode:/\\[table\\b/i.test(raw),
      has_form_shortcode:/\\[(?:contact-form-7|wpforms)\\b/i.test(raw),
      contains_script_style:/<script\\b|<style\\b/i.test(raw),
      safe_read_only:true,no_page_text_logged:true
    }));
  }

}finally{
  await browser.close();
}
