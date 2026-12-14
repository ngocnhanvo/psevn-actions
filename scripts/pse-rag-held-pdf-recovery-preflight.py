#!/usr/bin/env python3
"""PSE RG2-001: original-SHA-bound, READ-ONLY analysis of 3 held public PDFs.

No hosting writes, no source bytes/citations/paths/OCR text in logs. A private
file is only read if WordPress has published and queued that exact original SHA.
All binary repairs/OCR are discarded with this temporary runner workspace.
"""
from __future__ import annotations
import ftplib,hashlib,io,json,os,re,ssl,subprocess,tempfile
from pathlib import Path
from urllib.parse import urlsplit

OWNERS=(77825,)
MAX=67108864
env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    x=line.strip().removeprefix("export ").strip()
    if "=" in x:
        k,v=x.split("=",1)
        if k=="WC_URL": env[k]=v.strip().strip("\"'")
wp=urlsplit(env.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.path in ("","/") and wp.port in (None,443)
assert not any((wp.username,wp.password,wp.query,wp.fragment))
raw=os.environ["FTP_SERVER"]
ep=urlsplit(raw if "://" in raw else "ftps://"+raw)
assert ep.scheme in ("ftp","ftps") and ep.hostname and ep.port in (None,21)
assert ep.path in ("","/") and not any((ep.username,ep.password,ep.query,ep.fragment))
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
root="/domains/"+wp.hostname
private=root+"/.pse-rag-index"
public=root+"/public_html"

def command(args,sec=30):
    try:
        r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                         timeout=sec,check=False)
        return r.returncode,r.stdout.decode("utf-8","replace")
    except (subprocess.TimeoutExpired,OSError):
        return -1,""

