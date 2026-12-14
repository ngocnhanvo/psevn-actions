#!/usr/bin/env python3
"""RG2-041: independent live, synthetic PSE Agent news/shareholder/product audit.

Oracle is published WordPress/WooCommerce REST, never the Agent's own RAG.
Log only booleans, dates, source IDs and codes; no raw responses or secrets.
"""
import json, os, re, uuid, unicodedata
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit, urlencode
from urllib.request import Request, urlopen
env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line:continue
    k,v=line.split("=",1)
    if k in ("WC_URL","WOO_KEY","WOO_SECRET"):
        env[k]=v.strip().strip("'\"")
u=urlsplit(env.get("WC_URL",""))
assert (u.scheme=="https" and u.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
        and u.path in ("","/") and not u.username and not u.password
        and u.port in (None,443) and not u.query and not u.fragment)
assert env.get("WOO_KEY") and env.get("WOO_SECRET")
base=u.geturl().rstrip("/")
def call(path,method="GET",payload=None,auth=False,limit=150000):
    assert path.startswith("/wp-json/")
    headers={"Accept":"application/json","User-Agent":"PSE-RAG-Grounded-Parity-Live-QA/1.0"}
    if auth:
        headers["Authorization"]="Bearer "+env["WOO_SECRET"]
        headers["X-ESC-Woo-Key"]=env["WOO_KEY"]
    data=None
    if payload is not None:
        headers["Content-Type"]="application/json"
        data=json.dumps(payload,ensure_ascii=False).encode()
    req=Request(base+path,data=data,method=method,headers=headers)
    try:
        with urlopen(req,timeout=65) as r:
            return r.status,r.read(limit)
    except HTTPError as e:
        return e.code,e.read(2500)
def decode_json(code,body):
    assert code==200
    return json.loads(body.decode("utf-8"))
def norm(t):
    t=unicodedata.normalize("NFKD",str(t).casefold())
    return "".join(c for c in t if not unicodedata.combining(c)).replace("đ","d")
def api_array(path):
    code,body=call(path)
    return decode_json(code,body)

# WordPress chronology oracle. Query only actual published category members.
categories=api_array("/wp-json/wp/v2/categories?per_page=100&_fields=id,slug,parent")
assert isinstance(categories,list)
roots={int(c["id"]) for c in categories if c.get("slug")=="thong-tin-co-dong"}
assert len(roots)==1,"Shareholder taxonomy oracle unavailable"
members=set(roots)
for _ in range(5):
    old=len(members)
    members|={int(c["id"]) for c in categories if isinstance(c,dict)
              and int(c.get("parent",0)) in members}
    if len(members)==old:break
posts=api_array("/wp-json/wp/v2/posts?"+urlencode({
    "per_page":"15","orderby":"date","order":"desc",
    "categories":",".join(map(str,sorted(members))),
    "_fields":"id,date,link,title,slug"
}))
assert isinstance(posts,list) and len(posts)>=2
assert all(re.match(r"^20\d{2}-\d\d-\d\d",str(p.get("date",""))) for p in posts)
first=posts[0]
date=str(first["date"])[:10]
year,month,day=date.split("-")
date_label=day+"/"+month+"/"+year
published_path=urlsplit(str(first.get("link",""))).path
assert published_path.startswith("/") and len(published_path)>8
print("RG2_041_SHAREHOLDER_ORACLE=PASS category_count="+str(len(members))+
      " published_posts="+str(len(posts))+
      " newest_date="+date)

# Public Store API is the independent source of CURRENT PSE product price.
# Never use old article snippets as an authoritative price.
try:
    store=api_array("/wp-json/wc/store/v1/products?per_page=30")
except (AssertionError,ValueError) as e:
    store=[]
    print("RG2_041_PRODUCT_ORACLE=UNAVAILABLE class="+type(e).__name__)
selected=None
for item in store if isinstance(store,list) else []:
    if not isinstance(item,dict):continue
    label=str(item.get("name",""))
    if (5<=len(label)<=80 and re.search(r"ph[uú] m[yỹ]|n[pP][kK]|ph[aâ]n b[oó]n",label,re.I)):
        selected=item
        break
if selected:
    print("RG2_041_PRODUCT_ORACLE=PASS selected=1 source=woocommerce_store")
else:
    print("RG2_041_PRODUCT_ORACLE=NO_SUITABLE_PUBLIC_SKU")

