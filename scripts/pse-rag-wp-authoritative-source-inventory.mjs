/** PSE RG2-001 published WordPress IDs; read-only authoritative CMS snapshot.
 * No post edits, no index rebuild, no screenshots, no raw body or secrets in logs.
 * The snapshot is a transient runner-local file for a separate FTPS comparison.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

const env={};
for (const line of String(process.env.ENV_FILE||"").split(/\r?\n/)) {
  const m=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if (m) env[m[1]]=m[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(!origin.username&&!origin.password&&!origin.port&&!origin.search&&!origin.hash&&origin.pathname==="/");
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({
  headless:true,
  ...(process.env.PSE_RAG_PW_BROWSER_CHANNEL==="chrome" ? {channel:"chrome"} : {}),
});
const page=await browser.newPage({locale:"vi-VN",viewport:{width:1280,height:900}});
const records={}, modes={}, expected={};
const deadline=Date.now()+8*60*1000;

const login=async()=>{
  const res=await page.goto(origin.origin+"/wp-admin/",{waitUntil:"domcontentloaded",timeout:65000});
  assert(res&&res.status()<400,"WordPress admin unavailable");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const form=await page.locator("#loginform").innerText();
    const m=form.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)||form.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){
      const a=Number(m[1]),b=Number(m[3]), n=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const inp=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      assert(await inp.count(),"Unrecognized WP login challenge");
      await inp.fill(String(n));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:35000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")&&!document.querySelector("#loginform"),null,{timeout:60000});
  }
  assert(new URL(page.url()).pathname.startsWith("/wp-admin/"),"No authenticated admin route");
  assert.equal(await page.locator("#loginform").count(),0,"Login form still visible");
};
const adminSnapshot=async type=>{
  const target=origin.origin+"/wp-admin/edit.php?post_type="+type+"&post_status=publish";
  const res=await page.goto(target,{waitUntil:"domcontentloaded",timeout:65000});
  assert(res&&res.status()===200,"Admin list unavailable: "+type);
  assert(new URL(page.url()).origin===origin.origin);
  assert(!page.url().includes("wp-login.php"));
  assert(await page.locator("#posts-filter").count(),"Published posts list unavailable or forbidden: "+type);
  assert(await page.locator("#the-list").count(),"WordPress post table missing: "+type);
  return await page.evaluate(()=>{
    const text=s=>(s||"").replace(/[^\d]/g,"");
    const last=[...document.querySelectorAll(".tablenav-pages .total-pages")].map(x=>Number(text(x.textContent))).filter(Number.isFinite);
    const count=[...document.querySelectorAll(".subsubsub .publish .count")].map(x=>Number(text(x.textContent))).filter(Number.isFinite);
    const rows=[...document.querySelectorAll("#the-list tr[id^='post-']")].map(x=>Number(x.id.replace(/^post-/,""))).filter(Number.isSafeInteger);
    return {pages:last[0]||1,published:count[0]??null,rows};
  });
};
try{
  await login();
  const nonce=await page.evaluate(async()=>{
    const response=await fetch("/wp-admin/admin-ajax.php?action=rest-nonce",{credentials:"same-origin",cache:"no-store"});
    const value=(await response.text()).trim();
    return response.ok&&/^[a-z0-9]{6,20}$/i.test(value)?value:null;
  });
  assert(nonce,"Authenticated WP REST nonce unavailable");
  for (const source of [
    {type:"post",paths:["posts"]},
    {type:"page",paths:["pages"]},
    {type:"product",paths:["product","products"]},
  ]){
    // Prefer bounded authenticated REST for source IDs. It has already been
    // reconciled to the separate SQL-backed admin audit. Avoid a slow WP
    // list view for 877 records when REST itself is complete and authorized.
    const seen=new Set();
    let restComplete=false;
    let apiStatus=0;
    for(const route of source.paths){
      const all=[];
      let total=null,completed=false;
      for(let n=1;n<=300;n++){
        assert(Date.now()<deadline,"Source read budget exceeded; no partial PASS");
        const url=origin.origin+"/wp-json/wp/v2/"+route+
          "?context=edit&status=publish&per_page=100&page="+n+
          "&_fields=id,status,type";
        let res;
        try {
          res=await page.request.get(url,{headers:{"X-WP-Nonce":nonce,"Accept":"application/json"},
            timeout:30000,failOnStatusCode:false});
        }catch{apiStatus=0;break;}
        apiStatus=res.status();
        if(apiStatus!==200)break;
        const rows=await res.json();
        if(!Array.isArray(rows))break;
        const declared=Number(res.headers()["x-wp-total"]||0);
        const pages=Number(res.headers()["x-wp-totalpages"]||0);
        if(n===1){
          total=declared;
          if(!Number.isInteger(total)||total<0||pages<1||pages>300)
            throw Error("REST inventory count outside bounded range for "+source.type);
        }
        for(const r of rows){
          if(!Number.isSafeInteger(r.id)||r.id<=0||r.status!=="publish")
            throw Error("Unexpected REST source row for "+source.type);
          all.push(r.id);
        }
        if(n>=pages){completed=true;break;}
      }
      if(completed&&all.length===total&&new Set(all).size===all.length){
        for(const id of all)seen.add(id);
        expected[source.type]=total;
        modes[source.type]="REST";
        restComplete=true;
        break;
      }
    }
    if(!restComplete){
      const admin=await adminSnapshot(source.type);
      assert(admin.pages>0&&admin.pages<=400,
        "Unbounded published admin pagination: "+source.type);
      // Product CPT commonly disables wp/v2 listing. Use authenticated
      // WordPress post-list table IDs rather than an unproven public API.
      for(const id of admin.rows)seen.add(id);
      for(let n=2;n<=admin.pages;n++){
        assert(Date.now()<deadline,"Admin fallback budget exceeded; no partial PASS");
        const res=await page.goto(origin.origin+"/wp-admin/edit.php?post_type="+source.type+
            "&post_status=publish&paged="+n,{waitUntil:"domcontentloaded",timeout:45000});
        assert(res&&res.status()===200,"Admin fallback HTTP error");
        assert(!page.url().includes("wp-login.php"));
        const ids=await page.locator("#the-list tr[id^='post-']").evaluateAll(nodes=>
          nodes.map(e=>Number(e.id.replace(/^post-/,""))).filter(Number.isSafeInteger));
        for(const id of ids)seen.add(id);
      }
      modes[source.type]="ADMIN_HTML";
      expected[source.type]=admin.published;
      assert(Number.isInteger(expected[source.type]),"WP admin publish count unavailable: "+source.type);
    }
    if(seen.size!==expected[source.type]){
      throw Error("WP source count mismatch type="+source.type+
        " expected="+expected[source.type]+" observed="+seen.size+
        " mode="+modes[source.type]);
    }
    records[source.type]=[...seen].sort((a,b)=>a-b);
    console.log("RG2_WP_AUTH_SOURCE_TYPE="+source.type+" mode="+modes[source.type]+
      " published="+seen.size+" REST_probe_http="+apiStatus);
  }
  const total=Object.values(records).reduce((n,rows)=>n+rows.length,0);
  assert(total>0&&total<100000,"Invalid total WordPress source count");
  const intersection=new Set();
  for(const [type,ids] of Object.entries(records))
    for(const id of ids){
      assert(!intersection.has(id),"Published ID duplicated across CPTs");
      intersection.add(id);
    }
  // An independent, content-aware published REST pass, bounded to 50 rows
  // per HTTP request. ACF absence in REST is "unexposed", NOT missing ACF.
  const detail={}, coverage={};
  for (const type of ["post","page","product"]) {
    const route=type==="post"?"posts":type==="page"?"pages":"product";
    const expectedIds=new Set(records[type]);
    const observed=new Set();
    const items={};
    const pages=Math.ceil(expectedIds.size/50);
    assert(pages<=200,"Full content inventory would exceed bounded REST pagination");
    for(let n=1;n<=pages;n++){
      assert(Date.now()<deadline,"Content-aware WordPress inventory exceeded time budget");
      const u=origin.origin+"/wp-json/wp/v2/"+route+
        "?context=edit&status=publish&per_page=50&page="+n+
        "&_fields=id,status,content,excerpt,acf,meta";
      const response=await page.request.get(u,{timeout:35000,failOnStatusCode:false,
        headers:{"Accept":"application/json","X-WP-Nonce":nonce}});
      assert(response.status()===200,"Published detail REST HTTP "+response.status()+" type="+type);
      const list=await response.json();
      assert(Array.isArray(list),"WP source details are not a list");
      for(const post of list){
        assert(Number.isSafeInteger(post.id)&&post.status==="publish"&&expectedIds.has(post.id),
          "Authorized details not in published source ID snapshot");
        assert(!observed.has(post.id),"Duplicate published detail ID");
        observed.add(post.id);
        const textSource=v=>typeof v==="string"?v:
          (v&&typeof v==="object"?(v.raw||v.rendered||""):"");
        const content=textSource(post.content);
        const excerpt=textSource(post.excerpt);
        const acf=post.acf&&typeof post.acf==="object"?post.acf:{};
        const meta=post.meta&&typeof post.meta==="object"?post.meta:{};
        const langFromAcf=Object.hasOwn(acf,"product_lang");
        const langFromMeta=Object.hasOwn(meta,"product_lang");
        const rawLang=langFromAcf?acf.product_lang:(langFromMeta?meta.product_lang:null);
        const lang=typeof rawLang==="string"?rawLang.trim().toLowerCase():"";
        const joined=[content,excerpt,JSON.stringify(acf)].join(" ");
        // ACF/excerpt mentions are candidates, not proof that a PDF link
        // appears in the rendered published post body. Keep provenance so
        // source-to-index parity does not silently conflate these surfaces.
        const documentSources={};
        for(const [location,field] of [["content",content],["excerpt",excerpt],["acf",JSON.stringify(acf)]]){
          const candidates=[...field.matchAll(/(?:https?:\/\/[^\s"'<>]{0,180})?\/wp-content\/uploads\/[^\s"'<>]{1,300}\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|txt)(?:\?[^"'<>\s]{0,80})?/gi)]
            .map(m=>m[0]).filter(x=>x.length<420);
          for(const candidate of candidates){
            let url="";
            try{url=new URL(candidate,origin.origin).pathname;}catch{continue;}
            if(!url.startsWith("/wp-content/uploads/"))continue;
            const arr=documentSources[url]??=[];
            if(!arr.includes(location))arr.push(location);
          }
        }
        const linked=Object.keys(documentSources);
        const simple=content.replace(/<[^>]{0,1200}>/g," ")
          .replace(/\[[^\]]{0,1200}\]/g," ").replace(/&[a-z0-9#]+;/gi," ").trim();
        items[post.id]={
          lang_exposed:langFromAcf||langFromMeta,
          lang:lang==="vi"||lang==="en"?lang:(lang===""?"": "invalid"),
          has_plain_text:simple.length>0,
          has_public_links:linked.length>0,
          linked_document_urls:linked.slice(0,256),
          linked_document_sources:Object.fromEntries(linked.slice(0,256)
            .map(url=>[url,documentSources[url]])),
          table_shortcode:/\[\s*table\s+[^\]]{0,250}\bid\s*=/i.test(joined),
        };
        // Original owner HTML vs the PHP importer candidate scanner. Compare
        // ONLY canonical URL identities; never print article text, paths or URLs.
        // These eight verified published owners still lack PDF chunks after an
        // older source-status attempt. This is diagnostic, not an index PASS.
        const pdfGapOwners=new Set([82410,82428,82529,82548,82560,82562,82564,82777]);
        if(pdfGapOwners.has(post.id)){
          const importerPaths=new Set();
          const allCandidatePaths=new Set();
          const rejectedHostPaths=new Set();
          const htmlDecoded=content.replace(/&amp;|&#0*38;|&#x0*26;/gi,"&");
          for(const match of htmlDecoded.matchAll(/(?:https?:\/\/|\/)[^\s"'<>]+/giu)){
            const candidate=match[0].replace(/[.,);]+$/g,"");
            try{
              const target=new URL(candidate,origin.origin);
              const originalPath=decodeURIComponent(target.pathname);
              // Astro's same-origin /api/files proxy serves the very same
              // WordPress upload, not a separate copy or foreign document.
              // Mirror the exact reviewed PHP importer allowlist.
              const canonicalPath=originalPath.startsWith("/api/files/wp-content/uploads/")
                ?originalPath.slice("/api/files".length):originalPath;
              if(!/\.pdf$/i.test(canonicalPath))continue;
              allCandidatePaths.add(canonicalPath);
              if(["pse.vn","www.pse.vn","admin.pse.vn","admin-pse.webnvn.com"].includes(target.hostname)){
                importerPaths.add(canonicalPath);
              }else{
                rejectedHostPaths.add(canonicalPath);
              }
            }catch{}
          }
          const contentPdfPaths=linked.filter(url=>
            /\.pdf$/i.test(url)&&documentSources[url].includes("content"));
          let matching=0,encoded=0,unrestricted=0,rejectedHost=0;
          for(const path of contentPdfPaths){
            try{
              const canonical=decodeURIComponent(path);
              if(importerPaths.has(canonical))matching++;
              if(allCandidatePaths.has(canonical))unrestricted++;
              if(rejectedHostPaths.has(canonical))rejectedHost++;
              if(/%[0-9a-f]{2}/i.test(path))encoded++;
            }catch{}
          }
          if ([82410,82548,82777].includes(post.id)) {
            assert(contentPdfPaths.length===1 && matching===1 &&
              rejectedHost===0 && encoded===0,
              "RG2-001 authoritative public file proxy must map to local PDF exactly once");
            console.log("RG2_001_PUBLIC_PDF_PROXY_CANONICAL=PASS owner="+post.id+
              " authorized_source=1 local_upload_identity=1");
          }
          console.log("RG2_001_EXACT_OWNER_PHP_LINK_SCANNER="+JSON.stringify({
            owner:post.id,content_pdf_links:contentPdfPaths.length,
            importer_candidate_match:matching,
            importer_candidate_gap:contentPdfPaths.length-matching,
            unrestricted_candidate_match:unrestricted,
            host_rejected_candidate_match:rejectedHost,
            candidate_missing_even_without_host_check:contentPdfPaths.length-unrestricted,
            encoded_paths:encoded,read_only:true
          }));
        }
      }
    }
    assert(observed.size===expectedIds.size,"Missing content details despite full published ID enumeration: "+type);
    detail[type]=items;
    const values=Object.values(items);
    coverage[type]={
      known_lang:values.filter(x=>x.lang_exposed).length,
      rest_lang_unexposed:values.filter(x=>!x.lang_exposed).length,
      vi:values.filter(x=>x.lang==="vi").length,
      en:values.filter(x=>x.lang==="en").length,
      empty_lang_when_exposed:values.filter(x=>x.lang_exposed&&x.lang==="").length,
      invalid_lang_when_exposed:values.filter(x=>x.lang==="invalid").length,
      plain_text:values.filter(x=>x.has_plain_text).length,
      public_document_links:values.filter(x=>x.has_public_links).length,
      table_shortcode:values.filter(x=>x.table_shortcode).length,
    };
    console.log("RG2_WP_CONTENT_AUDIT "+type+" "+JSON.stringify(coverage[type]));
  }
  console.log("RG2_WP_CONTENT_DETAIL_COMPLETE=PASS ids="+total+" CMS_WRITES=0");
  // The regular REST ACF field is not the authoritative product_lang.
  // Read exact SQL-derived metadata only from the authenticated private
  // WordPress admin screen. This page does not mutate CMS or index state.
  const dbRows=[];
  let dbTotal=null,expectedPages=null;
  for(let n=1;n<=200;n++){
    assert(Date.now()<deadline,"Private source pagination exceeded read budget");
    const url=origin.origin+
      "/wp-admin/admin.php?page=pse-agent-knowledge-audit&rag_source_page="+n;
    const res=await page.goto(url,{waitUntil:"domcontentloaded",timeout:65000});
    assert(res?.status()===200 && !page.url().includes("wp-login.php"),
      "Private WordPress source audit not accessible");
    const dataText=await page.locator("#pse-rag-source-coverage-json").textContent({timeout:25000});
    const data=JSON.parse(dataText||"{}");
    assert(data.version===1 && data.page===n && Array.isArray(data.items),
      "Private source metadata schema mismatch");
    assert(Number.isInteger(data.total) && data.total===total,
      "Authoritative WordPress source totals changed during inventory");
    assert(Number.isInteger(data.pages)&&data.pages>0&&data.pages<=200,
      "Unbounded admin source pagination");
    if(dbTotal===null){dbTotal=data.total;expectedPages=data.pages;}
    else assert(dbTotal===data.total&&expectedPages===data.pages,"WordPress source inventory drift");
    assert(data.items.length<=100 && data.items.length>0,"Missing private source page data");
    for(const row of data.items){
      assert(Number.isSafeInteger(row.id)&&["post","page","product"].includes(row.type)
        &&["vi","en","missing","invalid"].includes(row.lang),
        "Unexpected private source record");
      dbRows.push(row);
    }
    if(n>=expectedPages)break;
  }
  assert(dbRows.length===total && new Set(dbRows.map(r=>r.id)).size===total,
    "Incomplete authenticated DB source snapshot");
  for(const kind of ["post","page","product"]){
    const fromDB=dbRows.filter(r=>r.type===kind).map(r=>r.id).sort((a,b)=>a-b);
    assert(JSON.stringify(fromDB)===JSON.stringify(records[kind]),
      "WordPress REST and authoritative DB identities differ: "+kind);
    const languages={};
    const statuses={};
    for(const row of dbRows.filter(r=>r.type===kind)){
      languages[row.lang]=(languages[row.lang]||0)+1;
      const state=row.state||"no_status_manifest";
      statuses[state]=(statuses[state]||0)+1;
    }
    console.log("RG2_WP_DB_AUTHORITATIVE_LANGUAGE "+kind+" "+JSON.stringify(languages));
    console.log("RG2_WP_DB_SOURCE_STATUS "+kind+" "+JSON.stringify(statuses));
  }
  console.log("RG2_WP_DB_SOURCE_READBACK=PASS published="+dbRows.length+
    " pages="+expectedPages+" CMS_WRITES=0 DB_WRITES=0");
  // Two sources may hit bounded PDF/attachment ingestion limits. Diagnose
  // their attached-media totals through authenticated read-only REST without
  // requesting or publishing binary media.
  for(const owner of dbRows.filter(x=>x.state==="document_limit_exceeded")){
    const route=origin.origin+"/wp-json/wp/v2/media?context=edit&parent="+owner.id+
      "&per_page=1&_fields=id";
    let status=0, attachments=null;
    try {
      const response=await page.request.get(route,{timeout:25000,failOnStatusCode:false,
        headers:{"Accept":"application/json","X-WP-Nonce":nonce}});
      status=response.status();
      if(status===200){
        attachments=Number(response.headers()["x-wp-total"]??"");
        assert(Number.isInteger(attachments)&&attachments>=0,"Invalid media total");
      }
    } catch(e) { if(/Invalid media total/.test(String(e))) throw e; }
    console.log("RG2_LIMITED_OWNER_MEDIA post_id="+owner.id+" rest_status="+status+
      " child_attachments="+(attachments===null?"unknown":attachments)+
      " public_refs="+Number(owner.document_links||0));
  }
  writeFileSync("pse-rag-auth-source-inventory.json",JSON.stringify({
    source:"wordpress-authenticated",complete:true,types:records,counts:expected,modes,details:detail,authoritative_db:dbRows,
  }),{mode:0o600});
  console.log("RG2_WP_AUTH_PUBLISHED_TOTAL="+total);
  console.log("RG2_WP_AUTH_COMPLETE=PASS no_CMS_writes=1 no_LLM_calls=1 types=3");
} finally {
  await page.close();
  await browser.close();
}
