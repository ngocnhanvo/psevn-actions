#!/usr/bin/env python3
"""Resumable PSE long-PDF OCR, using only private SHA-bound FTPS sidecars.

This extends the existing OCR workflow without changing the normal 35-page
path, touching WordPress data, or publishing incomplete OCR to RAG readers.
"""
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
import time
from pathlib import Path
from urllib.parse import urlsplit

MAX_PDF=16777216
MAX_TEXT=180000
MAX_PAGES=150
PAGES_PER_RUN=6
# Each persisted part remains six pages; finish multiple parts per disposable
# runner only while within the bounded OCR wall-time budget.
MAX_NEW_PARTS_PER_RUN=7
MAX_LARGE_RUN_SECONDS=12*60
SHARDS=int(os.environ.get("OCR_SHARD_COUNT","1"))
SHARD=int(os.environ.get("OCR_SHARD_INDEX","0"))
assert SHARDS in (1,2,4) and 0 <= SHARD < SHARDS

def ranges(pages):
    assert 35 < pages <= MAX_PAGES
    return [(p,min(p+PAGES_PER_RUN-1,pages))
            for p in range(1,pages+1,PAGES_PER_RUN)]

def shard(digest):
    assert re.fullmatch(r"[a-f0-9]{64}",digest)
    return int(digest[:8],16)%SHARDS

def pack(digest,pages,first,last,body):
    assert re.fullmatch(r"[a-f0-9]{64}",digest)
    assert 1<=first<=last<=pages<=MAX_PAGES
    assert 0<len(body)<=MAX_TEXT
    assert body.startswith(("Trang "+str(first)+"/"+str(pages)+"\n").encode())
    meta={"version":1,"sha256":digest,"pages":pages,"first":first,
          "last":last,"bytes":len(body),"body_sha256":hashlib.sha256(body).hexdigest()}
    return json.dumps(meta,sort_keys=True,separators=(",",":")).encode()+b"\n"+body

def unpack(raw,digest,pages,first,last):
    assert len(raw)<=MAX_TEXT+512
    header,delimiter,body=raw.partition(b"\n")
    assert delimiter and len(header)<350
    meta=json.loads(header)
    assert isinstance(meta,dict) and set(meta)=={
        "version","sha256","pages","first","last","bytes","body_sha256"}
    assert (meta["version"],meta["sha256"],meta["pages"],meta["first"],meta["last"])==(
        1,digest,pages,first,last)
    assert meta["bytes"]==len(body) and 0<len(body)<=MAX_TEXT
    assert meta["body_sha256"]==hashlib.sha256(body).hexdigest()
    assert body.startswith(("Trang "+str(first)+"/"+str(pages)+"\n").encode())
    return body

assert len(sys.argv)==2 and sys.argv[1] in ("selftest","check","publish")
if sys.argv[1]=="selftest":
    digest=hashlib.sha256(b"large-pdf-fixture").hexdigest()
    assert ranges(40)==[(1,6),(7,12),(13,18),(19,24),(25,30),(31,36),(37,40)]
    valid=pack(digest,40,37,40,b"Trang 37/40\nVerified private source text")
    assert unpack(valid,digest,40,37,40)==b"Trang 37/40\nVerified private source text"
    for malformed in (valid+b"X",valid.replace(b"37/40",b"37/41"),
                      valid.replace(digest.encode(),b"0"*64)):
        try: unpack(malformed,digest,40,37,40)
        except (AssertionError,ValueError,UnicodeDecodeError): pass
        else: raise AssertionError("Modified page fragment accepted")
    for total in (1,2,4):
        assert all(0<=int(hashlib.sha256(str(i).encode()).hexdigest()[:8],16)%total<total
                   for i in range(1000))
    assert 1 < MAX_NEW_PARTS_PER_RUN <= 7 and MAX_LARGE_RUN_SECONDS <= 12*60
    print("RG2_LONG_OCR_SELFTEST=PASS pages=40 chunks=7 tamper_rejected=3 bounded_parts=7")
    raise SystemExit(0)

env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    if "=" in line:
        key,val=line.strip().removeprefix("export ").split("=",1)
        if key=="WC_URL": env[key]=val.strip().strip("\\\"'")
