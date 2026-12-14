#!/usr/bin/env python3
"""PSE RG2-001: publish TWO verified private recovery transcripts ONLY.

Authorized owners 77825 (one-page OCR with independently repeated rendition)
and 82508 (15-page source damaged metadata, Ghostscript recovered 15/15
original page objects). Exact original binary SHA256 and current public queue
are revalidated. No WordPress posts, uploaded PDFs, index generations, LLMs,
source bytes or original SHA are logged. Sidecars are immutable and private.
"""
from __future__ import annotations
import ftplib,hashlib,io,json,os,re,secrets,ssl,subprocess,sys,tempfile,unicodedata
from pathlib import Path
from urllib.parse import urlsplit

OWNERS={77825:"ocr_transcript_rejected",82508:"invalid_pdf_structure"}
MAX_PDF=67108864
MAX_TEXT=180000
assert len(sys.argv)==2 and sys.argv[1] in ("selftest","publish")

def check_text(text:str,pages:int)->bytes:
    assert 1<=pages<=35
    assert text.startswith("Trang 1/"+str(pages)+"\n")
    assert all("Trang "+str(i)+"/"+str(pages)+"\n" in text
               for i in range(1,pages+1))
    assert all(text.index("Trang "+str(i)+"/"+str(pages)+"\n") <
               text.index("Trang "+str(i+1)+"/"+str(pages)+"\n")
               for i in range(1,pages))
    payload=text.encode("utf-8")
    assert 400<=len(payload)<=MAX_TEXT
    assert len(re.findall(rb"[A-Za-z]{3,}",payload))>=20
    return payload

def run(args,timeout=45):
    res=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                       timeout=timeout,check=False)
    if res.returncode!=0:
        raise RuntimeError("Source-bound runner PDF operation failed")
    return res.stdout

def pdf_pages(file:Path)->int:
    info=run(["pdfinfo",str(file)],timeout=25).decode("utf-8","replace")
    m=re.search(r"^Pages:\s*(\d+)",info,re.M)
    assert m
    return int(m.group(1))

def tokens(s:str):
    s=unicodedata.normalize("NFKD",s).casefold()
    s="".join(c for c in s if not unicodedata.combining(c))
    return set(re.findall(r"[a-z]{3,}",s))

def one_page_ocr(original:Path,folder:Path)->bytes:
    assert pdf_pages(original)==1
    rendered={}
    results={}
    for dpi in (150,220,300):
        dest=folder/("image-"+str(dpi))
        run(["pdftoppm","-f","1","-l","1","-r",str(dpi),
             "-gray","-singlefile","-png",str(original),str(dest)],timeout=50)
        rendered[dpi]=Path(str(dest)+".png")
    try:
        for dpi,psm in ((150,12),(220,12),(300,11),(300,12)):
            output=run(["tesseract",str(rendered[dpi]),"stdout","-l","vie+eng",
                        "--psm",str(psm)],timeout=50)
            results[(dpi,psm)]=output.decode("utf-8","strict").strip()
    finally:
        for image in rendered.values():image.unlink(missing_ok=True)
    preferred=results[(300,12)]
    # The highest-quality 300DPI sparse-text configuration has 3 numeric
    # identifiers, all independently repeated in other raster/layout passes.
    # Reject any new 4+-digit token unsupported by an independent pass.
    assert len(re.findall(r"[A-Za-z]{3,}",preferred))>=30, (
        "Recovered one-page OCR does not meet the reviewed word-coverage floor")
    chosen=tokens(preferred)
    for other_key in ((220,12),(300,11)):
        seen=tokens(results[other_key])
        assert len(chosen.intersection(seen))/max(1,min(len(chosen),len(seen)))>=0.55, (
            "Recovered text is not independently reproducible")
    nums=set(re.findall(r"(?<!\\d)\\d{4,}(?!\\d)",preferred))
    assert 1<=len(nums)<=30
    votes=[set(re.findall(r"(?<!\\d)\\d{4,}(?!\\d)",s))
           for k,s in results.items() if k!=(300,12)]
    for number in nums:
        assert any(number in v for v in votes), (
            "Recovered four-digit number not verified by independent OCR")
    return check_text("Trang 1/1\\n"+preferred+"\\n",1)