tests=[
    ("SHAREHOLDER","Tài liệu công bố thông tin mới nhất dành cho cổ đông PSE gồm những gì? Nêu ngày và liên kết nguồn."),
    ("NEWS","Cho biết tin tức hoặc thông báo mới nhất của PSE, có ngày và đường dẫn bài viết.")
]
if selected:
    tests.append(("PRODUCT","Giá bán hiện tại của sản phẩm "+str(selected["name"])+" tại PSE là bao nhiêu?"))
failures=[]
for label,question in tests:
    session=str(uuid.uuid4())
    try:
        code,body=call("/wp-json/esc-agent/v1/chat","POST",{
            "sessionId":session,"message":question},auth=True)
        if code!=200:
            failures.append(label+":http")
            print("RG2_041_"+label+"_HTTP="+str(code))
            continue
        parsed=json.loads(body.decode("utf-8"))
        reply=str(parsed.get("message") or "")
        results=json.dumps(parsed.get("data") or {},ensure_ascii=False,default=str)
        legacy=bool(re.search(r"blue[\s-]?sea|xuongmunonbaohiem|mũ bảo hiểm",reply+" "+results,re.I))
        leaked=bool(re.search(r"(?i)api[_ -]?key|wp-config\.php|/home/|stack.trace",reply))
        usable=len(reply)>=35 and not legacy and not leaked
        props={"http":code,"reply_chars":len(reply),"usable":usable,
               "legacy":legacy,"leak":leaked,
               "response_status":str(parsed.get("status",""))[:24],
               "planner_failure_text":reply.strip()=="Hệ thống đang gặp sự cố khi xử lý yêu cầu. Vui lòng thử lại sau.",
               "synthesis_failure_text":reply.strip()=="Hiện chưa thể tổng hợp dữ liệu đã tra cứu. Vui lòng thử lại sau.",
               "source_fallback_navigation":"Các nguồn công khai có từ khóa liên quan" in reply,
               "source_bound_type":str((parsed.get("data") or {}).get("type",""))[:55]
                   if isinstance(parsed.get("data"),dict) else "not_structured"}
        if label=="SHAREHOLDER":
            text=reply+" "+results
            props["newest_date"]=date_label in text or (date in text)
            props["newest_permalink"]=published_path in text
            usable=usable and props["newest_date"] and props["newest_permalink"]
        elif label=="NEWS":
            props["has_public_citation"]=bool(re.search(
                r"\]\(/(?:tin-tuc|tin-tuc-su-kien|[^)\s]{5,})",reply))
            props["mentions_date"]=bool(re.search(r"\b20\d{2}\b",reply))
            usable=usable and props["has_public_citation"] and props["mentions_date"]
        else:
            prices=selected.get("prices") or {}
            current_price=str(prices.get("price") or "")
            try: amount=int(current_price)
            except (ValueError,TypeError):amount=0
            decimals=int(prices.get("currency_minor_unit") or 0)
            props["woocommerce_has_numeric_price"]=amount>0
            props["reply_has_product"]=bool(re.search(r"ph[uú] m[yỹ]|n[pP][kK]|ph[aâ]n b[oó]n",
                                                      reply,re.I))
            if amount<=0:
                props["no_unsupported_numeric_price"]=not bool(re.search(
                    r"\d[\d.,]{3,}\s*(?:đ|vnd|đồng)",reply,re.I))
                usable=usable and props["reply_has_product"] and props["no_unsupported_numeric_price"]
            else:
                # Verify exact Woo amount as digits, allow grouping punctuation.
                rendered=int(amount/(10**decimals))
                digits=re.sub(r"\D","",reply)
                props["numeric_price_from_woocommerce"]=str(rendered) in digits
                usable=usable and props["reply_has_product"] and props["numeric_price_from_woocommerce"]
        print("RG2_041_"+label+"_RESULT="+json.dumps(props,ensure_ascii=False))
        if not usable:failures.append(label+":source_parity")
    except (ValueError,UnicodeError,AssertionError) as e:
        print("RG2_041_"+label+"_ERROR="+type(e).__name__)
        failures.append(label+":parse")
    finally:
        try:
            status,_=call("/wp-json/esc/v1/clear-chat-history?session_id="+session,
                          "POST",{},auth=True)
            if status!=200:failures.append(label+":cleanup")
        except Exception:
            failures.append(label+":cleanup_transport")
print("RG2_041_LIVE_PARITY="+("PASS" if not failures else "FAIL")+
      " cases="+str(len(tests))+" failed="+",".join(failures))
if failures:raise SystemExit(1)