wp=urlsplit(env.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.path in ("","/") and wp.port in (None,443) and not wp.username
server=os.environ["FTP_SERVER"]
target=urlsplit(server if "://" in server else "ftps://"+server)
assert target.scheme in ("ftp","ftps") and target.hostname and target.port in (None,21)
assert not target.username and not target.password and target.path in ("","/")
root="/domains/"+wp.hostname
private=root+"/.pse-rag-index"
queue=private+"/ocr-queue"
source_root=root+"/public_html"

def connect():
    f=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35)
    f.connect(target.hostname,target.port or 21)
    f.auth()
    f.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    f.prot_p()
    return f
ftp=connect()
def reconnect():
    global ftp
    try: ftp.quit()
    except Exception: ftp.close()
    ftp=connect()

def read(path,cap):
    for attempt in range(2):
        out=io.BytesIO()
        def receive(chunk):
            if out.tell()+len(chunk)>cap:
                raise ValueError("OCR FTPS read limit exceeded")
            out.write(chunk)
        try:
            ftp.retrbinary("RETR "+path,receive,blocksize=65536)
            return out.getvalue()
        except (TimeoutError,EOFError,OSError,ftplib.error_temp):
            if attempt: raise
            reconnect()
    raise RuntimeError("OCR FTPS read exhausted")

def existing(path,cap=MAX_TEXT+512):
    try: return read(path,cap)
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"): return None
        raise

def names(path):
    try: return [x.rsplit("/",1)[-1] for x in ftp.nlst(path)]
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"): return []
        raise

def candidate():
    holds=sorted(x for x in names(private+"/ocr-held")
                 if re.fullmatch(r"[a-f0-9]{64}\.json",x)
                 and shard(x[:64])==SHARD)
    queued=names(queue)
    queue_names={x for x in queued
                 if re.fullmatch(r"[a-f0-9]{64}-[1-9][0-9]*\.json",x)
                 and shard(x[:64])==SHARD}
    for name in holds:
        digest=name[:64]
        if existing(private+"/ocr/"+digest+".txt") is not None:
            continue
        held=json.loads(read(private+"/ocr-held/"+name,2048))
        pages=held.get("pages") if isinstance(held,dict) else None
        if (held.get("sha256")!=digest or held.get("version")!=1 or
            held.get("reason")!="page_limit_exceeded" or
            not isinstance(pages,int) or pages<=35 or pages>MAX_PAGES):
            continue
        possible=sorted(x for x in queue_names if x.startswith(digest+"-"))
        for owner in possible:
            item=json.loads(read(queue+"/"+owner,2500))
            if not isinstance(item,dict) or item.get("version")!=1:
                continue
            u=item.get("public_url")
            size=item.get("bytes")
            post=item.get("source_post_id")
            if (item.get("sha256")!=digest or
                not isinstance(post,int) or post<1 or
                owner!=digest+"-"+str(post)+".json" or
                item.get("locale") not in ("vi","en") or
                not isinstance(size,int) or not 0<size<=MAX_PDF or
                not isinstance(u,str) or not re.fullmatch(
                    r"/wp-content/uploads/[a-zA-Z0-9_./%-]+\.pdf",u,re.I) or
                "%" in u or ".." in u.split("/") or "//" in u):
                raise ValueError("Unsafe SHA-bound long OCR owner metadata")
            return item,pages
    return None

def ensure_dir(path):
    try: ftp.mkd(path)
    except ftplib.error_perm as exc:
        if not str(exc).startswith("550"): raise

def immutable_write(path,content):
    previous=existing(path)
    if previous is not None:
        if previous!=content: raise RuntimeError("Private OCR immutable file conflict")
        return False
    temp=path+".tmp-"+secrets.token_hex(6)
    try:
        ftp.storbinary("STOR "+temp,io.BytesIO(content),blocksize=65536)
        ftp.rename(temp,path)
    finally:
        try: ftp.delete(temp)
        except ftplib.all_errors: pass
    if existing(path)!=content:
        raise RuntimeError("Private OCR write readback failed")
    return True

