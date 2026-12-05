import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const POLICY_VERSION = 'pse-post-image-attrs-v1';
const DEFAULT_SLOT = 960;
const TEXT_LAZY_THRESHOLD = 1200;
const PARAGRAPH_LAZY_THRESHOLD = 5;

if (process.env.GITHUB_REPOSITORY !== 'ngocnhanvo/psevn-actions' || process.env.GITHUB_REF !== 'refs/heads/main') {
  throw Error('Wrong repo/ref');
}
if (!process.env.WP_ADMIN_USERNAME || !process.env.WP_ADMIN_PASSWORD) {
  throw Error('WordPress credentials unavailable');
}

const requestText = (await readFile('.pse-post-image-attrs-request', 'utf8')).trim();
const requestEntries = requestText.split(/\r?\n/).map((line)=>{
  const index=line.indexOf('=');
  if(index<=0) throw Error('Invalid image-attrs request line');
  return [line.slice(0,index).trim(),line.slice(index+1).trim()];
});
const request = Object.fromEntries(requestEntries);
const allowedRequestKeys = new Set(['MODE','POLICY','REQUEST','EXPECT_TOTAL','EXPECT_CHANGE','EXPECT_ELIGIBLE']);
if(requestEntries.some(([key])=>!allowedRequestKeys.has(key)) ||
   !['DRYRUN','APPLY'].includes(request.MODE) ||
   request.POLICY!==POLICY_VERSION ||
   (request.REQUEST && !/^[a-z0-9._-]{1,80}$/i.test(request.REQUEST))){
  throw Error('Invalid image-attrs request marker');
}
const MODE = request.MODE;

const envLines = String(process.env.ENV_FILE || '')
  .split(/\r?\n/)
  .map((s) => s.trim().replace(/^export\s+/, ''));
const wc = envLines.filter((s) => s.startsWith('WC_URL='));
const front = envLines.filter((s) => s.startsWith('WC_URL_CLIENT='));
if (wc.length !== 1 || front.length !== 1) throw Error('Unique PSE origins missing');

