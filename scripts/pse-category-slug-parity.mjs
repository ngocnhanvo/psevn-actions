import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';

const lines=String(process.env.ENV_FILE||'').split(/\r?\n/).map(x=>x.trim());
const matches=lines.filter(x=>x.startsWith('WC_URL='));
assert.equal(matches.length,1,'one WP origin required');
const wp=new URL(matches[0].slice(7).trim().replace(/^['"]|['"]$/g,''));
assert.equal(wp.protocol,'https:');
assert(!wp.username&&!wp.password&&!wp.port&&!wp.search&&!wp.hash&&['','/'].includes(wp.pathname));
async function get(path){
  const started=Date.now();
  const response=await fetch(new URL(path,wp),{signal:AbortSignal.timeout(25000)});
  assert.equal(response.status,200,'published REST request must succeed');
  const data=await response.json();
  assert(Array.isArray(data),'REST collection');
  return {data,total:response.headers.get('x-wp-total'),pages:response.headers.get('x-wp-totalpages'),ms:Date.now()-started};
}
const registry=await get('/wp-json/wp/v2/categories?per_page=100&hide_empty=false&_fields=id,slug,parent,count');
assert.equal(registry.pages,'1','bounded parity requires complete registry');
const terms=registry.data.filter(t=>t.count>0&&!['tin-cong-ty','bai-viet'].includes(t.slug));
assert(terms.some(t=>t.slug==='tin-tong-hop'),'known benchmark category exists');
const chosen=[terms.find(t=>t.slug==='tin-tong-hop'),...terms.filter(t=>t.slug!=='tin-tong-hop').slice(0,5)];
const rows=[];
const fingerprint=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
for(const term of chosen){
  for(const search of ['', 'phu my']){
    for(const page of [1,2]){
      const base='/wp-json/wp/v2/posts?status=publish&orderby=date&order=desc&per_page=12&page='+page+'&_embed=wp%3Afeaturedmedia'+(search?'&search='+encodeURIComponent(search):'');
      if(page===2&&Number(rows.at(-1)?.pages)<2)continue;
      const native=await get(base+'&categories='+term.id);
      const slug=await get(base+'&cat='+encodeURIComponent(term.slug)+'&include_children=true');
      assert.deepEqual(slug.data.map(x=>x.id),native.data.map(x=>x.id),'ordered IDs '+term.slug);
      assert.equal(slug.total,native.total,'total '+term.slug);
      assert.equal(slug.pages,native.pages,'pages '+term.slug);
      assert.equal(fingerprint(slug.data),fingerprint(native.data),'full published payload '+term.slug);
      const row={slug:term.slug,page,search:!!search,total:native.total,pages:native.pages,items:native.data.length,nativeMs:native.ms,slugMs:slug.ms,payloadEqual:true};
      rows.push(row);console.log('PSE_CATEGORY_PARITY='+JSON.stringify(row));
    }
  }
}
mkdirSync('artifacts/pse-category-parity',{recursive:true});
writeFileSync('artifacts/pse-category-parity/results.json',JSON.stringify({checkedAt:new Date().toISOString(),rows},null,2)+'\n');
console.log('PSE_CATEGORY_SLUG_PARITY=PASS cases='+rows.length+' terms='+chosen.length+'; NO_CMS_WRITES=PASS');
