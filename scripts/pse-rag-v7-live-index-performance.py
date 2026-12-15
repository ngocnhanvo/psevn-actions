#!/usr/bin/env python3
"""Read-only private production RAG v7 index clone, measured on disposable PHP CLI.

Loads a bounded compressed index over validated PSE FTPS. Never emits source
text/FTPS credentials. This does NOT claim production PHP-FPM p95 or rebuild time.
"""
import ftplib
import gzip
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
    # Existing pre-compact RagIndex baseline cannot read string postings.
    # Compare only the current production binary for load/search p95; a
    # separate same-generation legacy-vs-packed benchmark tests the A/B.
    raw=gzip.decompress(compressed)
    assert 10000<len(raw)<180*1024*1024
    head=json.loads(raw)
    fmt=head.get("posting_format")
    assert fmt in (None,"json_term_map_v1"), "Unreviewed posting format"
    active_compact=fmt=="json_term_map_v1"
    del raw,head

    with tempfile.TemporaryDirectory(prefix="pse-rag-private-benchmark-") as tmp:
        rootdir=Path(tmp)
        (rootdir/"ready.json").write_bytes(ready_raw)
        dest=rootdir/"generations"/generation
        dest.mkdir(parents=True)
        (dest/"search-vi.json.gz").write_bytes(compressed)
        # Both variants use the SAME immutable private generation copy,
        # identical queries, 256MiB process limit, separate disposable PHP
        # processes, and exact reviewed before/after RagIndex source files.
        def run_variant(label, source):
            assert label in ("baseline","optimized")
            source=Path(source).resolve()
            assert source.is_file(), "Pinned RagIndex source missing"
            env2=os.environ.copy()
            env2["RG2_BENCH_RAG_SOURCE_FILE"]=str(source)
            result=subprocess.run(
                ["php","-d","memory_limit=256M","-d","max_execution_time=30",
                 "scripts/pse-rag-v7-live-index-performance.php",str(rootdir)],
                capture_output=True,text=True,timeout=180,check=False,env=env2
            )
            if result.returncode!=0:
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
                print("RG2_046_PRIVATE_BENCHMARK=FAIL variant="+label+
                      " class="+failure+" nonzero="+str(result.returncode))
                raise SystemExit(1)
            outputs=[line for line in result.stdout.splitlines()
                     if line.startswith(("RG2_046_RUNNER_COPY_PROBE=",
                                         "RG2_046_PRIVATE_BENCHMARK=PASS"))]
            assert len(outputs)==2,"Missing aggregate PHP measurement markers"
            metric=json.loads(outputs[0].split("=",1)[1])
            assert metric.get("not_production_php_fpm_latency") is True
            assert metric.get("not_full_wordpress_build_time") is True
            assert metric.get("php_memory_limit_mib")==256
            return metric
        current=run_variant("optimized",
            "source-php/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php")
        assert current["source_search_samples"]==24
        # Aggregate-only. A legacy-only A/B is meaningful while the active
        # generation is legacy; after compact cutover, source-php-before is
        # no longer compatible. Never misreport its absent search hits.
        print("RG2_046_RUNNER_COPY_PROBE="+json.dumps(current,separators=(",",":")))
        if active_compact:
            print("RG2_046_CURRENT_COMPACT_COPY=PASS active_immutable=1"+
                  " 256MiB_limit=1 source_search_samples=24"+
                  " no_production_FPM_p95_claim=1")
        else:
            old=run_variant("baseline",
                "source-php-before/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php")
            assert old["index_chunks"]==current["index_chunks"],"A/B corpus drift"
            assert old["nonempty_synthetic_queries"]==current["nonempty_synthetic_queries"]
            assert old["source_search_samples"]==current["source_search_samples"]==24
            improvement=round(old["peak_real_mib"]-current["peak_real_mib"],2)
            print("RG2_046_SAME_CORPUS_AB="+json.dumps({
                "index_chunks":current["index_chunks"],
                "before_peak_mib":old["peak_real_mib"],
                "after_peak_mib":current["peak_real_mib"],
                "memory_saved_mib":improvement,
                "before_load_search_p95_ms":old["load_plus_search_p95_ms"],
                "after_load_search_p95_ms":current["load_plus_search_p95_ms"],
                "is_same_immutable_index_generation":True,
                "not_production_php_fpm":True,
                "no_host_writes":True,
            },sort_keys=True,separators=(",",":")))
        print("RG2_046_PRIVATE_BENCHMARK=PASS no_source_content_logged=1 no_live_cms_write=1")
        print("RG2_046_SOURCE_COPY_BOUNDS=PASS version=7 private_index_bytes="+
              str(len(compressed))+" no_content_leak=1 ftps_writes=0")