def repaired_pdf_text(original:Path,folder:Path)->bytes:
    # Original is SHA-verified but pdfinfo cannot read its damaged structure.
    try:pdf_pages(original)
    except (RuntimeError,AssertionError):pass
    else:raise AssertionError("Recovery may not replace a valid original PDF")
    repaired=folder/"repaired.pdf"
    run(["gs","-q","-dSAFER","-dBATCH","-dNOPAUSE","-sDEVICE=pdfwrite",
         "-sOutputFile="+str(repaired),str(original)],timeout=105)
    assert repaired.is_file() and repaired.stat().st_size<=MAX_PDF
    pages=pdf_pages(repaired)
    # Independent cross-check: repaired output still contains exactly every
    # original PDF Page OBJECT (not merely the successfully decoded first pages).
    raw=original.read_bytes()
    count=len(re.findall(rb"/Type\s*/Page(?:\s|/|>|$)",raw))
    assert count==pages==15, "Recovered PDF would omit or invent source pages"
    run(["qpdf","--check",str(repaired)],timeout=30)
    parts=[]
    for p in range(1,pages+1):
        result=run(["pdftotext","-f",str(p),"-l",str(p),"-layout",
                    "-enc","UTF-8",str(repaired),"-"],timeout=35)
        body=result.decode("utf-8","strict").strip()
        parts.append("Trang "+str(p)+"/"+str(pages)+"\n"+body)
    return check_text("\n\n".join(parts)+"\n",pages)

if sys.argv[1]=="selftest":
    sample="Trang 1/1\n"+("Published public report and verified original data values. "*14)
    assert len(check_text(sample,1))>=400
    try:check_text("Trang 1/2\nOnly first page",2)
    except AssertionError:pass
    else:raise AssertionError("Partially missing PDF pages accepted")
    try:check_text(sample[:100],1)
    except AssertionError:pass
    else:raise AssertionError("Truncated OCR output accepted")
    assert len(tokens("Giá bán và dữ liệu doanh thu quý 3"))>=3
    print("RG2_001_RECOVERY_SELFTEST=PASS ordered_pages=1 no_truncation=1 source_quality=1")
    raise SystemExit(0)

request=json.loads(Path(".pse-rag-held-pdf-recovery-request").read_text(encoding="utf-8"))
assert isinstance(request,dict) and set(request)=={
    "project","scope","owner_ids","forensic_success_run",
    "no_wordpress_editorial_writes","no_public_upload_writes","no_astro_build"
},"Unexpected recovery request fields"
assert request["project"]=="pse.vn"
assert request["scope"]=="two_sha_verified_held_public_pdf_sidecars_only"
assert request["forensic_success_run"]==49346174524
assert all(request[k] is True for k in (
    "no_wordpress_editorial_writes","no_public_upload_writes","no_astro_build"))
selected=request["owner_ids"]
assert isinstance(selected,list) and selected and len(selected)<=2
assert all(type(x) is int for x in selected) and len(set(selected))==len(selected)
assert set(selected).issubset(OWNERS), "Unapproved public PDF recovery owner"
conf={}
for line in os.environ.get("ENV_FILE","").splitlines():
    s=line.strip().removeprefix("export ").strip()
    if "=" in s:
        k,v=s.split("=",1)
        if k=="WC_URL":conf[k]=v.strip().strip("\"'")
wp=urlsplit(conf.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.port in (None,443) and wp.path in ("","/")
assert not any((wp.username,wp.password,wp.query,wp.fragment))
u=os.environ["FTP_SERVER"]
ftp_url=urlsplit(u if "://" in u else "ftps://"+u)
assert ftp_url.scheme in ("ftp","ftps") and ftp_url.hostname and ftp_url.port in (None,21)
assert not any((ftp_url.username,ftp_url.password,ftp_url.query,ftp_url.fragment))
assert ftp_url.path in ("","/")
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
root="/domains/"+wp.hostname
private=root+"/.pse-rag-index"
public=root+"/public_html"

def ftp_login():
    session=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35)
    session.connect(ftp_url.hostname,ftp_url.port or 21);session.auth()
    session.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    session.prot_p()
    return session

def read(ftp,path,limit):
    assert path.startswith(root+"/") and ".." not in path
    result=io.BytesIO()
    def collect(chunk):
        if result.tell()+len(chunk)>limit:raise ValueError("Bounded private transfer")
        result.write(chunk)
    ftp.retrbinary("RETR "+path,collect,blocksize=65536)
    return result.getvalue()

