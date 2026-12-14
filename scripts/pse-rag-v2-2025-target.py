#!/usr/bin/env python3
"""Tiny read-only trace: PSE Q3 2025 published post -> original PDF -> WP disk -> index.
No prompts/LLM, no content body logged.
"""
import ftplib,gzip,io,json,os,re,ssl
from urllib.parse import urlsplit,quote
from urllib.request import Request,urlopen
env={}
for l in os.environ["ENV_FILE"].splitlines():
    if "=" in l:
        k,v=l.strip().removeprefix("export ").split("=",1)
        if k in ("WC_URL",):env[k]=v.strip().strip("'\"")
wp=urlsplit(env.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com") and wp.path in ("","/")
origin=wp.scheme+"://"+wp.netloc
slug="20251016-cbtt-bao-cao-tai-chinh-quy-3-2025-va-giai-trinh-chenh-lech-lnst-so-voi-cung-ky"
path="/wp-json/wp/v2/posts?slug="+quote(slug)+"&_fields=id,title,content,slug,link,acf,meta,modified,status"
try:
    with urlopen(Request(origin+path,headers={"Accept":"application/json","User-Agent":"PSE-RAG-V2-Focused/1.0"}),timeout=8) as res:
        posts=json.loads(res.read(200000))
except (OSError,TimeoutError) as exc:
    posts=[]
    print("RG2_TARGET_WP_PUBLIC_REST_UNAVAILABLE="+type(exc).__name__)
print("RG2_TARGET_POSTS="+str(len(posts)))
target="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
for p in posts:
    body=(p.get("content") or {}).get("rendered","")
    print("RG2_TARGET_POST_ID="+str(p.get("id")))
    print("RG2_TARGET_BODY_CHARS="+str(len(body)))
    print("RG2_TARGET_PDF_NAMED="+str("pse-legacy-a76dc497f143887c" in body).lower())
    print("RG2_TARGET_PDF_LINKS="+str(len(re.findall(r"\\.pdf",body,re.I))))
    print("RG2_TARGET_LINK_FORMATS="+str(len(re.findall(r"wp-content/uploads/",body,re.I))))
    # Public REST may omit unregistered/hidden ACF post meta entirely.
    # A missing field in this REST projection is NOT proof of missing DB meta.
    acf=p.get("acf")
    meta=p.get("meta")
    langacf=acf.get("product_lang") if isinstance(acf,dict) else None
    langmeta=meta.get("product_lang") if isinstance(meta,dict) else None
    print("RG2_TARGET_REST_ACF_LOCALE="+str(langacf if langacf in ("vi","en") else "not_exposed_or_invalid"))
    print("RG2_TARGET_REST_META_LOCALE="+str(langmeta if langmeta in ("vi","en") else "not_exposed_or_invalid"))
    print("RG2_TARGET_REST_STATUS="+str(p.get("status","unknown"))[:30])
    print("RG2_TARGET_REST_MODIFIED="+str(p.get("modified","unknown"))[:30])
    # Text and the two distinct published PDF links are the semantic oracle.
    # TinyMCE may remove redundant empty <a> wrappers when saving ACF.
    from html.parser import HTMLParser
    class VisibleSource(HTMLParser):
        def __init__(self):
            super().__init__()
            self.words=[]
            self.links=[]
        def handle_data(self,text):
            self.words.append(text)
        def handle_starttag(self,tag,attrs):
            if tag=="a":
                self.links.extend(v for k,v in attrs if k=="href")
    viewer=VisibleSource()
    viewer.feed(body)
    rendered=" ".join(" ".join(viewer.words).split())
    expected="Thông tin chi tiết xem file đính kèm: CV-87-DNB-HDQT-CBTT BCTC quý 3 năm 2025 HDQT-giải trình lợi nhuạn sau thuế Quý 3 năm 2025 chênh lệch so với thực hiện cùng kỳ"
    expected_urls={
        "/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf",
        "/wp-content/uploads/2026/10/pse-legacy-54140411b7712416.pdf",
    }
    semantic_pass=rendered==expected and set(viewer.links)==expected_urls
    print("RG2_TARGET_VISIBLE_SOURCE_SEMANTICS="+("PASS" if semantic_pass else "FAIL"))
    if not semantic_pass:
        raise AssertionError("Published 2025 article visible text/PDF links changed unexpectedly")
ftpserver=os.environ["FTP_SERVER"]
if "://" in ftpserver:ftpserver=urlsplit(ftpserver).hostname
# Test a *second approved route* only: same verified PSE HTTPS host via
# the already configured PSE FTPS server IPv4. DNS override does NOT disable
# TLS verification, does not use credentials, and performs public GET only.
# This distinguishes blocked public DNS routing from unavailable WP service.
import socket,subprocess
try:
    ftp_ip = socket.getaddrinfo(ftpserver,None,family=socket.AF_INET)[0][4][0]
    result=subprocess.run([
        "curl","--silent","--show-error","--http1.1","--ipv4",
        "--connect-timeout","5","--max-time","12","--max-filesize","200000",
        "--resolve",wp.hostname+":443:"+ftp_ip,
        "--header","Accept: application/json",
        "--header","User-Agent: PSE-RAG-Authorized-Origin-ReadOnly/1.0",
        "--write-out","\\nRG2_CANDIDATE_HTTP=%{http_code}",
        origin+path,
    ],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=False)
    data,_,http=result.stdout.rpartition(b"\\nRG2_CANDIDATE_HTTP=")
    print("RG2_WP_VIA_FTPS_HOST_TLS_VALID="+str(result.returncode==0).lower())
    print("RG2_WP_VIA_FTPS_HOST_HTTP="+http.decode("ascii","replace")[:3])
    if result.returncode==0 and http==b"200":
        found=json.loads(data)
        if isinstance(found,list):
            print("RG2_WP_VIA_FTPS_HOST_POSTS="+str(len(found)))
            for item in found[:3]:
                print("RG2_WP_VIA_FTPS_HOST_POST_ID="+str(item.get("id","unknown")))
                print("RG2_WP_VIA_FTPS_HOST_LINKED_PDF="+str(
                    "pse-legacy-a76dc497f143887c" in str((item.get("content") or {}).get("rendered",""))).lower())
except (OSError,ValueError,subprocess.TimeoutExpired,socket.gaierror) as exc:
    print("RG2_WP_VIA_FTPS_HOST=UNAVAILABLE_"+type(exc).__name__)
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ftpserver,21);ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);ftp.prot_p()
    base="/domains/"+wp.hostname
    try:
        n=ftp.size(base+"/public_html"+target)
        print("RG2_TARGET_WP_LOCAL_BYTES="+str(n))
    except ftplib.all_errors as exc:
        print("RG2_TARGET_WP_LOCAL_FILE=UNAVAILABLE")
    idx=io.BytesIO()
    ftp.retrbinary("RETR "+base+"/.pse-rag-index/search-vi.json.gz",idx.write)
    data=json.loads(gzip.decompress(idx.getvalue()))
    matches=[(k,v) for k,v in data.get("chunks",{}).items() if target==v.get("url","")]
    print("RG2_TARGET_INDEX_CHUNKS="+str(len(matches)))
    for p in posts[:2]:
        posturl="/"+slug+"/"
        hits=[v for v in data.get("chunks",{}).values() if slug in str(v.get("url",""))]
        print("RG2_TARGET_POST_INDEX_CHUNKS="+str(len(hits)))
    # P0.3: inspect the EXACT private indexer's source ID, not the legacy
    # Joomla migration state. Only boolean/count/status labels are logged.
    # FTP reads are bounded and never display article, PDF or secret bytes.
    def private_json(relative,limit=65536):
        buf=io.BytesIO()
        try:
            ftp.retrbinary("RETR "+base+"/.pse-rag-index/"+relative,
                           lambda chunk: (buf.write(chunk) if buf.tell()+len(chunk)<=limit
                               else (_ for _ in ()).throw(ValueError("private metadata too large"))),
                           blocksize=8192)
        except ftplib.error_perm as exc:
            if str(exc).startswith(("550","450")):return None
            raise
        value=json.loads(buf.getvalue())
        return value if isinstance(value,dict) else None
    ready=private_json("ready.json")
    status=private_json("source-status/77294.json")
    record=private_json("docs/77294.json",limit=524288)
    # Count presence of private source manifests before interpreting an
    # absent individual ID. A v6 build that wrote none cannot prove why the
    # 2025 post was omitted.
    try:
        names=ftp.nlst(base+"/.pse-rag-index/source-status")
        verified=[name for name in names if re.search(r"/[0-9]+\\.json$",name)]
        print("RG2_SOURCE_AUDIT_MANIFEST_COUNT="+str(len(verified)))
        print("RG2_SOURCE_AUDIT_MANIFESTS_PRESENT="+str(len(verified)>0).lower())
    except ftplib.all_errors:
        print("RG2_SOURCE_AUDIT_MANIFEST_COUNT=UNAVAILABLE")
    print("RG2_SOURCE77294_STATUS_EXISTS="+str(status is not None).lower())
    if status is not None:
        print("RG2_SOURCE77294_INDEXER_STATE="+str(status.get("state","unknown"))[:60])
        for field in ("indexed_post","document_count","ocr_pending","failed_document_count","source_complete"):
            print("RG2_SOURCE77294_"+field.upper()+"="+str(status.get(field,"unknown"))[:15])
        print("RG2_SOURCE77294_FAILED_REASONS="+json.dumps(sorted({
            str(v.get("reason","unknown"))[:40] for v in status.get("failed_documents",[])
            if isinstance(v,dict)
        })))
        print("RG2_SOURCE77294_LAST_INDEXER_CHECK="+str(status.get("checked_at","unknown"))[:35])
    print("RG2_SOURCE77294_LIVE_DOC_EXISTS="+str(record is not None).lower())
    if record is not None:
        print("RG2_SOURCE77294_RECORD_LANGUAGE="+str(record.get("lang","unknown"))[:8])
        print("RG2_SOURCE77294_RECORD_TYPE="+str(record.get("type","unknown"))[:20])
        print("RG2_SOURCE77294_RECORD_PUBLIC_URL_MATCH="+str(slug in str(record.get("url",""))).lower())
    if ready is not None:
        print("RG2_SOURCE77294_READY_VERSION="+str(ready.get("document_index_version","unknown")))
        print("RG2_SOURCE77294_READY_GENERATION_EXISTS="+str(bool(ready.get("generation"))).lower())
    try:
        private_files=ftp.nlst(base+"/.pse-rag-index/docs")
        exact_owned=[v for v in private_files if re.search(r"/media-77294-[^/]*\\.json$",v)]
        print("RG2_SOURCE77294_OWNED_MEDIA_FILES="+str(len(exact_owned)))
    except ftplib.all_errors as exc:
        print("RG2_SOURCE77294_OWNED_MEDIA_FILES=UNAVAILABLE")
    try:
        qfiles=ftp.nlst(base+"/.pse-rag-index/ocr-queue")
        owned=[v for v in qfiles if v.endswith("-77294.json")]
        print("RG2_SOURCE77294_OCR_QUEUE_FILES="+str(len(owned)))
        # Read only exact published owner metadata. Do not print private paths,
        # document content or raw source hashes in public Actions logs.
        matches=0
        sidecars=0
        for qfile in owned:
            metadata=private_json("ocr-queue/"+qfile.rsplit("/",1)[-1],limit=4096)
            if not isinstance(metadata,dict):continue
            digest=str(metadata.get("sha256",""))
            valid=metadata.get("source_post_id")==77294 and metadata.get("locale")=="vi" \
                and metadata.get("public_url")==target \
                and re.fullmatch(r"[a-f0-9]{64}",digest) is not None \
                and 0 < int(metadata.get("bytes") or 0) <= 16777216 \
                and qfile.endswith("/"+digest+"-77294.json")
            if not valid:continue
            matches+=1
            try:
                ftp.size(base+"/.pse-rag-index/ocr/"+digest+".txt")
            except ftplib.error_perm as e:
                if not str(e).startswith(("550","450")):raise
            else:
                sidecars+=1
        print("RG2_SOURCE77294_ORIGINAL_PDF_QUEUED="+str(matches>0).lower())
        print("RG2_SOURCE77294_ORIGINAL_PDF_OCR_SIDECAR="+str(sidecars>0).lower())
    except ftplib.all_errors:
        print("RG2_SOURCE77294_OCR_QUEUE_FILES=UNAVAILABLE")
    # The private source-status report reflects a previous indexing attempt.
    # It is NOT a current authenticated wp_posts post_status/product_lang read.
    print("RG2_SOURCE77294_CURRENT_WP_STATUS=NOT_VERIFIED_BY_FTPS")
    print("RG2_SOURCE77294_CURRENT_WP_LANGUAGE=NOT_VERIFIED_BY_FTPS")
print("RG2_TARGET_READONLY=PASS")
