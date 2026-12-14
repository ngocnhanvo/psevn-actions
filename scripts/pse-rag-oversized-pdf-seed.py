#!/usr/bin/env python3
"""PSE-only source-verified oversized PDF OCR queue seeding.

Only this tiny private queue is written: never CMS posts/media or public uploads.
Requires independently authenticated WordPress source inventory and the EXACT
already deployed RAG document-reader blob with large-PDF sidecar support.
"""
import datetime
import ftplib
import gzip
import hashlib
import io
import json
import os
import re
import secrets
import ssl
from pathlib import Path
from urllib.parse import urlsplit

EXPECTED_PHP_BLOB="16d9cd85810676afb4c57138ab0866ec5684c446"
EXPECTED_PHP_SOURCE="b3f131a1c598fdf1eb736aac7d48c06357989e51"
MIN_BYTES=16777216
MAX_BYTES=67108864
MAX_TOTAL_BYTES=512*1024*1024
MAX_FILES=16
MIN_ROOT="/wp-content/uploads/"
request=json.loads(Path(".pse-rag-large-pdf-seed-request").read_text())
assert request=={
  "project":"pse.vn",
  "php_sha":EXPECTED_PHP_SOURCE,
  "scope":"sha_verified_oversized_pdf_only",
  "max_files":MAX_FILES,
}, "Unapproved or stale write request"
inventory=json.loads(Path("pse-rag-auth-source-inventory.json").read_text())
assert inventory.get("source")=="wordpress-authenticated" and inventory.get("complete") is True
ids=inventory.get("types") or {}
assert set(ids)=={"post","page","product"} and 100<=sum(map(len,ids.values()))<=1000
assert all(isinstance(a,list) and all(isinstance(i,int) and i>0 for i in a) for a in ids.values())
rows=inventory.get("authoritative_db") or []
assert len(rows)==sum(map(len,ids.values()))
sources={int(row["id"]):row for row in rows}
assert len(sources)==len(rows) and set(sources)==set().union(*map(set,ids.values()))
assert all(str(x.get("lang")) in ("vi","en","invalid","missing") for x in sources.values())
details=inventory.get("details") or {}
assert all(len(details[k])==len(ids[k]) for k in ids)

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        key,val=line.split("=",1)
        if key in ("WC_URL","WC_URL_CLIENT"):
            config[key]=val.strip().strip("\"'")
