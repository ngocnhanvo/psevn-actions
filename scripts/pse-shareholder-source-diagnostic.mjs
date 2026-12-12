import { strict as assert } from "node:assert";
const config = {};
for (const line of String(process.env.ENV_FILE || "").split(/\r?\n/)) {
  const found = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)\s*$/);
  if (found) config[found[1]] = found[2].trim().replace(/^["']|["']$/g, "");
}
const base = new URL(config.WC_URL_CLIENT || "");
assert.equal(base.origin, "https://pse.vn");
const roots = [base.origin, "https://admin.pse.vn"];
const slugs = [
  "20260813-cbtt-bao-cao-tai-chinh-ban-nien-2026",
  "20261112-cbtt-tiep-nhan-va-bo-nhiem-can-bo",
  "20261105-cbtt-dinh-chinh-thong-tin-da-cong-bo-trong-bctc-quy-3-2026",
  "20261019-cbtt-bao-cao-tai-chinh-q3-2026",
];
for (const root of roots) {
  const requests = [
    "/wp-json/wp/v2/categories?slug=thong-tin-co-dong&_fields=id,slug,parent",
    "/wp-json/wp/v2/posts?include=82508,82480,82558,76977&per_page=20&_fields=id,slug,date,categories&lang=vi",
    "/wp-json/wp/v2/posts?include=82508,82480,82558,76977&per_page=20&_fields=id,slug,date,categories&lang=en",
    "/wp-json/wp/v2/posts?include=82508,82480,82558,76977&per_page=20&_fields=id,slug,date,categories",
    ...slugs.map(s => "/wp-json/wp/v2/posts?slug=" + encodeURIComponent(s) + "&_fields=id,slug,date,modified,categories,acf,meta,status,type"),
  ];
  for (const pathname of requests) {
    try {
      const response = await fetch(root + pathname, {signal:AbortSignal.timeout(12000), headers:{"Accept":"application/json"}});
      let raw= await response.text();
      let data;
      try { data=JSON.parse(raw); } catch { data=null; }
      const rows=Array.isArray(data)?data.map(item=>({
        id:item.id,slug:item.slug,date:item.date,modified:item.modified,
        categories:item.categories,metaKeys:item.meta?Object.keys(item.meta):[],
        metaProductLang:item.meta?.product_lang,acfProductLang:item.acf?.product_lang,
        parent:item.parent,status:item.status,type:item.type
      })):[];
      console.log("PSE_WP_PUBLIC_REST=" + JSON.stringify({root,api:pathname.split("?")[0],
        slug:new URL(root+pathname).searchParams.get("slug"),http:response.status,
        contentType:response.headers.get("content-type"),rows,hasArray:Array.isArray(data),
        responseCode:data?.code}));
    } catch(e) { console.log("PSE_WP_PUBLIC_REST_ERROR="+JSON.stringify({root,api:pathname.split("?")[0],message:String(e.message).slice(0,130)})); }
  }
}
