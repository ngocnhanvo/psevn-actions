#!/usr/bin/env python3
"""One-shot read-only diagnosis of *published* PSE Q3 PDF text in private RAG.

Prints short excerpts from publicly published financial reports only. Never
emits secrets, full OCR transcripts, private paths or customer messages.
"""
import ftplib,gzip,io,json,os,re,ssl
from urllib.parse import urlsplit
cfg={}
for raw in os.environ["ENV_FILE"].splitlines():
    line=raw.strip().removeprefix("export ")
    if "=" in line:
        k,v=line.split("=",1)
        if k=="WC_URL":cfg[k]=v.strip().strip("'\"")
site=urlsplit(cfg.get("WC_URL",""))
assert site.scheme=="https" and site.hostname in ("admin.pse.vn","admin-pse.webnvn.com") and site.path in ("","/")
remote=os.environ["FTP_SERVER"]
host=urlsplit(remote if "://" in remote else "ftps://"+remote)
assert host.scheme in ("ftp","ftps") and host.hostname and host.port in (None,21)
prefix="/domains/"+site.hostname+"/.pse-rag-index/"
targets={"2025_original":"/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"}
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=30) as ftp:
    ftp.connect(host.hostname,host.port or 21);ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);ftp.prot_p()
    def get(path,maxbytes):
        assert not path.startswith("/") and ".." not in path and "//" not in path
        buffer=io.BytesIO()
        def add(data):
            assert buffer.tell()+len(data)<maxbytes,"bounded private RAG audit exceeded cap"
            buffer.write(data)
        ftp.retrbinary("RETR "+prefix+path,add,blocksize=65536)
        return buffer.getvalue()
    ready=json.loads(get("ready.json",200000))
    generation=ready.get("generation")
    assert int(ready.get("financial_parser_revision",0))==2
    assert re.fullmatch(r"\d{14}-[a-f0-9]{12}",generation)
    index=json.loads(gzip.decompress(get("generations/"+generation+"/search-vi.json.gz",15_000_000)))
    chosen={}
    for key,entry in index.get("chunks",{}).items():
        if not isinstance(entry,dict) or entry.get("type")!="document":
            continue
        url=str(entry.get("url",""))
        label="2025_original" if url==targets["2025_original"] else (
            "2026_corrected" if "/2026/11/20261104-" in url else None)
        if label is None or label in chosen:continue
        fileid=key.rsplit(":",1)[0]
        assert re.fullmatch(r"[a-zA-Z0-9_-]{5,150}",fileid)
        chosen[label]=(fileid,url)
    assert "2025_original" in chosen and "2026_corrected" in chosen
    for label,(fileid,url) in chosen.items():
        document=json.loads(get("docs/"+fileid+".json",300000))
        content=str(document.get("content",""))
        title=str(document.get("title",""))
        print(f"RG2_DIAG_DOCUMENT={label} text_chars={len(content)} title={title[:120]!r} url_match={url==document.get('url')}")
        print(f"RG2_DIAG_METADATA={label} type={document.get('type')} lang={document.get('lang')} source_sha={bool(re.fullmatch('[a-f0-9]{64}',str(document.get('source_sha256',''))))}")
        hits=[]
        patterns=[
            r"(?iu)tổng.{0,30}lợi.{0,35}trước.{0,15}thuế",
            r"(?iu)\b1[.,]\s*lợi.{0,30}trước.{0,15}thuế",
            r"(?iu)\(\s*50\s*[= ]\s*30\s*\+\s*40\s*\)",
            r"(?iu)(?:đơn\s*vị\s*tính|đvt|dvt|unit)\s*[:：-]?\s*\(?\s*(?:triệu|nghìn|ngàn|vnd|đồng)",
            r"(?iu)profit\s+before\s+tax",
            r"(?iu)account.{0,12}profit\s+before\s+tax",
            r"(?u)21[.,]766[.,]639[.,]761",
            r"(?iu)đơn.{0,60}(?:đồng|vnd|vnđ)",
            r"(?iu)\bvnd\b|\bvnđ\b|\bđvt\b",
            r"(?iu)đồng|nghìn|triệu"
        ]
        for p in patterns:
            found=list(re.finditer(p,content))
            print(f"RG2_DIAG_PATTERN={label} p={patterns.index(p)} count={len(found)}")
            for m in found[:3]:
                a=max(0,m.start()-45);b=min(len(content),m.end()+205)
                snippet=" ".join(content[a:b].split())[:270]
                # Public report excerpts, not private index internals.
                hits.append((patterns.index(p),snippet))
        for i,snippet in hits[:28]:
            print(f"RG2_DIAG_PUBLIC_OCR_SNIPPET={label} class={i} text={snippet!r}")
print("RG2_DIAG_READONLY=PASS")
