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
try:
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
    for xtype in ("posts","pages"):
        seen=0
        for page in range(1,101):
            try:r,total=fetch(base+"/wp-json/wp/v2/"+xtype+"?per_page=100&page="+str(page)+"&_fields=id,slug,status,date,content,link,title")
            except Exception as e:
                if seen==0:print("RG2_AUDIT_WP_"+xtype.upper()+"_ERROR="+type(e).__name__)
                break
            seen+=len(r)
            if len(r)<100:break
        print("RG2_AUDIT_WP_"+xtype.upper()+"_PUBLIC="+str(seen))
    # Search source post and exact public attachment, irrespective of upload folder year.
    arr,_=fetch(base+"/wp-json/wp/v2/posts?search="+urllib.parse.quote("Báo cáo tài chính Quý 3/2025")+"&per_page=100&_fields=id,title,content,slug,link")
    print("RG2_AUDIT_2025_MATCHING_POSTS="+str(len(arr)))
    for post in arr[:10]:
        t=re.sub("<[^>]+>","",post.get("title",{}).get("rendered",""))
        if "2025" not in t or not re.search(r"(quý|quy|q)\\s*3",t,re.I):continue
        pid=post["id"]
        body=post.get("content",{}).get("rendered","")
        urls=re.findall(r"(?:https?://[^\\s\"'<>]+|/wp-content/uploads/[^\\s\"'<>]+)\\.pdf(?:\\?[^\"'<>\\s]*)?",body,re.I)
        print("RG2_AUDIT_2025_POST_ID="+str(pid))
        print("RG2_AUDIT_2025_POST_BODY_LEN="+str(len(body)))
        print("RG2_AUDIT_2025_POST_PDF_LINKS="+str(len(urls)))
        for link in urls[:12]:
            rel=urllib.parse.urlsplit(link).path
            print("RG2_AUDIT_2025_LINK_BASENAME="+rel.rsplit("/",1)[-1][:100])
            print("RG2_AUDIT_2025_LINK_IN_INDEX="+str(rel in indexurls).lower())
        owned=[z for z in docmeta if str(z.get("id",""))==str(pid) or str(z.get("id","")).startswith("media-"+str(pid)+"-")]
        print("RG2_AUDIT_2025_POST_DOC_RECORDS="+str(len(owned)))
        for z in owned[:10]:
            print("RG2_AUDIT_2025_POST_DOC_KIND="+str(z.get("type",""))+" len="+str(len(z.get("content","")))+
                  " url="+str(z.get("url","")).rsplit("/",1)[-1][:100])
    target="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
    print("RG2_AUDIT_TARGET_PDF_INDEXED="+str(target in indexurls).lower())
    for p in (public+target,"/domains/"+origin.hostname+"/public_html"+target):
        try:
            size=ftp.size(p)
            print("RG2_AUDIT_TARGET_PDF_WP_DISK_BYTES="+str(size))
            break
        except ftplib.all_errors:
            print("RG2_AUDIT_TARGET_PDF_WP_DISK_UNAVAILABLE=true")
    print("RG2_AUDIT_P0_READONLY=PASS")
finally:
    ftp.quit()
