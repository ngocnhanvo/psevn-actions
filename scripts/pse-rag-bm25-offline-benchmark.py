#!/usr/bin/env python3
"""Read live private RAG index over FTP/TLS, measure offline PHP BM25 peak RAM.
No CMS calls, writes, LLM calls, or source content in logs.
"""
import ftplib, io, json, os, re, ssl, subprocess, tempfile
from pathlib import Path
from urllib.parse import urlsplit
env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if line.startswith("WC_URL="):
        env["WC_URL"]=line.split("=",1)[1].strip().strip("'\"")
wp=urlsplit(env.get("WC_URL",""))
assert (wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
    and wp.path in ("","/") and not wp.username and not wp.password
    and not wp.query and not wp.fragment and wp.port in (None,443))
raw=os.environ["FTP_SERVER"]
host=urlsplit(raw if "://" in raw else "ftps://"+raw)
assert (host.scheme in ("ftp","ftps") and host.hostname and host.port in (None,21)
        and not host.username and not host.password and host.path in ("","/"))
root="/domains/"+wp.hostname+"/.pse-rag-index"
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as f:
    f.connect(host.hostname,host.port or 21)
    f.auth()
    f.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    f.prot_p()
    def read(path,limit):
        data=io.BytesIO()
        def recv(chunk):
            if data.tell()+len(chunk)>limit:
                raise ValueError("Private index exceeded bounded benchmark transfer size")
            data.write(chunk)
        f.retrbinary("RETR "+root+"/"+path,recv,blocksize=65536)
        return data.getvalue()
    meta=json.loads(read("ready.json",200000))
    assert meta.get("document_index_version")==7
    generation=meta.get("generation")
    assert isinstance(generation,str) and re.fullmatch(r"\d{14}-[0-9a-f]{12}",generation)
    payload=read("generations/"+generation+"/search-vi.json.gz",15000000)
with tempfile.TemporaryDirectory() as td:
    index=Path(td)/"private-vi-index.gz"
    index.write_bytes(payload)
    source=Path("source-php/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php")
    assert source.is_file()
    result=subprocess.run(
        ["php","-d","memory_limit=256M",
         "scripts/pse-rag-bm25-offline-benchmark.php",str(index),str(source)],
        text=True,capture_output=True,timeout=105,check=False)
    if result.returncode!=0:
        # Do not print stderr: PHP diagnostics may include private temporary filenames.
        print("RG2_046_OFFLINE_BM25=FAIL class=php_runtime returncode="+str(result.returncode))
        raise SystemExit(1)
    allowed=[s for s in result.stdout.splitlines() if
             s.startswith(("RG2_046_OFFLINE_SEARCH_METRICS=","RG2_046_OFFLINE_BM25="))]
    assert len(allowed)==2
    for line in allowed:print(line)
print("RG2_046_READ_ONLY=PASS INDEX_FROM_PRODUCTION=1 FTP_WRITES=0 NO_PHP_HOSTING_LOAD=1")
