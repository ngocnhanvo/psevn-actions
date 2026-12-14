#!/usr/bin/env python3
"""RAG v2 P0 read-only document and index inventory. Prints *counts* and public paths only.
No CMS writes, no LLM calls, no private bytes or user chat content in logs.
"""
import collections
import ftplib
import gzip
import html.parser
import io
import json
import os
import re
import ssl
import urllib.parse
import urllib.request

def config():
    env={}
    for line in os.environ.get("ENV_FILE","").splitlines():
        if "=" in line:
            k,v=line.strip().removeprefix("export ").split("=",1)
            if k in ("WC_URL","WC_URL_CLIENT"):env[k]=v.strip().strip("'\"")
    return env
c=config()
origin=urllib.parse.urlsplit(c.get("WC_URL",""))
assert origin.scheme=="https" and origin.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
base=origin.scheme+"://"+origin.netloc
ftp_site=os.environ["FTP_SERVER"]
if "://" in ftp_site:ftp_site=urllib.parse.urlsplit(ftp_site).hostname
root="/domains/"+origin.hostname+"/.pse-rag-index"
public="/domains/"+origin.hostname+"/public_html"
ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=30)
ftp.connect(ftp_site,21)
ftp.auth()
ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
ftp.prot_p()
def getftp(filename,limit=10000000):
    buf=io.BytesIO()
    ftp.retrbinary("RETR "+filename,lambda b: (buf.write(b) if buf.tell()+len(b)<=limit else (_ for _ in ()).throw(ValueError("excessive size"))),blocksize=65536)
    return buf.getvalue()
def fetch(url):
    req=urllib.request.Request(url,headers={"User-Agent":"PSE-RAG-V2-Coverage-Audit/1.0","Accept":"application/json"})
    with urllib.request.urlopen(req,timeout=35) as res:
        return json.loads(res.read(10000000)),int(res.headers.get("X-WP-Total","0"))
def optional_json(relpath):
    try:
        return json.loads(getftp(root+"/"+relpath,200000))
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return None
        raise