def publish(meta,pages):
    digest=meta["sha256"]
    original=read(source_root+meta["public_url"],MAX_PDF)
    if len(original)!=meta["bytes"] or hashlib.sha256(original).hexdigest()!=digest:
        raise ValueError("Original PDF changed since queued; refuse stale OCR")
    if not original.startswith(b"%PDF-"):
        raise ValueError("Long OCR source is not PDF")
    with tempfile.TemporaryDirectory() as td:
        pdf=Path(td)/"original.pdf"
        pdf.write_bytes(original)
        info=subprocess.run(["pdfinfo",str(pdf)],text=True,capture_output=True,
                            timeout=30,check=True)
        m=re.search(r"^Pages:\s*(\d+)",info.stdout,re.M)
        if not m or int(m.group(1))!=pages:
            raise ValueError("Long OCR pages do not match private held proof")
        reconnect()
        base=private+"/ocr-parts"
        partsdir=base+"/"+digest
        ensure_dir(base)
        ensure_dir(partsdir)
        fragments=[]
        new_parts=0
        started=time.monotonic()
        last_page=0
        for first,last in ranges(pages):
            name=partsdir+"/"+str(first).zfill(4)+"-"+str(last).zfill(4)+".txt"
            fragment=existing(name)
            if fragment is None:
                if new_parts >= MAX_NEW_PARTS_PER_RUN or (new_parts and
                    time.monotonic()-started >= MAX_LARGE_RUN_SECONDS):
                    return pages,last_page,False
                pieces=[]
                for page in range(first,last+1):
                    imgbase=Path(td)/("page-"+str(page))
                    subprocess.run(["pdftoppm","-f",str(page),"-l",str(page),
                                    "-r","135","-gray","-singlefile","-png",
                                    str(pdf),str(imgbase)],capture_output=True,
                                   timeout=35,check=True)
                    image=Path(str(imgbase)+".png")
                    try:
                        result=subprocess.run(["tesseract",str(image),"stdout",
                                               "-l","vie+eng","--psm","3"],
                                              text=True,capture_output=True,
                                              timeout=35,check=True)
                    finally:
                        image.unlink(missing_ok=True)
                    pieces.append("Trang "+str(page)+"/"+str(pages)+"\n"+
                                  result.stdout.strip())
                fragment=pack(digest,pages,first,last,"\n\n".join(pieces).encode())
                reconnect()
                immutable_write(name,fragment)
                new_parts+=1
            fragments.append(unpack(fragment,digest,pages,first,last))
            last_page=last
        full=b"\n\n".join(fragments)+b"\n"
        if not 400<=len(full)<=MAX_TEXT:
            raise ValueError("Complete long OCR transcript outside bounded text limits")
        if len(re.findall(rb"[A-Za-z]{3,}",full))<20:
            raise ValueError("Long OCR lacks legible text")
        reconnect()
        ensure_dir(private+"/ocr")
        wrote=immutable_write(private+"/ocr/"+digest+".txt",full)
        # Never remove partial pages until the complete sidecar reads back.
        for first,last in ranges(pages):
            filename=partsdir+"/"+str(first).zfill(4)+"-"+str(last).zfill(4)+".txt"
            try: ftp.delete(filename)
            except ftplib.all_errors: pass
        try: ftp.rmd(partsdir)
        except ftplib.all_errors: pass
        try: ftp.delete(private+"/ocr-held/"+digest+".json")
        except ftplib.all_errors: pass
        return pages,pages,wrote

try:
    found=candidate()
    print("RG2_LONG_OCR_ELIGIBLE="+str(bool(found)).lower())
    if sys.argv[1]=="check":
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            f.write("pending="+str(bool(found)).lower()+"\n")
    elif found:
        page_count,done,created=publish(*found)
        print("RG2_LONG_OCR_PROGRESS=PASS pages="+str(page_count)+
              " checkpoint_through="+str(done)+
              " complete_published="+str(created).lower())
    print("RG2_LONG_OCR_MODE="+sys.argv[1].upper()+" READ_ONLY_CHECK="+
          str(sys.argv[1]=="check").lower()+" NO_PUBLIC_UPLOAD_WRITES=1")
finally:
    try: ftp.quit()
    except Exception: ftp.close()
