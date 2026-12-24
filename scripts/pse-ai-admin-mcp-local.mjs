import {chromium} from 'playwright'; import assert from 'node:assert/strict';
const base='http://127.0.0.1:8080';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
async function login(name,pass){const c=await browser.newContext();const p=await c.newPage();await p.goto(base+'/wp-login.php');await p.locator('#user_login').fill(name);await p.locator('#user_pass').fill(pass);await p.locator('#wp-submit').click();await p.waitForURL(/wp-admin/);await p.goto(base+'/wp-admin/admin.php?page=esc-ai-admin-agent');await p.locator('#esc-ai-admin-app').waitFor();const nonce=await p.evaluate(()=>document.documentElement.innerHTML.match(/"nonce":"([^"]+)"/)?.[1]);assert(nonce);return {p,c,nonce};}
async function req(w,path,method='GET',data){const r=await w.c.request.fetch(base+'/wp-json/esc-ai-agent/v1/'+path,{method,headers:{'X-WP-Nonce':w.nonce},data});return {status:r.status(),data:await r.json()};}
try {
 const noauth=await fetch(base+'/wp-json/esc-ai-agent/v1/bootstrap');assert([401,403].includes(noauth.status));
 const a=await login('fixtureauthor','fixture-author-only-password');const b=await login('fixtureother','fixture-other-only-password');
 const boot=await req(a,'bootstrap');assert.equal(boot.status,200);assert.equal(boot.data.configured_models,1);assert.equal(boot.data.using_admin_queue,true);
 const chat=await req(a,'chat','POST',{message:'Create draft'});assert.equal(chat.status,200,JSON.stringify(chat.data));assert(chat.data.action?.token);
 const tok=chat.data.action.token;const denied=await req(b,'action','POST',{token:tok});assert.equal(denied.status,410);
 const action=await req(a,'action','POST',{token:tok});assert.equal(action.status,200,JSON.stringify(action.data));assert.equal(action.data.result.status,'draft');
 const replay=await req(a,'action','POST',{token:tok});assert.equal(replay.status,410);
 console.log('PSE_NATIVE_ADMIN_APPROVAL_SCOPE_PASS');
 const mcp=await fetch(base+'/wp-json/mcp/esc-ai-content',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'fixture',version:'1'}}})});assert([401,403].includes(mcp.status),mcp.status);
 console.log('PSE_MCP_UNAUTH_DENIED');
}finally{await browser.close();}
