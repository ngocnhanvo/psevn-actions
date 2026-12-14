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
import ssl
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

MAX_DOC_BYTES=16*1024*1024
MAX_DOC_LINKS=30
assert len(sys.argv)==2 and sys.argv[1] in ("selftest","audit")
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
print("RG2_017_LEGACY_DOC_READONLY_AUDIT="+json.dumps({
    "published_vi_owner_links":len(pairs),
    "distinct_public_binary_paths":len(unique),
    "classified":dict(sorted(classification.items())),
    "content_logged":False,
    "ftps_writes":0,
    "cms_writes":0,
},sort_keys=True))
print("RG2_017_DOC_ORIGIN_SOURCE=AUTHENTICATED_PUBLISHED READ_ONLY=PASS")