wp=urlsplit(config.get("WC_URL",""))
site=urlsplit(config.get("WC_URL_CLIENT",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.port in (None,443) and wp.path in ("","/") and not wp.username and not wp.password
assert site.scheme=="https" and site.hostname=="pse.vn"
assert site.port in (None,443) and site.path in ("","/") and not site.username and not site.password
raw=os.environ.get("FTP_SERVER","")
u=urlsplit(raw if "://" in raw else "ftps://"+raw)
assert u.scheme in ("ftp","ftps") and u.hostname and u.port in (None,21)
assert u.path in ("","/") and not u.username and not u.password
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
root="/domains/"+wp.hostname
private=root+"/.pse-rag-index"
queue=private+"/ocr-queue"
uploads=root+"/public_html"
def valid_url(path):
    return (isinstance(path,str)
        and re.fullmatch(r"/wp-content/uploads/[a-zA-Z0-9_./-]+\.pdf",path,re.I)
        and ".." not in path.split("/") and "//" not in path
        and len(path)<=425)

def canonical_blob(raw):
    raw=raw.replace(b"\r\n",b"\n")
    return hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\x00"+raw).hexdigest()

ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=40)
try:
    ftp.connect(u.hostname,u.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    ftp.voidcmd("TYPE I")
    def read(rel,limit=200000):
        output=io.BytesIO()
        def receive(part):
            if output.tell()+len(part)>limit:
                raise ValueError("Private PDF seed read cap exceeded")
            output.write(part)
        ftp.retrbinary("RETR "+rel,receive,blocksize=65536)
        return output.getvalue()
    def existing(path,cap=2500):
        try:return read(path,cap)
        except ftplib.error_perm as exc:
            if str(exc).startswith("550"):return None
            raise
    remote=read(uploads+"/wp-content/mu-plugins/pse-agent-rag-documents.php",110000)
    assert canonical_blob(remote)==EXPECTED_PHP_BLOB,(
        "PSE large-PDF WordPress importer not independently deployed; refuse queue writes")
    ready=json.loads(read(private+"/ready.json",200000))
    assert int(ready.get("document_index_version",0))==7
    generation=ready.get("generation","")
    assert re.fullmatch(r"[0-9]{14}-[a-f0-9]{12}",generation)
    compressed=read(private+"/generations/"+generation+"/search-vi.json.gz",16000000)
    with gzip.GzipFile(fileobj=io.BytesIO(compressed)) as zipped:
        index_bytes=zipped.read(90000000)
        assert len(index_bytes)<90000000,"Private index unexpectedly large"
        assert not zipped.read(1),"Private index outside decompression budget"
    index=json.loads(index_bytes)
    assert index.get("locale")=="vi" and isinstance(index.get("chunks"),dict)
    indexed={str(x.get("url","")) for x in index["chunks"].values()
             if isinstance(x,dict) and x.get("type")=="document"}
    assert len(indexed)>=80,"Published index missing too many documents"

    candidates=set()
    unsupported=0
    for kind in ("post","page","product"):
        for owner in ids[kind]:
            if str(sources[owner].get("lang"))!="vi":
                continue
            detail=details[kind][str(owner)]
            links=detail.get("linked_document_urls") or []
            provenance=detail.get("linked_document_sources") or {}
            assert isinstance(links,list) and isinstance(provenance,dict)
            for path in links:
                if not isinstance(path,str) or path in indexed or not path.lower().endswith(".pdf"):
                    continue
                if "content" not in (provenance.get(path) or []):
                    continue
                if not valid_url(path):
                    unsupported+=1
                    continue
                candidates.add((owner,path))
    assert len(candidates)<=411
    print("RG2_LARGE_SEED_PUBLISHED_URL_CANDIDATES="+str(len(candidates))+
          " unsupported_link_spellings="+str(unsupported))
    written=0
    matched=0
    below_limit=0
    over_limit=0
    inspected_bytes=0
    def size(path):
        try:return ftp.size(path)
        except ftplib.error_perm as exc:
            if str(exc).startswith("550"):return None
            raise
    for owner,path in sorted(candidates):
        filepath=uploads+path
        length=size(filepath)
        if not isinstance(length,int) or length<=0:
            raise RuntimeError("Published owner URL has no verified uploaded file")
        if length<=MIN_BYTES:
            below_limit+=1
            continue
        if length>MAX_BYTES:
            over_limit+=1
            continue
        if written>=MAX_FILES or inspected_bytes+length>MAX_TOTAL_BYTES:
            print("RG2_LARGE_SEED_BUDGET_LIMIT=HIT eligible_remaining=1")
            break
        sha=hashlib.sha256()
        first=b""
        # One remote original binary is streamed, never kept in RAM.
        counter=[0]
        prefix=[b""]
        def digest_chunk(part):
            if counter[0]+len(part)>MAX_BYTES:
                raise ValueError("Oversized original changed or exceeds cap")
            if len(prefix[0])<8:
                prefix[0]=(prefix[0]+part)[:8]
            counter[0]+=len(part)
            sha.update(part)
        ftp.retrbinary("RETR "+filepath,digest_chunk,blocksize=65536)
        if counter[0]!=length or not prefix[0].startswith(b"%PDF-"):
            raise RuntimeError("Published oversized PDF changed during verification")
        inspected_bytes+=length
        digest=sha.hexdigest()
        dest=queue+"/"+digest+"-"+str(owner)+".json"
        existing_manifest=existing(dest)
        if existing_manifest is not None:
            old=json.loads(existing_manifest)
            if not (old.get("sha256")==digest and old.get("source_post_id")==owner
                    and old.get("public_url")==path and old.get("bytes")==length
                    and old.get("locale")=="vi"):
                raise RuntimeError("Conflicting original PDF queue manifest identity")
            matched+=1
            continue
        record={
            "version":1,"source_post_id":owner,"locale":"vi",
            "public_url":path,"sha256":digest,"bytes":length,
            "reason":"pdf_text_needs_ocr",
            "queued_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
        payload=json.dumps(record,ensure_ascii=False,separators=(",",":")).encode()
        assert len(payload)<2300
        temp=queue+"/.seed-"+secrets.token_hex(12)+".tmp"
        try:
            ftp.storbinary("STOR "+temp,io.BytesIO(payload),blocksize=1024)
            if read(temp,2500)!=payload:
                raise RuntimeError("Private OCR queue staging readback differs")
            concurrent=existing(dest)
            if concurrent is None:
                ftp.rename(temp,dest)
                if read(dest,2500)!=payload:
                    raise RuntimeError("SHA-bound OCR queue final readback differs")
                written+=1
            else:
                old=json.loads(concurrent)
                if (old.get("sha256"),old.get("source_post_id"),old.get("public_url"))!=(
                    digest,owner,path):
                    raise RuntimeError("Concurrent queue entry identity differs")
                matched+=1
        finally:
            try:ftp.delete(temp)
            except ftplib.all_errors:pass
    print("RG2_LARGE_PDF_SEED=PASS new_manifests="+str(written)+
          " existing_verified="+str(matched)+
          " below_limit="+str(below_limit)+" over_64mib="+str(over_limit)+
          " ftps_streamed_mib="+str(round(inspected_bytes/(1024*1024),1))+
          " no_original_writes=1 no_wordpress_edits=1")
finally:
    try:ftp.quit()
    except ftplib.all_errors:ftp.close()