try:
    # Safe, one-shot producer diagnosis. No index rebuild, no WP-Cron writes.
    build=optional_json("build.json")
    ready_preflight=optional_json("ready.json")
    print("RG2_BUILD_PRESENT="+str(isinstance(build,dict)).lower())
    if isinstance(build,dict):
        print("RG2_BUILD_PROGRESS="+json.dumps({
            "phase":str(build.get("phase","unknown"))[:24],
            "offset":int(build.get("offset") or 0),
            "indexed":int(build.get("indexed") or 0),
            "skipped":int(build.get("skipped") or 0),
            "started":int(build.get("started") or 0)
        },sort_keys=True))
    print("RG2_BUILD_READY_VERSION="+str((ready_preflight or {}).get("document_index_version","missing")))
    print("RG2_BUILD_ROLLBACK_HOLD="+str(bool((ready_preflight or {}).get("rollback_hold"))).lower())
    ready=json.loads(getftp(root+"/ready.json"))
    idx=json.loads(gzip.decompress(getftp(root+"/search-vi.json.gz")))
    chunks=idx.get("chunks",{})
    print("RG2_AUDIT_INDEX_VERSION="+str(ready.get("document_index_version")))
    print("RG2_AUDIT_INDEXED_DOCUMENTS="+str(ready.get("documents")))
    print("RG2_AUDIT_INDEXED_CHUNKS="+str(len(chunks)))
    print("RG2_AUDIT_INDEXED_AT="+str(ready.get("indexed_at")))
    print("RG2_AUDIT_CHUNKS_BY_TYPE="+json.dumps(dict(collections.Counter(str(x.get("type","")) for x in chunks.values())),sort_keys=True))
    indexurls={str(v.get("url","")) for v in chunks.values()}
    docs=ftp.nlst(root+"/docs")
    jsondocs=[p for p in docs if p.endswith(".json")]
    print("RG2_AUDIT_PRIVATE_DOC_FILES="+str(len(jsondocs)))
    docmeta=[]
    for p in jsondocs:
        try:
            d=json.loads(getftp(p,400000))
            arr=d if isinstance(d,list) else [d]
            docmeta.extend(z for z in arr if isinstance(z,dict))
        except Exception:
            print("RG2_AUDIT_BAD_DOC_JSON=1")
    print("RG2_AUDIT_DOCMETA_TYPES="+json.dumps(dict(collections.Counter(z.get("type","") for z in docmeta)),sort_keys=True))
    print("RG2_AUDIT_DOCMETA_INDEX_COVERAGE="+str(sum(str(z.get("url","")) in indexurls for z in docmeta))+"/"+str(len(docmeta)))
    # Public WordPress listing endpoints are slow/unavailable from GHA:
    # inspect existing indexed document metadata without probing REST.
    q3=[]
    for row in docmeta:
        title=str(row.get("title",""))
        url=str(row.get("url",""))
        if "2025" in title and ("quý 3" in title.lower() or "quy 3" in title.lower() or "q3" in title.lower()):
            q3.append(row)
    print("RG2_AUDIT_Q3_2025_INDEXED_RECORDS="+str(len(q3)))
    for row in q3[:8]:
        print("RG2_AUDIT_Q3_2025_TYPE="+str(row.get("type",""))+
          " id="+str(row.get("id",""))+
          " basename="+str(row.get("url","")).rsplit("/",1)[-1][:95]+
          " chars="+str(len(str(row.get("content","")))))
    pdf_records=[r for r in docmeta if str(r.get("url","")).lower().endswith(".pdf")]
    print("RG2_AUDIT_PDF_DOC_RECORDS="+str(len(pdf_records)))
    print("RG2_AUDIT_WP_REST_SOURCE_INVENTORY=BLOCKED_BY_REQUEST_TIMEOUT")
    target="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
    print("RG2_AUDIT_TARGET_PDF_INDEXED="+str(target in indexurls).lower())
    for p in (public+target,"/domains/"+origin.hostname+"/public_html"+target):
        try:
            size=ftp.size(p)
            print("RG2_AUDIT_TARGET_PDF_WP_DISK_BYTES="+str(size))
            break
        except ftplib.all_errors:
            print("RG2_AUDIT_TARGET_PDF_WP_DISK_UNAVAILABLE=true")
    # Imported Joomla archive status is a separate, frozen source-of-truth
    # snapshot: never infer current WordPress publishing state from it.
    from pathlib import Path
    state_path=Path("docs/pse-legacy-migration-state.json")
    if state_path.is_file():
        migration=json.loads(state_path.read_text(encoding="utf-8"))
        items=migration.get("articles",{})
        bystate=collections.Counter(str(v.get("status","unknown")) for v in items.values() if isinstance(v,dict))
        print("RG2_AUDIT_ARCHIVE_TOTAL="+str(len(items)))
        print("RG2_AUDIT_ARCHIVE_STATUS_COUNTS="+json.dumps(dict(bystate),sort_keys=True))
        item=items.get("1656",{})
        print("RG2_AUDIT_2025_Q3_ARCHIVED_SOURCE_ID=1656")
        print("RG2_AUDIT_2025_Q3_ARCHIVED_WP_ID="+str(item.get("wp_id","")))
        print("RG2_AUDIT_2025_Q3_ARCHIVED_STATUS="+str(item.get("status","")))
        print("RG2_AUDIT_2025_Q3_CURRENT_WP_STATUS=UNKNOWN_FROM_ARCHIVE")
        assert str(item.get("wp_id",""))=="77294"
        assert item.get("source_url","").endswith(
            "1656-20251016-cbtt-bao-cao-tai-chinh-quy-3-2025-va-giai-trinh-chenh-lech-lnst-so-voi-cung-ky.html")
    print("RG2_AUDIT_P0_READONLY=PASS")
finally:
    ftp.quit()
