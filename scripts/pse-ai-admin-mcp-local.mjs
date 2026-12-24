import {chromium} from 'playwright'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs'; import {execFileSync} from 'node:child_process';
const base='http://127.0.0.1:8080';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
async function login(name,pass){const c=await browser.newContext();const p=await c.newPage();await p.goto(base+'/wp-login.php');await p.locator('#user_login').fill(name);await p.locator('#user_pass').fill(pass);await p.locator('#wp-submit').click();await p.waitForURL(/wp-admin/);await p.goto(base+'/wp-admin/admin.php?page=esc-ai-admin-agent');await p.locator('#esc-ai-admin-app').waitFor();const nonce=await p.evaluate(()=>document.documentElement.innerHTML.match(/"nonce":"([^"]+)"/)?.[1]);assert(nonce);return {p,c,nonce};}
async function req(w,path,method='GET',data){const r=await w.c.request.fetch(base+'/wp-json/esc-ai-agent/v1/'+path,{method,headers:{'X-WP-Nonce':w.nonce},data});return {status:r.status(),data:await r.json()};}
try {
 const noauth=await fetch(base+'/wp-json/esc-ai-agent/v1/bootstrap');assert([401,403].includes(noauth.status));
 const a=await login('fixtureauthor','fixture-author-only-password');const b=await login('fixtureother','fixture-other-only-password');
 const boot=await req(a,'bootstrap');assert.equal(boot.status,200);assert.equal(boot.data.configured_models,1);assert.equal(boot.data.using_admin_queue,true);
 const chat=await req(a,'chat','POST',{message:'Create draft'});assert.equal(chat.status,200,JSON.stringify(chat.data));assert(chat.data.action?.token);
 // Native multipart attachment; only its owner can use/delete it.
 const upload=await a.c.request.post(base+'/wp-json/esc-ai-agent/v1/attachment',{headers:{'X-WP-Nonce':a.nonce},multipart:{file:{name:'fixture.txt',mimeType:'text/plain',buffer:Buffer.from('private fixture document')}}});
 assert.equal(upload.status(),200);const att=(await upload.json()).attachment.token;assert(att);
 const crossFile=await req(b,'chat','POST',{message:'Read other file',attachments:[att]});assert([400,403,404,410].includes(crossFile.status));
 assert.equal((await req(a,'attachment/'+att,'DELETE')).status,200);
 const conv=chat.data.conversation.id;assert.equal((await req(b,'conversations/'+conv)).status,404);
 const tok=chat.data.action.token;const denied=await req(b,'action','POST',{token:tok});assert.equal(denied.status,410);
 const action=await req(a,'action','POST',{token:tok});assert.equal(action.status,200,JSON.stringify(action.data));assert.equal(action.data.result.status,'draft');
 const replay=await req(a,'action','POST',{token:tok});assert.equal(replay.status,410);
 console.log('PSE_NATIVE_ADMIN_APPROVAL_SCOPE_PASS');
 const mcp=await fetch(base+'/wp-json/mcp/esc-ai-content',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'fixture',version:'1'}}})});assert([401,403].includes(mcp.status),mcp.status);
 console.log('PSE_MCP_UNAUTH_DENIED');
 const credentials=JSON.parse(readFileSync('pse-fixture-token.json','utf8'));
 const token=credentials.token;
 async function rpc(body,session=''){return fetch(base+'/wp-json/mcp/esc-ai-content',{method:'POST',headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json','Accept':'application/json',...(session?{'Mcp-Session-Id':session,'MCP-Protocol-Version':'2025-11-25'}:{})},body:JSON.stringify(body)});}
 const init=await rpc({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}});assert.equal(init.status,200);const session=init.headers.get('mcp-session-id');assert(session);
 assert([200,202,204].includes((await rpc({jsonrpc:'2.0',method:'notifications/initialized'},session)).status));
 const list=await rpc({jsonrpc:'2.0',id:2,method:'tools/list',params:{}},session);assert.equal(list.status,200);
 assert.deepEqual((await list.json()).result.tools.map(x=>x.name).sort(),['esc-ai-create-post-draft','esc-ai-publish-post','esc-ai-set-taxonomy-seo','esc-ai-update-post','esc-ai-upload-media','esc-ai-whoami']);
 function toolData(r){if(r.result?.structuredContent)return r.result.structuredContent;return JSON.parse(r.result.content.find(x=>x.type==='text').text);}
 const who=toolData(await (await rpc({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'esc-ai-whoami',arguments:{}}},session)).json());assert.equal(who.username,'fixtureauthor');
 const create=toolData(await (await rpc({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'esc-ai-create-post-draft',arguments:{title:'MCP isolated draft',content:'<p>Fixture</p>',product_lang:'vi'}}},session)).json());assert.equal(create.status,'draft');assert.equal(create.author_id,who.user_id);
 const otherRoute=await fetch(base+'/wp-json/esc-ai-agent/v1/bootstrap',{headers:{Authorization:'Bearer '+token}});assert([401,403].includes(otherRoute.status));
 const normal=await fetch(base+'/wp-json/wp/v2/users/me',{headers:{Authorization:'Bearer '+token}});assert([401,403].includes(normal.status));
 const crossPost=await b.c.request.post(base+'/wp-json/wp/v2/posts',{headers:{'X-WP-Nonce':b.nonce},data:{title:'Other author private draft',status:'draft'}});assert.equal(crossPost.status(),201);
 const otherPost=(await crossPost.json()).id;
 const crossUpdate=await (await rpc({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'esc-ai-update-post',arguments:{post_id:otherPost,title:'Wrong author'}}},session)).json();
 assert(crossUpdate.error||crossUpdate.result?.isError);
 const crossPublish=await (await rpc({jsonrpc:'2.0',id:6,method:'tools/call',params:{name:'esc-ai-publish-post',arguments:{post_id:otherPost,dry_run:true}}},session)).json();
 assert(crossPublish.error||crossPublish.result?.isError);
 console.log('PSE_CROSS_USER_ATTACHMENT_AND_POST_DENIAL_PASS');
 const scopedBasic='Basic '+Buffer.from('fixtureauthor:'+credentials.scoped_password).toString('base64');
 const basicOutside=await fetch(base+'/wp-json/wp/v2/users/me',{headers:{Authorization:scopedBasic}});assert([401,403].includes(basicOutside.status));
 const generic=await fetch(base+'/wp-json/mcp/mcp-adapter-default-server',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(generic.status,404);
 const oauth=await fetch(base+'/wp-json/mcp/mcp-oauth-server',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}})});assert.equal(oauth.status,401);assert.match(oauth.headers.get('www-authenticate')??'',/Bearer/i);
 console.log('PSE_MCP_NATIVE_SCOPED_AUTHOR_AND_OAUTH_PASS');
}finally{await browser.close();}
