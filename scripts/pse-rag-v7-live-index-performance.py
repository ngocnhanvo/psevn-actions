#!/usr/bin/env python3
"""Read-only private production RAG v7 index clone, measured on disposable PHP CLI.

Loads a bounded compressed index over validated PSE FTPS. Never emits source
text/FTPS credentials. This does NOT claim production PHP-FPM p95 or rebuild time.
"""
import ftplib
import io
import json
import os
import re
import ssl
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        key,val=line.split("=",1)
        if key=="WC_URL":
            config[key]=val.strip().strip("'\"")
origin=urlsplit(config.get("WC_URL",""))
assert origin.scheme=="https" and origin.hostname in (
    "admin.pse.vn","admin-pse.webnvn.com"
) and origin.port in (None,443) and origin.path in ("","/")
assert not origin.username and not origin.password and not origin.query
target=os.environ.get("FTP_SERVER","")
ftp_origin=urlsplit(target if "://" in target else "ftps://"+target)
assert ftp_origin.scheme in ("ftp","ftps") and ftp_origin.hostname
assert ftp_origin.port in (None,21)
assert not ftp_origin.username and not ftp_origin.password
assert ftp_origin.path in ("","/") and not ftp_origin.query
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
root="/domains/"+origin.hostname+"/.pse-rag-index"

def read(ftp,rel,cap):
    result=io.BytesIO()
    def recv(chunk):
        if result.tell()+len(chunk)>cap:
            raise ValueError("Bounded private index limit exceeded")
        result.write(chunk)
    ftp.retrbinary("RETR "+root+"/"+rel,recv,blocksize=65536)
    return result.getvalue()

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ftp_origin.hostname,ftp_origin.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    ready_raw=read(ftp,"ready.json",250000)
    ready=json.loads(ready_raw)
    assert isinstance(ready,dict) and ready.get("document_index_version")==7
    generation=ready.get("generation","")
    assert isinstance(generation,str) and re.fullmatch(
        r"[0-9]{14}-[0-9a-f]{12}",generation
    )
    rel="generations/"+generation+"/search-vi.json.gz"
    compressed=read(ftp,rel,25*1024*1024)
    assert len(compressed)>=1000 and compressed.startswith(b"\x1f\x8b")
    with tempfile.TemporaryDirectory(prefix="pse-rag-private-benchmark-") as tmp:
        rootdir=Path(tmp)
        (rootdir/"ready.json").write_bytes(ready_raw)
        dest=rootdir/"generations"/generation
        dest.mkdir(parents=True)
        (dest/"search-vi.json.gz").write_bytes(compressed)
        result=subprocess.run(
            ["php","-d","memory_limit=256M","-d","max_execution_time=30",
             "scripts/pse-rag-v7-live-index-performance.php",str(rootdir)],
            capture_output=True,text=True,timeout=180,check=False
        )
        if result.returncode!=0:
            # Private source snippets, stack trace, secrets or paths must never
            # be echoed from the child process. Classify only the exit status.
            stderr=result.stderr.lower()
            if "allowed memory size" in stderr and "exhausted" in stderr:
                failure="php_memory_exhausted"
            elif "maximum execution time" in stderr:
                failure="php_execution_timeout"
            elif "uncaught" in stderr and "runtimeexception" in stderr:
                failure="benchmark_runtime_contract"
            elif "parse error" in stderr or "syntax error" in stderr:
                failure="php_parse_failure"
            else:
                failure="other_php_runtime_error"
            # No stack traces or file paths; metadata-only classification.
            print("RG2_046_PRIVATE_BENCHMARK=FAIL class="+failure+
                  " nonzero="+str(result.returncode))
            raise SystemExit(1)
        outputs=[line for line in result.stdout.splitlines()
                 if line.startswith(("RG2_046_RUNNER_COPY_PROBE=",
                                     "RG2_046_PRIVATE_BENCHMARK=PASS"))]
        assert len(outputs)==2,"Runner failed to report both aggregate measurement markers"
        metric=json.loads(outputs[0].split("=",1)[1])
        assert metric.get("not_production_php_fpm_latency") is True
        assert metric.get("not_full_wordpress_build_time") is True
        assert metric.get("php_memory_limit_mib")==256
        for line in outputs:
            print(line)
        print("RG2_046_SOURCE_COPY_BOUNDS=PASS version=7 private_index_bytes="+
              str(len(compressed))+" no_content_leak=1 ftps_writes=0")
