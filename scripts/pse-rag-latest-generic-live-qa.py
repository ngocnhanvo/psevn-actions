#!/usr/bin/env python3
"""Independent public-source oracle for generalized latest PSE Agent answers.

Read-only WooCommerce/WordPress REST plus synthetic chat sessions cleaned in
finally. No CMS editorial writes, index rebuild, Astro deploy, raw responses or
credential/session logging. A missing oracle is a FAIL, not a guessed date.
"""
import html, json, os, re, unicodedata, uuid
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line: continue
    key,value=line.split("=",1)
    if key in ("WC_URL","WOO_KEY","WOO_SECRET"):
        config[key]=value.strip().strip("'\"")
origin=urlsplit(config.get("WC_URL",""))
assert (origin.scheme=="https" and origin.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
        and origin.path in ("","/") and origin.port in (None,443)
        and not any((origin.username,origin.password,origin.query,origin.fragment)))
assert config.get("WOO_KEY") and config.get("WOO_SECRET")
base=origin.geturl().rstrip("/")

def request(path,method="GET",payload=None,auth=False):
    assert path.startswith("/wp-json/")
    headers={"Accept":"application/json","User-Agent":"PSE-Verified-Latest-Source-Live-QA/1.0"}
    if auth:
        headers["Authorization"]="Bearer "+config["WOO_SECRET"]
        headers["X-ESC-Woo-Key"]=config["WOO_KEY"]
    body=None
    if payload is not None:
        headers["Content-Type"]="application/json"
        body=json.dumps(payload,ensure_ascii=False).encode("utf-8")
    req=Request(base+path,data=body,headers=headers,method=method)
    try:
        with urlopen(req,timeout=60) as r:
            return r.status,r.read(180000)
    except HTTPError as e:
        return e.code,e.read(2000)

def source(path):
    status,body=request(path)
    assert status==200,"Public source oracle unavailable"
    return json.loads(body.decode("utf-8"))

def norm(value):
    value=unicodedata.normalize("NFKD",html.unescape(str(value)).casefold())
    return "".join(c for c in value if not unicodedata.combining(c)).replace("đ","d")

def safe_path(url):
    u=urlsplit(str(url))
    if u.scheme!="https" or u.hostname not in ("pse.vn","www.pse.vn","admin.pse.vn","admin-pse.webnvn.com"):
        return ""
    return u.path.rstrip("/")

categories=source("/wp-json/wp/v2/categories?per_page=100&_fields=id,slug,name,parent")
assert isinstance(categories,list) and categories
annual=[v for v in categories if v.get("slug")=="bao-cao-thuong-nien"]
assert len(annual)==1,"Verified annual report taxonomy unavailable"

def published_category_posts(term_id):
    posts=source("/wp-json/wp/v2/posts?"+urlencode({
        "categories":str(term_id),"per_page":"100","orderby":"date",
        "order":"desc","_fields":"id,date,link,title,status,slug"}))
    assert isinstance(posts,list)
    return posts

annual_posts=published_category_posts(annual[0]["id"])
eligible=[]
for post in annual_posts:
    title=html.unescape(str((post.get("title") or {}).get("rendered") or ""))
    title=re.sub(r"<[^>]+>"," ",title)
    cleaned=norm(title)
    if not (("bao cao thuong nien" in cleaned) or re.search(r"\bbctn\b",cleaned)):continue
    original_date=str(post.get("date") or "")[:10]
    prefix=re.match(r"^\s*((?:19|20)\d{2})[./-](\d{1,2})[./-](\d{1,2})\b",title)
    report_text=cleaned
    if prefix:
        original_date=f"{int(prefix[1]):04d}-{int(prefix[2]):02d}-{int(prefix[3]):02d}"
        report_text=re.sub(r"^\s*(?:19|20)\d{2}[./-]\d{1,2}[./-]\d{1,2}\s*[:\-–—]?\s*","",cleaned)
    years=[int(y) for y in re.findall(r"\b(?:19|20)\d{2}\b",report_text)]
    path=safe_path(post.get("link",""))
    if path and re.match(r"^20\d\d-\d\d-\d\d$",original_date):
        eligible.append((max(years,default=0),original_date,int(post.get("id") or 0),path))
