#!/usr/bin/env python3
"""PSE source audit: publicly published WordPress records, no CMS modifications."""
import json,os,re
from urllib.parse import urlsplit,quote
from urllib.request import Request,urlopen
from urllib.error import HTTPError
env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        k,v=line.split("=",1)
        if k in ("WC_URL","WC_URL_CLIENT"):env[k]=v.strip().strip("'\"")
url=urlsplit(env.get("WC_URL",""))
assert url.scheme=="https" and url.hostname in ("admin-pse.webnvn.com","admin.pse.vn") and url.path in ("","/")
base=url.geturl().rstrip("/")
def get(path):
    req=Request(base+path,headers={"Accept":"application/json","User-Agent":"PSE-Source-Audit/1.0"})
    try:
        with urlopen(req,timeout=25) as r:return r.status,json.loads(r.read(1500000).decode("utf8")),int(r.headers.get("X-WP-Total","0"))
    except HTTPError as e:return e.code,{},0
status,types,_=get("/wp-json/wp/v2/types")
print("PSE_SOURCE_TYPES_HTTP="+str(status))
if isinstance(types,dict):print("PSE_SOURCE_PUBLIC_TYPES="+json.dumps(sorted(x for x in types if x not in ("attachment","revision","nav_menu_item")),ensure_ascii=False))
bad=re.compile(r"blue[ -]?sea|bluesea|xuongmunonbaohiem|mũ bảo hiểm|nón bảo hiểm|helmet",re.I)
about=re.compile(r"ve[-_ ]?chung[-_ ]?toi|about|gioi[-_ ]?thieu|pse|pvfcco",re.I)
for typ in ("pages","posts"):
    all_rows=[]
    for n in range(1,6):
        c,rows,total=get(f"/wp-json/wp/v2/{typ}?per_page=100&page={n}&_fields=id,slug,title,link,status")
        if c!=200 or not isinstance(rows,list):break
        all_rows.extend(rows)
        if len(rows)<100:break
    print(f"PSE_SOURCE_{typ.upper()}_COUNT="+str(len(all_rows)))
    print(f"PSE_SOURCE_{typ.upper()}_LEGACY_BRAND_COUNT="+str(sum(bool(bad.search(json.dumps(row,ensure_ascii=False))) for row in all_rows)))
    matches=[{"id":row.get("id"),"slug":row.get("slug"),"title":re.sub(r"<[^>]+>","",row.get("title",{}).get("rendered",""))[:110]} for row in all_rows if about.search(json.dumps(row,ensure_ascii=False))]
    print(f"PSE_SOURCE_{typ.upper()}_ABOUT_MATCHES="+json.dumps(matches[:40],ensure_ascii=False))
    bad_matches=[{"id":row.get("id"),"slug":row.get("slug")} for row in all_rows if bad.search(json.dumps(row,ensure_ascii=False))]
    print(f"PSE_SOURCE_{typ.upper()}_OLD_MATCHES="+json.dumps(bad_matches[:15],ensure_ascii=False))
for term in ("Về chúng tôi","giới thiệu","báo cáo thường niên","Blue Sea"):
    status,rows,total=get("/wp-json/wp/v2/search?search="+quote(term)+"&per_page=100")
    sample=[{"id":row.get("id"),"title":re.sub(r"<[^>]+>","",row.get("title",""))[:90],"type":row.get("subtype")} for row in rows[:20]] if isinstance(rows,list) else []
    print("PSE_SOURCE_PUBLIC_SEARCH="+json.dumps({"term":term,"http":status,"total":total,"sample":sample},ensure_ascii=False))

print("PSE_SOURCE_SELECTED_PAGE_DETAIL_BEGIN")
for pageid in (53390,79301,79279,79303,79270,248):
    st,data,_=get(f"/wp-json/wp/v2/pages/{pageid}?_fields=id,slug,title,link,content,status")
    if st != 200 or not isinstance(data,dict):
        print("PSE_SOURCE_PAGE_DETAIL="+json.dumps({"id":pageid,"http":st}))
        continue
    content=data.get("content",{}).get("rendered","")
    title=data.get("title",{}).get("rendered","")
    print("PSE_SOURCE_PAGE_DETAIL="+json.dumps({
        "id":pageid,"slug":data.get("slug"),"status":data.get("status"),
        "title":re.sub(r"<[^>]+>","",title)[:90],
        "link":data.get("link","")[:160],
        "content_chars":len(content),
        "has_blue_sea":bool(bad.search(content)),
        "has_pse":bool(re.search(r"pse|pvfcco|đông nam bộ|phú mỹ",content,re.I)),
        "mentions_founding_year":bool(re.search(r"(?:19|20)\\d{2}",content)),
    },ensure_ascii=False))
