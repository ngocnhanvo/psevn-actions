#!/usr/bin/env python3
"""PSE legacy .doc coverage: bounded READ-ONLY independent binary-format audit.

Enumerate document links only from authenticated, published WP source IDs.
No CMS edits, FTPS writes, file names/text/credentials in runner output.
"""
import collections
import ftplib
import hashlib
import io
import json
import os
import re
import secrets
import ssl
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

MAX_DOC_BYTES=16*1024*1024
MAX_DOC_LINKS=30
assert len(sys.argv)==2 and sys.argv[1] in ("selftest","audit","publish")
mode=sys.argv[1]
def safe_path(path):
    if not isinstance(path,str) or not path.startswith("/wp-content/uploads/"):
        raise ValueError("Not a WordPress public upload link")
    decoded=unquote(path)
    if (decoded!=path or ".." in path.split("/") or "//" in path
        or any(ord(x)<32 for x in path)
        or not re.fullmatch(r"/wp-content/uploads/[a-zA-Z0-9_./-]+\.doc",path,re.I)):
        raise ValueError("Unsafe or encoded legacy Word upload path")
    return path
def format_name(data):
    if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"): return "ole_binary"
    if data.lstrip(b"\xef\xbb\xbf \r\n\t").startswith(b"{\\rtf"): return "rtf"
    if data.startswith(b"PK\x03\x04"): return "zip_mislabeled"
    return "unknown_magic"