def existing(ftp,path,limit):
    try:return read(ftp,path,limit)
    except ftplib.error_perm as e:
        if str(e).startswith("550"):return None
        raise

ftp=ftp_login()
try:
    names=ftp.nlst(private+"/ocr-queue")
    metas={}
    for name in names:
        base=name.rsplit("/",1)[-1]
        m=re.fullmatch(r"([a-f0-9]{64})-([1-9][0-9]*)\.json",base)
        if not m or int(m.group(2)) not in selected:continue
        owner=int(m.group(2))
        assert owner not in metas
        meta=json.loads(read(ftp,name,3500))
        sha=m.group(1)
        assert meta.get("sha256")==sha and meta.get("source_post_id")==owner
        assert meta.get("version")==1 and meta.get("locale")=="vi"
        size=meta.get("bytes")
        url=meta.get("public_url")
        assert type(size) is int and 0<size<=MAX_PDF
        assert isinstance(url,str) and re.fullmatch(
            r"/wp-content/uploads/[A-Za-z0-9_./%-]+\.pdf",url,re.I)
        assert not any((("%" in url),(".." in url.split("/")),("//" in url)))
        hold=json.loads(read(ftp,private+"/ocr-held/"+sha+".json",3500))
        assert hold.get("version")==1 and hold.get("sha256")==sha
        assert hold.get("reason")==OWNERS[owner]
        raw=read(ftp,public+url,MAX_PDF)
        assert len(raw)==size and hashlib.sha256(raw).hexdigest()==sha
        assert raw.startswith(b"%PDF-")
        metas[owner]=(meta,raw)
    assert set(metas)==set(selected), "Exact reviewed original public sources changed"
    prepared={}
    for owner in sorted(selected):
        meta,raw=metas[owner]
        with tempfile.TemporaryDirectory(prefix="pse-original-sha-recovery-") as td:
            original=Path(td)/"input.pdf"
            original.write_bytes(raw)
            payload=(one_page_ocr(original,Path(td)) if owner==77825
                     else repaired_pdf_text(original,Path(td)))
        # Prepare/validate all content BEFORE any FTPS write.
        assert 400<=len(payload)<=MAX_TEXT and payload.startswith(b"Trang 1/")
        prepared[owner]=payload
        print("RG2_001_RECOVERY_PREPARED=PASS owner="+str(owner)+
              " bytes_band="+("0-64KiB" if len(payload)<65536 else "64-180KiB"))
finally:
    try:ftp.quit()
    except ftplib.all_errors:ftp.close()

# Open a NEW authenticated FTPS session after CPU-intensive OCR/repair.
ftp=ftp_login()
try:
    for owner in sorted(selected):
        meta,_=metas[owner]
        sha=meta["sha256"]
        # Re-read the immutable queue before upload to avoid stale public link.
        fresh=json.loads(read(ftp,private+"/ocr-queue/"+sha+"-"+str(owner)+".json",3500))
        assert fresh==meta, "Public owner or original binary changed mid-recovery"
        ftp.voidcmd("TYPE I")
        assert ftp.size(public+meta["public_url"])==meta["bytes"]
        dest=private+"/ocr/"+sha+".txt"
        old=existing(ftp,dest,MAX_TEXT+512)
        if old is not None:
            assert old==prepared[owner],"Private transcript immutable conflict"
            print("RG2_001_RECOVERY_SIDECAR=PASS owner="+str(owner)+" created=false")
            continue
        stage=private+"/ocr/."+sha+".tmp-"+secrets.token_hex(6)
        try:
            ftp.storbinary("STOR "+stage,io.BytesIO(prepared[owner]),blocksize=65536)
            ftp.rename(stage,dest)
        finally:
            try:ftp.delete(stage)
            except ftplib.all_errors:pass
        assert read(ftp,dest,MAX_TEXT+512)==prepared[owner], (
            "Immutable private OCR sidecar readback mismatch")
        print("RG2_001_RECOVERY_SIDECAR=PASS owner="+str(owner)+
              " created=true original_sha_verified=1")
finally:
    try:ftp.quit()
    except ftplib.all_errors:ftp.close()
print("RG2_001_RECOVERY_COMPLETE=PASS owners="+str(len(selected))+
      " private_original_sha="+str(len(selected))+" "
      "CMS_WRITES=0 PUBLIC_UPLOAD_WRITES=0 NO_ASTRO_BUILD=1")