const origin = new URL(wc[0].slice(7).replace(/^['"]|['"]$/g, ''));
const site = new URL(front[0].slice(14).replace(/^['"]|['"]$/g, ''));
if (origin.protocol !== 'https:' || origin.hostname !== 'admin.pse.vn' || origin.port || origin.username || origin.password || origin.search || origin.hash || !['', '/'].includes(origin.pathname)) {
  throw Error('Unapproved PSE WordPress origin');
}
if (site.protocol !== 'https:' || site.hostname !== 'pse.vn' || site.port || site.username || site.password || site.search || site.hash || !['', '/'].includes(site.pathname)) {
  throw Error('Unapproved PSE frontend origin');
}

const report = {
  schema: POLICY_VERSION,
  mode: MODE,
  origin: origin.hostname,
  site: site.hostname,
  startedAt: new Date().toISOString(),
  status: 'STARTED',
  inventory: {},
  changed: [],
  skippedUnchanged: 0,
  verified: 0,
  failed: null,
};

function attrValue(tag, name) {
  const match = tag.match(new RegExp('(?:\\s|^)'+name+'\\s*=\\s*(?:"([^"]*)"|\\\'([^\\\']*)\\\'|([^\\s>]+))', 'i'));
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
}
function hasAttr(tag, name) {
  return new RegExp('(?:\\s|^)'+name+'(?:\\s*=|\\s|/?>)', 'i').test(tag);
}
function isPlaceholder(value) {
  return !value || /^data:image\/(?:gif|png|svg\+xml)/i.test(value) || value === 'about:blank';
}
function sourceFromTag(tag) {
  for (const name of ['src','data-src','data-lazy-src','data-original']) {
    const value = attrValue(tag, name);
    if (value && !isPlaceholder(value)) return value;
  }
  for (const name of ['srcset','data-srcset','data-lazy-srcset']) {
    const value = attrValue(tag, name);
    if (!value) continue;
    const first = value.split(',').map(x=>x.trim()).filter(Boolean).pop();
    const url = first?.split(/\s+/,1)?.[0] || '';
    if (url && !isPlaceholder(url)) return url;
  }
  return '';
}
function isWordPressUpload(source) {
  if (!source) return false;
  try {
    const url = new URL(source, origin.origin);
    return url.origin === origin.origin && url.pathname.startsWith('/wp-content/uploads/') && !url.pathname.includes('/../');
  } catch {
    return false;
  }
}
function numericWidth(tag) {
  const raw = attrValue(tag, 'width');
  const width = Number.parseInt(raw, 10);
  return Number.isFinite(width) && width > 0 ? width : 0;
}
function isSmallDocumentIcon(tag) {
  const alt = attrValue(tag, 'alt');
  if (/^(?:pdf|pdf icon|icon pdf|biểu tượng pdf)$/i.test(alt)) return true;
  const width = numericWidth(tag);
  const height = Number.parseInt(attrValue(tag, 'height'), 10);
  return width > 0 && width <= 96 && Number.isFinite(height) && height > 0 && height <= 96;
}
function visibleTextBefore(html, index) {
  return html.slice(0, index)
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&[a-z0-9#]+;/gi, 'x')
    .replace(/\s+/g, ' ')
    .trim().length;
}
function paragraphCountBefore(html, index) {
  return (html.slice(0, index).match(/<p\b/gi) || []).length;
}
function insideNoscript(html, index) {
  const before = html.slice(0, index).toLowerCase();
  return before.lastIndexOf('<noscript') > before.lastIndexOf('</noscript>');
}
function sizesForTag(tag) {
  const width = numericWidth(tag);
  const slot = width > 0 ? Math.min(DEFAULT_SLOT, Math.max(1, width)) : DEFAULT_SLOT;
  const breakpoint = slot + 39;
  return `(max-width: ${breakpoint}px) calc(100vw - 40px), ${slot}px`;
}
function appendAttrs(tag, additions) {
  if (!additions.length) return tag;
  const suffix = additions.map(([name,value]) => ` ${name}="${value}"`).join('');
  return tag.replace(/\s*(\/?)>$/, (_, slash) => suffix + (slash ? ' />' : '>'));
}
function transformPost(html) {
  let firstContentImageSeen = false;
  const stats = {
    imageTags: 0,
    eligible: 0,
    externalOrNonUpload: 0,
    noscriptSkipped: 0,
    smallIconSkipped: 0,
    hasSrcset: 0,
    existingSizes: 0,
    sizesAdded: 0,
    existingLazy: 0,
    existingEager: 0,
    existingOtherLoading: 0,
    lazyAdded: 0,
    firstProtected: 0,
    firstBelowFoldLazy: 0,
  };

  const out = html.replace(/<img\b[^>]*>/gi, (tag, offset) => {
    stats.imageTags++;
    if (insideNoscript(html, offset)) {
      stats.noscriptSkipped++;
      return tag;
    }

    const source = sourceFromTag(tag);
    if (!isWordPressUpload(source)) {
      stats.externalOrNonUpload++;
      return tag;
    }
    if (isSmallDocumentIcon(tag)) {
      stats.smallIconSkipped++;
      return tag;
    }
    stats.eligible++;
    if (hasAttr(tag, 'srcset') || hasAttr(tag, 'data-srcset') || hasAttr(tag, 'data-lazy-srcset')) {
      stats.hasSrcset++;
    }

    const additions = [];
    if (hasAttr(tag, 'sizes') || hasAttr(tag, 'data-sizes')) {
      stats.existingSizes++;
    } else {
      additions.push(['sizes', sizesForTag(tag)]);
      stats.sizesAdded++;
    }

    const loading = attrValue(tag, 'loading').toLowerCase();
    if (loading === 'lazy') stats.existingLazy++;
    else if (loading === 'eager') stats.existingEager++;
    else if (loading) stats.existingOtherLoading++;

    if (!loading) {
      const isFirst = !firstContentImageSeen;
      const textBefore = visibleTextBefore(html, offset);
      const paragraphsBefore = paragraphCountBefore(html, offset);
      const clearlyBelowFold = textBefore >= TEXT_LAZY_THRESHOLD || paragraphsBefore >= PARAGRAPH_LAZY_THRESHOLD;
      const highPriority = attrValue(tag, 'fetchpriority').toLowerCase() === 'high';

      if (!highPriority && (!isFirst || clearlyBelowFold)) {
        additions.push(['loading', 'lazy']);
        stats.lazyAdded++;
        if (isFirst && clearlyBelowFold) stats.firstBelowFoldLazy++;
      } else if (isFirst) {
        stats.firstProtected++;
      }
    }

    firstContentImageSeen = true;
    return appendAttrs(tag, additions);
  });

  return { out, stats };
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
let nonce = '';

async function api(route, method='GET', body) {
  return page.evaluate(async ({route,method,body,nonce}) => {
    const response = await fetch(route, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-WP-Nonce': nonce,
        ...(body ? {'Content-Type':'application/json'} : {}),
      },
      ...(body ? {body: JSON.stringify(body)} : {}),
    });
    return {
      status: response.status,
      headers: {
        total: response.headers.get('x-wp-total'),
        pages: response.headers.get('x-wp-totalpages'),
      },
      data: await response.json().catch(() => null),
    };
  }, {route,method,body,nonce});
}

async function readPost(id) {
  return api('/wp-json/wp/v2/posts/'+id+'?context=edit&_fields=id,type,status,slug,content,modified');
}

try {
  await page.goto(origin.origin+'/wp-login.php', { waitUntil:'domcontentloaded', timeout:60000 });
  if (await page.locator('#user_login').count()) {
    await page.locator('#user_login').fill(process.env.WP_ADMIN_USERNAME);
    await page.locator('#user_pass').fill(process.env.WP_ADMIN_PASSWORD);
    const loginText = await page.locator('#loginform').innerText();
    const math = loginText.match(/(\d+)\s*([+\-x×*])\s*(\d+)/);
    if (math) {
      const a=+math[1], b=+math[3], answer=math[2]==='+'?a+b:math[2]==='-'?a-b:a*b;
      const field=page.locator('#loginform input[name*="captcha" i],#loginform input[name*="math" i],#loginform input[type="number"]').first();
      if (!await field.count()) throw Error('Unsupported arithmetic login field');
      await field.fill(String(answer));
    }
    await page.locator('#wp-submit').click({ noWaitAfter:true, timeout:90000 });
    await page.waitForFunction(() => location.pathname.startsWith('/wp-admin/') && !document.querySelector('#loginform'), null, {timeout:60000});
  }

  let adminReady=false;
  let adminError=null;
  for(let attempt=1;attempt<=3 && !adminReady;attempt++){
    try{
      await page.goto(origin.origin+'/wp-admin/options-general.php', { waitUntil:'commit', timeout:30000 });
      await page.locator('#adminmenu').waitFor({state:'attached',timeout:30000});
      adminReady=new URL(page.url()).origin===origin.origin;
    }catch(error){
      adminError=error;
      if(attempt<3) await page.waitForTimeout(1500*attempt);
    }
  }
  if(!adminReady) throw Error('WordPress admin login not verified after bounded read-only retries: '+String(adminError?.message||adminError||'unknown').slice(0,240));
  nonce = await page.evaluate(async () => globalThis.wpApiSettings?.nonce || await fetch('/wp-admin/admin-ajax.php?action=rest-nonce',{credentials:'same-origin'}).then(r=>r.text()));
  if (!/^[a-z0-9]{8,24}$/i.test(nonce)) throw Error('No valid WordPress REST nonce');

  const base='/wp-json/wp/v2/posts?status=publish&context=edit&per_page=100&_fields=id,type,status,slug,content,modified';
  const first=await api(base+'&page=1');
  const total=Number(first.headers.total), pages=Number(first.headers.pages);
  if (first.status!==200 || !Array.isArray(first.data) || total<700 || total>1100 || pages<7 || pages>15) {
    throw Error('Unexpected Post inventory '+total);
  }

  const posts=[...first.data];
  for(let i=2;i<=pages;i++){
    const result=await api(base+'&page='+i);
    if(result.status!==200 || !Array.isArray(result.data) || +result.headers.total!==total) throw Error('Inventory page '+i+' failed');
    posts.push(...result.data);
  }
  if(posts.length!==total || new Set(posts.map(x=>x.id)).size!==total) throw Error('Incomplete inventory');

  const plan=[];
  const aggregate={
    posts: total,
    postsWithImages:0,
    postsToChange:0,
    imageTags:0,
    eligible:0,
    externalOrNonUpload:0,
    noscriptSkipped:0,
    smallIconSkipped:0,
    hasSrcset:0,
    existingSizes:0,
    sizesAdded:0,
    existingLazy:0,
    existingEager:0,
    existingOtherLoading:0,
    lazyAdded:0,
    firstProtected:0,
    firstBelowFoldLazy:0,
  };

  for(const post of posts){
    if(post.type!=='post' || post.status!=='publish' || typeof post.content?.raw!=='string') throw Error('Unexpected Post row '+post.id);
    const original=post.content.raw;
    const transformed=transformPost(original);
    for(const [key,value] of Object.entries(transformed.stats)) aggregate[key]=(aggregate[key]||0)+value;
    if(transformed.stats.imageTags>0) aggregate.postsWithImages++;
    if(transformed.out!==original){
      aggregate.postsToChange++;
      plan.push({
        id:post.id,
        slug:post.slug,
        modified:post.modified,
        original,
        next:transformed.out,
        stats:transformed.stats,
      });
    } else {
      report.skippedUnchanged++;
    }
  }

  report.inventory=aggregate;
  if(MODE==='APPLY'){
    const expectedTotal=Number(request.EXPECT_TOTAL);
    const expectedChange=Number(request.EXPECT_CHANGE);
    const expectedEligible=Number(request.EXPECT_ELIGIBLE);
    if(!Number.isInteger(expectedTotal)||!Number.isInteger(expectedChange)||!Number.isInteger(expectedEligible) ||
       aggregate.posts!==expectedTotal || aggregate.postsToChange!==expectedChange || aggregate.eligible!==expectedEligible){
      throw Error('APPLY preflight differs from approved dry-run snapshot: '+JSON.stringify({
        actual:{posts:aggregate.posts,postsToChange:aggregate.postsToChange,eligible:aggregate.eligible},
        expected:{posts:expectedTotal,postsToChange:expectedChange,eligible:expectedEligible},
      }));
    }
  }
  await mkdir('artifacts/pse-post-image-attrs',{recursive:true});
  await writeFile(
    'artifacts/pse-post-image-attrs/plan.json',
    JSON.stringify({
      schema:POLICY_VERSION,
      mode:MODE,
      policy:{
        maxSlotPx:DEFAULT_SLOT,
        mobileHorizontalPaddingPx:40,
        firstImageLazyOnlyAfterVisibleChars:TEXT_LAZY_THRESHOLD,
        firstImageLazyOnlyAfterParagraphs:PARAGRAPH_LAZY_THRESHOLD,
        preserveExistingLoading:true,
        preserveExistingSizes:true,
        skipSmallDocumentIcons:true,
        scope:'published post WordPress uploads only',
      },
      inventory:aggregate,
      posts:plan.map(p=>({
        id:p.id,slug:p.slug,stats:p.stats,
        shaBefore:hash(p.original),shaAfter:hash(p.next),
      })),
    },null,2)+'\n'
  );

  console.log('PSE_POST_IMAGE_ATTRS_PREFLIGHT='+JSON.stringify(aggregate));

  if(MODE==='DRYRUN'){
    report.status='DRYRUN_PASS';
    console.log('PSE_POST_IMAGE_ATTRS_DRYRUN=PASS');
  } else {
    await writeFile(
      'artifacts/pse-post-image-attrs/backup.json',
      JSON.stringify({
        schema:POLICY_VERSION+'-backup',
        source:origin.origin,
        records:plan.map(({id,slug,modified,original})=>({id,slug,modified,content:original})),
      },null,2)+'\n'
    );

    console.log('PSE_POST_IMAGE_ATTRS_BACKUP=PASS records='+plan.length);
    report.status='APPLYING';

    for(const item of plan){
      const before=await readPost(item.id), current=before.data;
      if(before.status!==200 || current?.id!==item.id || current?.status!=='publish' ||
         current?.slug!==item.slug || current?.modified!==item.modified || current?.content?.raw!==item.original){
        throw Error('Concurrent edit or identity mismatch post '+item.id);
      }

      const save=await api('/wp-json/wp/v2/posts/'+item.id,'POST',{content:item.next});
      if(save.status!==200 || save.data?.id!==item.id) throw Error('Write failed post '+item.id+' HTTP '+save.status);

      const after=await readPost(item.id);
      if(after.status!==200 || after.data?.content?.raw!==item.next || after.data?.slug!==item.slug || after.data?.status!=='publish'){
        throw Error('Readback failed post '+item.id);
      }

      report.changed.push({
        id:item.id,slug:item.slug,
        sizesAdded:item.stats.sizesAdded,
        lazyAdded:item.stats.lazyAdded,
        firstProtected:item.stats.firstProtected,
        firstBelowFoldLazy:item.stats.firstBelowFoldLazy,
        shaBefore:hash(item.original),shaAfter:hash(item.next),
      });
      report.verified++;
      console.log('PSE_POST_IMAGE_ATTRS_POST_PASS='+JSON.stringify(report.changed.at(-1)));
    }

    // Final authenticated inventory verification: no planned diff may remain.
    let remaining=0;
    for(let i=1;i<=pages;i++){
      const result=await api(base+'&page='+i);
      if(result.status!==200 || !Array.isArray(result.data)) throw Error('Final inventory inaccessible page '+i);
      for(const post of result.data){
        const transformed=transformPost(String(post.content?.raw||''));
        if(transformed.out!==String(post.content?.raw||'')) remaining++;
      }
    }
    if(remaining!==0) throw Error('Image attribute policy remaining posts '+remaining);

    // Live read-only QA on a few changed multi-image posts.
    const samples=plan
      .filter(p=>p.stats.eligible>=2)
      .sort((a,b)=>b.stats.eligible-a.stats.eligible)
      .slice(0,5);
    const qaPage=await browser.newPage({viewport:{width:390,height:844}});
    const qa=[];
    try{
      for(const sample of samples){
        const response=await qaPage.goto(site.origin+'/'+sample.slug,{waitUntil:'domcontentloaded',timeout:60000});
        if(response?.status()!==200) throw Error('Public QA HTTP '+response?.status()+' post '+sample.id);
        const result=await qaPage.locator('#article-content img').evaluateAll((nodes)=>nodes.map((img,index)=>({
          index,
          src:img.getAttribute('src')||'',
          sizes:img.getAttribute('sizes')||'',
          loading:img.getAttribute('loading')||'',
          width:img.getAttribute('width')||'',
          alt:img.getAttribute('alt')||'',
        })));
        const isSmallPublicIcon=(x)=>{
          if(/^(?:pdf|pdf icon|icon pdf|biểu tượng pdf)$/i.test(x.alt)) return true;
          const width=Number.parseInt(x.width,10);
          return Number.isFinite(width)&&width>0&&width<=96;
        };
        const normal=result.filter(x=>(x.src.includes('/wp-content/uploads/')||x.src.includes('/api/images/'))&&!isSmallPublicIcon(x));
        if(normal.length<2) throw Error('Public QA insufficient article images post '+sample.id);
        const withoutSizes=normal.filter(x=>!x.sizes);
        if(withoutSizes.length) throw Error('Public QA missing sizes post '+sample.id+' count '+withoutSizes.length);
        const lazyAfterFirst=normal.slice(1).filter(x=>x.loading!=='lazy');
        if(lazyAfterFirst.length) throw Error('Public QA missing lazy on later image post '+sample.id+' count '+lazyAfterFirst.length);
        qa.push({id:sample.id,slug:sample.slug,images:normal.length,sizesPass:true,laterLazyPass:true,firstLoading:normal[0]?.loading||''});
        console.log('PSE_POST_IMAGE_ATTRS_PUBLIC_QA_PASS='+JSON.stringify(qa.at(-1)));
      }
    } finally {
      await qaPage.close();
    }

    report.publicQa=qa;
    report.status='PASS';
    console.log('PSE_POST_IMAGE_ATTRS_DONE='+JSON.stringify({
      changedPosts:report.changed.length,
      verified:report.verified,
      sizesAdded:aggregate.sizesAdded,
      lazyAdded:aggregate.lazyAdded,
      firstProtected:aggregate.firstProtected,
      firstBelowFoldLazy:aggregate.firstBelowFoldLazy,
      remaining:0,
      publicQa:qa.length,
    }));
  }
} catch (error) {
  report.status='FAILED';
  report.failed=String(error?.message||error).slice(0,800);
  console.error('PSE_POST_IMAGE_ATTRS_FAILED='+report.failed);
  process.exitCode=1;
} finally {
  report.finishedAt=new Date().toISOString();
  await mkdir('artifacts/pse-post-image-attrs',{recursive:true});
  await writeFile('artifacts/pse-post-image-attrs/result.json',JSON.stringify(report,null,2)+'\n');
  await browser.close();
}