assert eligible,"No published annual report with verified original date"
annual_path=max(eligible)[-1]
print("PSE_GENERIC_ANNUAL_ORACLE=PASS members="+str(len(eligible))+" chosen=1")

products=source("/wp-json/wc/store/v1/products?"+urlencode({
    "per_page":"20","orderby":"date","order":"desc"}))
assert isinstance(products,list) and products,"Public WooCommerce current products unavailable"
product_paths=[p for item in products[:6] if isinstance(item,dict)
               if (p:=safe_path(item.get("permalink","")))]
assert product_paths,"No public WooCommerce catalog URL"
print("PSE_GENERIC_PRODUCT_ORACLE=PASS candidate_paths="+str(len(product_paths)))

cases=[
    ("ANNUAL","Báo cáo thường niên mới nhất",[annual_path]),
    ("PRODUCT","Sản phẩm mới nhất tại PSE",product_paths),
]
# Test future-category recognition if independently present in WordPress.
governance=[v for v in categories if norm(v.get("name","")).strip()=="bao cao quan tri"]
if len(governance)==1:
    items=published_category_posts(governance[0]["id"])
    found=[safe_path(p.get("link","")) for p in items if safe_path(p.get("link",""))]
    if found:
        cases.append(("CATEGORY","Báo cáo quản trị mới nhất",[found[0]]))
print("PSE_GENERIC_CATEGORY_ORACLE="+("AVAILABLE" if len(cases)==3 else "NO_MATCHING_VERIFIED_TAXONOMY"))

failures=[]
for label,question,expected_paths in cases:
    session=str(uuid.uuid4())
    try:
        status,body=request("/wp-json/esc-agent/v1/chat","POST",
            {"sessionId":session,"message":question},True)
        assert status==200,"Synthetic Agent chat transport"
        reply=json.loads(body.decode("utf-8"))
        message=str(reply.get("message") or "")
        data=reply.get("data")
        dtype=data.get("type") if isinstance(data,dict) else ""
        flags={
            # Planner outage uses the existing safe navigation classification.
            # For a newest-source answer this remains source-grounded only when
            # the actual chronology marker and independent public URL are present.
            "source_type":dtype=="verified_published_chronology" or (
                dtype=="published_source_references"
                and " mới nhất PSE (theo " in message
                and any(p in message for p in expected_paths)
            ),
            "public_citation":any(p in message for p in expected_paths),
            "not_raw_backend_error":not bool(re.search(r"wp-config\.php|stack.trace|/home/|api[_ -]?key",message,re.I)),
            "not_legacy_tenant":not bool(re.search(r"blue[\s-]?sea|xuongmunonbaohiem",message,re.I)),
        }
        # Log only response classification, never the answer, token, or session ID.
        print("PSE_GENERIC_"+label+"_CLASSIFICATION="+json.dumps({
            "type":str(dtype)[:70], "status":str(reply.get("status") or "")[:20],
            "answer_present":bool(message), "verified_chronology_marker":" mới nhất PSE (theo " in message,
        },sort_keys=True))
        print("PSE_GENERIC_"+label+"_LIVE_FLAGS="+json.dumps(flags,sort_keys=True))
        if not all(flags.values()):
            failures.append(label+":source_mismatch")
    except Exception as err:
        print("PSE_GENERIC_"+label+"_LIVE=FAIL error_class="+type(err).__name__)
        failures.append(label+":transport")
    finally:
        try:
            status,_=request("/wp-json/esc/v1/clear-chat-history?session_id="+session,"POST",{},True)
            read_status,read_body=request("/wp-json/esc/v1/chat-history?session_id="+session,auth=True)
            cleared=status==200 and read_status==200 and json.loads(read_body.decode("utf-8"))==[]
        except Exception:
            cleared=False
        print("PSE_GENERIC_"+label+"_CLEANUP="+("PASS" if cleared else "FAIL")+" synthetic_only=1")
        if not cleared:failures.append(label+":cleanup")
print("PSE_GENERIC_LATEST_LIVE="+("PASS" if not failures else "FAIL")+
      " cases="+str(len(cases))+" failures="+",".join(failures))
if failures:raise SystemExit(1)
