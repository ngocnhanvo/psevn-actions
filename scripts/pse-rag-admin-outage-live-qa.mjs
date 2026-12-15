/**
 * RG2-055 final LIVE PSE provider-failure safety proof, admin-only.
 * Exercises already-published WordPress source lookup and fallback filters.
 * All actions are GET; no synthetic visitor chats, provider calls, index/CMS
 * changes or credentials in logs. Never force real model quota exhaustion.
 */
import {chromium} from "playwright";
import assert from "node:assert/strict";

const env={};
for(const line of String(process.env.ENV_FILE||"").split(/\r?\n/)){
  const match=line.trim().match(/^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/);
  if(match)env[match[1]]=match[2].trim().replace(/^["']|["']$/g,"");
}
const origin=new URL(env.WC_URL||"");
assert.equal(origin.protocol,"https:");
assert(["admin.pse.vn","admin-pse.webnvn.com"].includes(origin.hostname));
assert(origin.pathname==="/"&&!origin.username&&!origin.password&&!origin.search&&!origin.hash);
assert(process.env.WP_ADMIN_USERNAME&&process.env.WP_ADMIN_PASSWORD);
const browser=await chromium.launch({
  headless:true,
  ...(process.env.PSE_RAG_PW_BROWSER_CHANNEL==="chrome"?{channel:"chrome"}:{})
});
const page=await browser.newPage({locale:"vi-VN"});
try {
  const home=await page.goto(origin.origin+"/wp-admin/",{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert(home?.status()===200,"Admin entry not available");
  if(await page.locator("#user_login").count()){
    await page.locator("#user_login").fill(process.env.WP_ADMIN_USERNAME);
    await page.locator("#user_pass").fill(process.env.WP_ADMIN_PASSWORD);
    const form=await page.locator("#loginform").innerText();
    const m=form.match(/(\d+)\s*([+\-x×*])\s*(\d+)\s*(?:=|\?)/)
      ||form.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if(m){
      const a=Number(m[1]),b=Number(m[3]);
      const n=m[2]==="+"?a+b:m[2]==="-"?a-b:a*b;
      const input=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[name*="arith" i],#loginform input[type="number"]').first();
      assert(await input.count(),"Unrecognized login challenge");
      await input.fill(String(n));
    }
    await page.locator("#wp-submit").click({noWaitAfter:true,timeout:35000});
    await page.waitForFunction(()=>location.pathname.startsWith("/wp-admin/")
      && !document.querySelector("#loginform"),null,{timeout:60000});
  }
  assert(new URL(page.url()).pathname.startsWith("/wp-admin/"));
  const menu=await page.goto(origin.origin+"/wp-admin/tools.php?page=pse-rag",{
    waitUntil:"domcontentloaded",timeout:60000
  });
  assert(menu?.status()===200,"Authenticated PSE RAG Tools menu unavailable");
  assert(await page.locator("h1").first().innerText().then(t=>t.includes("PSE RAG")));
  const href=await page.locator("#pse-rag-outage-canary-link").getAttribute("href");
  assert(href,"Production admin-only source canary is not installed");
  const target=new URL(href,origin.origin);
  assert.equal(target.origin,origin.origin);
  assert.equal(target.pathname,"/wp-admin/tools.php");
  assert.equal(target.searchParams.get("page"),"pse-rag");
  assert.equal(target.searchParams.get("pse_rag_canary"),"1");
  assert(/^[a-z0-9]{8,15}$/i.test(target.searchParams.get("_wpnonce")||""),
    "Invalid admin nonce");
  const unauthorized=new URL(target);
  unauthorized.searchParams.set("_wpnonce","0000000000");
  const refused=await page.request.get(unauthorized.toString(),{
    timeout:35000,failOnStatusCode:false,maxRedirects:0
  });
  console.log("RG2_055_INVALID_NONCE_HTTP="+String(refused.status())+
    " original_host="+String(new URL(refused.url()).hostname===origin.hostname)+
    " redirects_disallowed=1");
  const unauthorizedMarkup=(await refused.text()).slice(0,160000);
  const unauthorizedSignals={
    has_canary_json:/id=["']pse-rag-outage-canary["']/.test(unauthorizedMarkup),
    has_admin_heading:/PSE RAG — Local Knowledge Search/.test(unauthorizedMarkup),
    unauthorized_diagnostic:/Unauthorized diagnostic request/.test(unauthorizedMarkup),
    login_form:/id=["']loginform["']/.test(unauthorizedMarkup),
    challenge:/cf-chl-|captcha|just a moment|access denied/i.test(unauthorizedMarkup),
    has_nonce_link:/id=["']pse-rag-outage-canary-link["']/.test(unauthorizedMarkup),
  };
  console.log("RG2_055_ADMIN_INVALID_NONCE_HTTP="+String(refused.status())+
    " body_flags="+JSON.stringify(unauthorizedSignals));
  assert(!unauthorizedSignals.has_canary_json,
    "Invalid nonce exposed privileged canary results");
  assert.equal(refused.status(),403,"Invalid nonce was not rejected");
  console.log("RG2_055_ADMIN_NONCE_GUARD=PASS invalid_nonce_http=403");
  const response=await page.goto(target.toString(),{
    waitUntil:"domcontentloaded",timeout:70000
  });
  assert(response?.status()===200,"PSE read-only outage canary response failed");
  const raw=await page.locator("#pse-rag-outage-canary").textContent();
  assert(raw&&raw.length<1500,"Private canary JSON is missing or oversized");
  const proof=JSON.parse(raw);
  const gateNames=[
    "RG2_035_wrong_year_decoy_blocked",
    "RG2_036_direct_source_absence_blocked",
    "RG2_038_no_synthesis_verified_fiscal_source",
    "RG2_040_unknown_question_provider_failure_safe"
  ];
  assert.deepEqual(Object.keys(proof).sort(),
    [...gateNames,"scope"].sort(),"Unexpected diagnostic data fields");
  assert.equal(proof.scope,"production_admin_readonly_synthetic_provider_failure_no_llm");
  for(const gate of gateNames){
    assert.equal(proof[gate],true,"Live PSE failure safety proof did not pass: "+gate);
    console.log(gate.toUpperCase()+"=LIVE_PASS actual_wordpress=1 simulated_failure=1 no_llm=1");
  }
  console.log("RG2_055_PROVIDER_OUTAGE_LIVE_CANARY=PASS four_source_gates=4 nonce_guard=1 no_provider_calls=1 no_CMS_write=1 no_index_write=1");
}finally{
  await page.close();
  await browser.close();
}