for key in ("thong-tin-chung","thong_tin_chung"):
    st,rows,total=get("/wp-json/wp/v2/"+key+"?per_page=50&_fields=id,slug,title,status")
    print("PSE_SOURCE_LEGACY_CPT="+json.dumps({"type":key,"http":st,"total":total,
        "rows":[{"id":x.get("id"),"slug":x.get("slug"),"title":re.sub(r"<[^>]+>","",x.get("title",{}).get("rendered",""))[:90]} for x in rows[:20]] if isinstance(rows,list) else []},ensure_ascii=False))

# TablePress audit: only public REST responses. These are candidate placements,
# NOT proof of index DB parity or canonical production citations.
print("PSE_TABLEPRESS_PUBLIC_AUDIT_BEGIN")
for endpoint in ("tablepress_table", "tablepress_tables", "tablepress"):
    st,rows,total=get("/wp-json/wp/v2/"+endpoint+"?per_page=100&_fields=id,slug,status,title,link")
    print("PSE_TABLEPRESS_REST_PROBE="+json.dumps({
        "endpoint":endpoint,"http":st,"total":total,
        "public_rows":len(rows) if isinstance(rows,list) else 0,
        "sample_ids":[x.get("id") for x in rows[:15]] if isinstance(rows,list) else [],
    },ensure_ascii=False))
placements=[]
for typ in ("pages","posts"):
    for page in range(1,11):
        st,rows,total=get(f"/wp-json/wp/v2/{typ}?per_page=100&page={page}&_fields=id,slug,link,status,content")
        if st!=200 or not isinstance(rows,list):break
        for row in rows:
            html=(row.get("content") or {}).get("rendered","")
            ids={ident for tag,ident in re.findall(r'<([a-z][a-z0-9-]*)\b[^>]{0,400}\bid=["\x27]tablepress-([a-zA-Z0-9_-]+)',html,re.I) if tag.lower()!="img" and not ident.startswith("img-")}
            if ids:
                placements.append({"type":typ,"id":row.get("id"),"slug":row.get("slug"),
                    "table_ids":sorted(ids),"page_link":row.get("link","")[:180]})
        if len(rows)<100:break
print("PSE_TABLEPRESS_PUBLIC_PLACEMENT_COUNT="+str(len(placements)))
print("PSE_TABLEPRESS_PUBLIC_PLACEMENTS="+json.dumps(placements[:80],ensure_ascii=False))

# A WordPress admin permalink is NOT a public frontend citation. Verify both
# the exact public page and that its HTML actually carries the same table ID.
client=urlsplit(env.get("WC_URL_CLIENT",""))
verified=[]
unverified=[]
if client.scheme=="https" and client.hostname in ("pse.vn","www.pse.vn"):
    frontend=client.scheme+"://"+client.netloc
    for placement in placements:
        raw_path=urlsplit(placement["page_link"]).path or "/"
        path="/" if placement["slug"]=="trang-chu" else raw_path
        candidate=frontend+path
        observed=[]
        status=0
        try:
            req=Request(candidate,headers={"Accept":"text/html","User-Agent":"PSE-TablePress-ReadOnly-Audit/1.0"})
            with urlopen(req,timeout=18) as response:
                status=response.status
                if urlsplit(response.url).hostname not in ("pse.vn","www.pse.vn"):
                    raise ValueError("Unexpected redirect")
                html=response.read(3000000).decode("utf8","replace")
                observed=sorted({ident for tag,ident in re.findall(r'<([a-z][a-z0-9-]*)\b[^>]{0,400}\bid=["\x27]tablepress-([a-zA-Z0-9_-]+)',html,re.I) if tag.lower()!="img" and not ident.startswith("img-")})
        except (HTTPError,ValueError,TimeoutError,OSError) as e:
            if isinstance(e,HTTPError):status=e.code
        matching=sorted(set(placement["table_ids"]) & set(observed))
        result={"page_id":placement["id"],"url":candidate,"http":status,
                "candidate_table_ids":placement["table_ids"],
                "matched_table_ids":matching}
        (verified if matching and status==200 else unverified).append(result)
else:
    print("PSE_TABLEPRESS_PUBLIC_FRONTEND_AUDIT=SKIPPED invalid or absent WC_URL_CLIENT")
print("PSE_TABLEPRESS_FRONTEND_VERIFIED="+json.dumps(verified,ensure_ascii=False))
print("PSE_TABLEPRESS_FRONTEND_UNVERIFIED="+json.dumps(unverified,ensure_ascii=False))
print("PSE_TABLEPRESS_VERIFIED_PAGE_COUNT="+str(len(verified)))

print("PSE_TABLEPRESS_PUBLIC_AUDIT_END")