if sys.argv[1]=="selftest":
    assert safe_path("/wp-content/uploads/2025/12/report.doc")
    for bad in ("/wp-content/uploads/../secret.doc","/wp-content/uploads/a.docx",
                "//wp-content/uploads/a.doc","/wp-content/uploads/%2e%2e/a.doc",
                "/admin/file.doc","/wp-content/uploads/a.doc?query=x"):
        try: safe_path(bad)
        except ValueError: pass
        else: raise AssertionError("Unsafe legacy DOC origin admitted")
    assert format_name(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1tail")=="ole_binary"
    assert format_name(b"PK\x03\x04X")=="zip_mislabeled"
    print("RG2_DOC_ORIGIN_SELFTEST=PASS origin_safety=1 no_source_read=1")
    raise SystemExit(0)

data=json.loads(Path("pse-rag-auth-source-inventory.json").read_text())
assert data.get("complete") is True and data.get("source")=="wordpress-authenticated"
authoritative=data["authoritative_db"]
source={int(row["id"]):row for row in authoritative}
assert len(source)==len(authoritative)
pairs=[]
for kind in ("post","page","product"):
    ids=set(data["types"][kind])
    rows=data["details"][kind]
    assert set(map(int,rows))==ids
    for owner in ids:
        src=source[owner]
        if src.get("lang")!="vi": continue
        for link in rows[str(owner)].get("linked_document_urls",[]):
            if urlsplit(link).path.lower().endswith(".doc"):
                pairs.append((owner,safe_path(link)))
pairs=sorted(set(pairs))
assert len(pairs)<=MAX_DOC_LINKS and len(pairs)>0,"Unexpected DOC source count"
assert len(source)==sum(len(data["types"][k]) for k in ("post","page","product"))

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        key,val=line.split("=",1)
        if key=="WC_URL":config[key]=val.strip().strip("'\"")
wp=urlsplit(config.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.port in (None,443) and wp.path in ("","/")
assert not wp.username and not wp.password and not wp.query
target=os.environ.get("FTP_SERVER","")
ft=urlsplit(target if "://" in target else "ftps://"+target)
assert ft.scheme in ("ftp","ftps") and ft.hostname and ft.port in (None,21)
assert ft.path in ("","/") and not ft.username and not ft.password
root="/domains/"+wp.hostname+"/public_html"
classification=collections.Counter()
unique={}
prepared=[]
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ft.hostname,ft.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    for owner,path in pairs:
        if path in unique:
            classification["same_file_multiple_published_owners"]+=1
            continue
        cap=io.BytesIO()
        def recv(chunk):
            if cap.tell()+len(chunk)>MAX_DOC_BYTES:
                raise ValueError("Legacy DOC original exceeds reviewed byte cap")
            cap.write(chunk)
        try:
            ftp.retrbinary("RETR "+root+path,recv,blocksize=65536)
        except ftplib.error_perm as exc:
            if str(exc).startswith("550"):
                classification["ftp_not_readable_or_missing"]+=1
                unique[path]=None
                continue
            raise
        raw=cap.getvalue()
        if not raw:
            classification["empty_binary"]+=1
            unique[path]=None
            continue
        digest=hashlib.sha256(raw).hexdigest()
        kind=format_name(raw[:1024])
        classification["format:"+kind]+=1
        unique[path]=digest
        if kind!="ole_binary":
            classification["not_antiword_compatible"]+=1
            continue
        with tempfile.TemporaryDirectory(prefix="pse-doc-audit-") as tmp:
            file=Path(tmp)/"source.doc"
            file.write_bytes(raw)
            try:
                p=subprocess.run(["antiword","-m","UTF-8.txt",str(file)],
                                 capture_output=True,timeout=45,check=False)
            except subprocess.TimeoutExpired:
                classification["antiword_timeout"]+=1
                continue
            if p.returncode!=0:
                classification["antiword_failure"]+=1
                continue
            if len(p.stdout)>180000:
                classification["sidecar_over_180k"]+=1
                continue
            decoded=p.stdout.decode("utf-8","replace")
            if decoded.count("\ufffd")>max(8,len(decoded)//500):
                classification["encoding_unverified"]+=1
                continue
            letters=len(re.findall(r"[A-Za-zÀ-ỹ]{3,}",decoded))
            if len(decoded.strip())<200 or letters<20:
                classification["antiword_text_unusable"]+=1
            else:
                classification["offline_transcript_usable"]+=1
                if mode=="publish":
                    normalized=re.sub(r"[\x00-\x08\x0b\x0e-\x1f\x7f]"," ",decoded)
                    payload=(normalized.replace("\r\n","\n").strip()+"\n").encode("utf-8")
                    if not 400 <= len(payload) <= 180000:
                        raise ValueError("DOC private transcript outside verified text limits")
                    prepared.append((owner,path,digest,len(raw),payload))

if mode=="publish":
    # The precise eight original linked OLE DOCs were independently proven
    # by 49299305421 / 49300361481. Fail closed on any changed source set.
    if not (len(pairs)==8 and len(unique)==8 and len(prepared)==8 and
            classification["offline_transcript_usable"]==8):
        raise RuntimeError("Legacy DOC source drift: decline private publish")
    private="/domains/"+wp.hostname+"/.pse-rag-index"
    staged=[]
    for owner,path,digest,size,body in prepared:
        # Each source must still be backed by this owner's exact private
        # extraction failure SHA, not merely a similarly named public URL.
        with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as check:
            check.connect(ft.hostname,ft.port or 21)
            check.auth()
            check.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
            check.prot_p()
            meta=io.BytesIO()
            def receive_meta(chunk):
                if meta.tell()+len(chunk)>80000:
                    raise ValueError("Private owner audit exceeds metadata cap")
                meta.write(chunk)
            check.retrbinary("RETR "+private+"/source-status/"+str(owner)+".json",
                             receive_meta,blocksize=8192)
        state=json.loads(meta.getvalue())
        if not isinstance(state,dict) or int(state.get("post_id",0))!=owner:
            raise RuntimeError("DOC published owner source state mismatch")
        if not any(isinstance(row,dict)
                   and row.get("reason")=="extraction_failed"
                   and row.get("source_sha256")==digest
                   for row in state.get("failed_documents",[])):
            raise RuntimeError("DOC original SHA not proven by owner failure record")
        staged.append((owner,path,digest,size,body))
    def ftp_existing(ftp,remote,cap):
        out=io.BytesIO()
        def recv(chunk):
            if out.tell()+len(chunk)>cap: raise ValueError("Private DOC readback exceeds cap")
            out.write(chunk)
        try: ftp.retrbinary("RETR "+remote,recv,blocksize=8192)
        except ftplib.error_perm as e:
            if str(e).startswith("550"):return None
            raise
        return out.getvalue()
    def immutable_publish(ftp,remote,payload,cap):
        before=ftp_existing(ftp,remote,cap)
        if before is not None:
            if before != payload:
                raise RuntimeError("Conflicting existing private DOC sidecar or receipt")
            return False
        temp=remote+".tmp-"+secrets.token_hex(8)
        try:
            ftp.storbinary("STOR "+temp,io.BytesIO(payload),blocksize=8192)
            if ftp_existing(ftp,temp,cap)!=payload:
                raise RuntimeError("Staged private DOC content readback mismatch")
            if ftp_existing(ftp,remote,cap) is not None:
                raise RuntimeError("Concurrent private DOC source mutation")
            ftp.rename(temp,remote)
        finally:
            try: ftp.delete(temp)
            except ftplib.all_errors:pass
        if ftp_existing(ftp,remote,cap)!=payload:
            raise RuntimeError("Published private DOC source readback mismatch")
        return True
    writes=0
    receipts=0
    with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as publish:
        publish.connect(ft.hostname,ft.port or 21)
        publish.auth()
        publish.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
        publish.prot_p()
        for folder in (private+"/ocr",private+"/doc-ready"):
            try: publish.mkd(folder)
            except ftplib.error_perm as exc:
                if not str(exc).startswith("550"):raise
        for owner,path,digest,size,body in staged:
            sidecar=private+"/ocr/"+digest+".txt"
            if immutable_publish(publish,sidecar,body,180000):
                writes+=1
            receipt={
                "version":1,"source_post_id":owner,"locale":"vi",
                "public_url":path,"sha256":digest,"bytes":size,
                "reason":"legacy_doc_transcript_ready",
            }
            data=json.dumps(receipt,sort_keys=True,separators=(",",":")).encode("utf-8")
            dest=private+"/doc-ready/"+digest+"-"+str(owner)+".json"
            if immutable_publish(publish,dest,data,2500):
                receipts+=1
    print("RG2_017_PRIVATE_DOC_SIDECARS=PASS owners=8 sha_bound=8 "+
          "new_text_files="+str(writes)+" new_receipts="+str(receipts)+
          " readback=1 public_upload_writes=0 cms_writes=0")

print("RG2_017_LEGACY_DOC_READONLY_AUDIT="+json.dumps({
    "published_vi_owner_links":len(pairs),
    "distinct_public_binary_paths":len(unique),
    "classified":dict(sorted(classification.items())),
    "content_logged":False,
    "ftps_writes":0 if mode=="audit" else (writes+receipts),
    "cms_writes":0,
},sort_keys=True))
print("RG2_017_DOC_ORIGIN_SOURCE=AUTHENTICATED_PUBLISHED "+
      ("READ_ONLY=PASS" if mode=="audit" else "PRIVATE_SHA_PUBLISH=PASS"))