def inspect_pdf(owner,meta,raw,hold,td):
    source=Path(td)/"original.pdf"
    source.write_bytes(raw)
    pdfinfo,info=command(["pdfinfo",str(source)],sec=25)
    pages_match=re.search(r"^Pages:\s*(\d+)",info,re.M)
    pages=int(pages_match.group(1)) if pages_match else 0
    result={"owner":owner,"source_sha_match":True,"pdf_header":raw.startswith(b"%PDF-"),
            "original_pdfinfo_ok":pdfinfo==0 and 1<=pages<=150,
            "original_pages":pages if pages<=150 else "over_150",
            "hold_reason":hold.get("reason"),
            "hold_pages":hold.get("pages"),
            "source_bytes_band":("0-16MiB" if len(raw)<=16777216 else "16-64MiB")}
    if owner==82508:
        check,_=command(["qpdf","--check",str(source)],sec=35)
        cleaned=Path(td)/"qpdf.pdf"
        linear,_=command(["qpdf","--linearize",str(source),str(cleaned)],sec=50)
        clean_info,_=command(["pdfinfo",str(cleaned)],sec=25) if cleaned.is_file() else (-1,"")
        ghost=Path(td)/"ghost.pdf"
        gs,_=command(["gs","-q","-dBATCH","-dNOPAUSE","-sDEVICE=pdfwrite",
                      "-sOutputFile="+str(ghost),str(source)],sec=90)
        gs_info,_=command(["pdfinfo",str(ghost)],sec=25) if ghost.is_file() else (-1,"")
        gs_pages=0
        if ghost.is_file() and gs_info==0:
            _,gs_detail=command(["pdfinfo",str(ghost)],sec=25)
            mm=re.search(r"^Pages:\s*(\d+)",gs_detail,re.M)
            gs_pages=int(mm.group(1)) if mm else 0
        raw_page_markers=len(re.findall(rb"/Type\s*/Page(?:\s|/|>|$)",raw))
        text_ok=False
        text_bytes=0
        if gs_pages and gs_pages<=150:
            ret,text=command(["pdftotext","-layout","-enc","UTF-8",str(ghost),"-"],sec=45)
            text_ok=ret==0 and len(text.strip())>=400 and len(re.findall(r"[A-Za-z]{3,}",text))>=20
            text_bytes=len(text.encode("utf-8"))
        result.update({"qpdf_check_ok":check==0,"qpdf_repair_verified":linear==0 and clean_info==0,
                       "ghostscript_repair_verified":gs==0 and gs_info==0,"ghostscript_pages":gs_pages,
                       "source_page_objects":raw_page_markers,
                       "ghostscript_text_usable":text_ok,"ghostscript_text_bytes":text_bytes})
    if owner==77825:
        opts=[]
        numeric={}
        for dpi in (150,220,300):
            image=Path(td)/("page"+str(dpi)+".png")
            rendered,_=command(["pdftoppm","-f","1","-l","1","-r",str(dpi),"-gray",
                                "-singlefile","-png",str(source),str(image.with_suffix(""))],sec=40)
            for psm in (3,4,6,11,12):
                if rendered!=0 or not image.is_file():
                    opts.append({"dpi":dpi,"psm":psm,"render_ok":False,"chars":0})
                    continue
                code,text=command(["tesseract",str(image),"stdout","-l","vie+eng",
                                   "--psm",str(psm)],sec=45)
                numeric[(dpi,psm)]=set(re.findall(
                    r"(?<!\d)\d{4,}(?!\d)",text)) if code==0 else set()
                good=sum(c.isalpha() for c in text)
                bytes_out=len(("Trang 1/1\n"+text.strip()+"\n").encode("utf-8"))
                ascii_words=len(re.findall(r"[A-Za-z]{3,}",text))
                opts.append({"dpi":dpi,"psm":psm,"render_ok":True,"ocr_ok":code==0,
                             "chars":min(len(text),200000),"letters":min(good,200000),
                             "transcript_bytes":bytes_out,"ascii_words":ascii_words,
                             "passes_existing_contract":code==0 and 400<=bytes_out<=180000
                                 and ascii_words>=20,
                             "looks_usable":code==0 and len(text)>80 and good>40})
        chosen=numeric.get((220,11),set())
        references=[numeric.get((dpi,psm),set())
                    for dpi in (150,220,300) for psm in (3,4,6,11,12)
                    if (dpi,psm)!=(220,11)]
        unsupported={num for num in chosen if not any(num in refs for refs in references)}
        result["four_digit_consensus"]={
            "chosen_count":len(chosen),"supported_count":len(chosen)-len(unsupported),
            "unsupported_count":len(unsupported),
            "all_chosen_numbers_reproduced":not unsupported,
        }
        choices=[]
        for candidate in opts:
            k=(candidate.get("dpi"),candidate.get("psm"))
            if not candidate.get("passes_existing_contract") or k not in numeric:continue
            nums=numeric[k]
            others=[v for p,v in numeric.items() if p!=k]
            unsupported=[n for n in nums if not any(n in other for other in others)]
            choices.append({"dpi":k[0],"psm":k[1],
                            "long_digit_count":len(nums),
                            "unsupported_count":len(unsupported),
                            "numeric_consensus":len(unsupported)==0,
                            "text_bytes":candidate["transcript_bytes"],
                            "ascii_words":candidate["ascii_words"]})
        result["candidate_numeric_coverage"]=choices
        result["ocr_alternative_metrics"]=opts
    return result

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ep.hostname,ep.port or 21);ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);ftp.prot_p()
    queued=ftp.nlst(private+"/ocr-queue")
    manifest_by_owner={}
    for name in queued:
        file=name.rsplit("/",1)[-1]
        match=re.fullmatch(r"([a-f0-9]{64})-([1-9][0-9]*)\.json",file)
        if not match or int(match.group(2)) not in OWNERS:continue
        owner=int(match.group(2))
        assert owner not in manifest_by_owner,"Ambiguous public owner PDF"
        data=io.BytesIO()
        ftp.retrbinary("RETR "+name,data.write,blocksize=4096)
        assert data.tell()<4000
        meta=json.loads(data.getvalue())
        assert (meta.get("sha256")==match.group(1)
                and meta.get("source_post_id")==owner
                and meta.get("locale")=="vi"
                and type(meta.get("bytes")) is int and 0<meta["bytes"]<=MAX)
        url=meta.get("public_url")
        assert isinstance(url,str) and re.fullmatch(
            r"/wp-content/uploads/[A-Za-z0-9_./%-]+\.pdf",url,re.I)
        assert "%" not in url and ".." not in url.split("/") and "//" not in url
        manifest_by_owner[owner]=meta
    assert set(manifest_by_owner)==set(OWNERS),"Expected three independently audited public PDF owners"
    for owner in OWNERS:
        meta=manifest_by_owner[owner]
        digest=meta["sha256"]
        b=io.BytesIO()
        def recv(chunk):
            if b.tell()+len(chunk)>MAX:raise ValueError("Source exceeds hard budget")
            b.write(chunk)
        ftp.retrbinary("RETR "+public+meta["public_url"],recv,blocksize=131072)
        binary=b.getvalue()
        assert len(binary)==meta["bytes"] and hashlib.sha256(binary).hexdigest()==digest
        held=io.BytesIO()
        ftp.retrbinary("RETR "+private+"/ocr-held/"+digest+".json",held.write,blocksize=4096)
        assert held.tell()<3500
        hold=json.loads(held.getvalue())
        assert hold.get("sha256")==digest and hold.get("version")==1
        with tempfile.TemporaryDirectory(prefix="pse-held-pdf-readonly-") as td:
            findings=inspect_pdf(owner,meta,binary,hold,td)
        print("RG2_001_HELD_PDF_RECOVERY="+json.dumps(findings,sort_keys=True))
print("RG2_001_HELD_PDF_DIAGNOSTIC=PASS owners=1 original_sha_verified=1 "
      "FTPS_WRITES=0 CMS_WRITES=0 PUBLIC_WRITES=0 NO_ASTRO_BUILD=1")
