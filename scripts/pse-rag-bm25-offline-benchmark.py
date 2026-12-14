#!/usr/bin/env python3
"""Read live private RAG index over FTP/TLS, measure offline PHP BM25 peak RAM.
No CMS calls, writes, LLM calls, or source content in logs.
"""
import ftplib, gzip, io, json, os, re, ssl, subprocess, tempfile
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
    # Offline-only compact posting representation: JSON strings preserve each
    # exact term -> chunk frequency map, but avoid decoding every map on query.
    # This is a PROTOTYPE, not a published WordPress index generation.
    reference=json.loads(allowed[0].split("=",1)[1])
    copy=json.loads(gzip.decompress(payload))
    postings=copy.get("postings")
    assert isinstance(postings,dict) and len(postings)>100
    for term, frequencies in list(postings.items()):
        assert isinstance(term,str) and isinstance(frequencies,dict)
        postings[term]=json.dumps(frequencies,ensure_ascii=False,separators=(",",":"))
    packed_payload=gzip.compress(json.dumps(copy,ensure_ascii=False,
        separators=(",",":")).encode("utf-8"),compresslevel=6)
    del copy,postings
    assert 0 < len(packed_payload) < 15000000
    packed_index=Path(td)/"private-vi-packed-index.gz"
    packed_index.write_bytes(packed_payload)
    packed_index.chmod(0o600)
    tested=subprocess.run(["php","-d","memory_limit=256M",
        "scripts/pse-rag-bm25-offline-benchmark.php",str(packed_index),str(source),"packed"],
        text=True,capture_output=True,timeout=105,check=False)
    if tested.returncode:
        print("RG2_046_PACKED_PROTOTYPE=FAIL class=php_runtime returncode="+str(tested.returncode))
        raise SystemExit(1)
    packed_lines=[line for line in tested.stdout.splitlines()
        if line.startswith(("RG2_046_PACKED_SEARCH_METRICS=","RG2_046_PACKED_PROTOTYPE="))]
    assert len(packed_lines)==2, "Missing private compact-index runner metrics"
    metrics=json.loads(packed_lines[0].split("=",1)[1])
    assert metrics["chunks"]==reference["chunks"]
    assert metrics["positive_queries"]==reference["positive_queries"]
    assert metrics["answer_signature"]==reference["answer_signature"], "BM25 answer identity changed"
    assert metrics["packed_prototype"] is True and reference["packed_prototype"] is False
    for line in packed_lines:print(line)
    native=subprocess.run(["php","-d","memory_limit=256M",
        "scripts/pse-rag-bm25-offline-benchmark.php",str(index),str(source),"pack-php"],
        text=True,capture_output=True,timeout=105,check=False)
    if native.returncode:
        print("RG2_046_NATIVE_PHP_PACK=FAIL class=php_runtime returncode="+str(native.returncode))
        raise SystemExit(1)
    native_rows=[line for line in native.stdout.splitlines()
        if line.startswith(("RG2_046_PACKED_SEARCH_METRICS=","RG2_046_PACKED_PROTOTYPE="))]
    assert len(native_rows)==2
    native_metrics=json.loads(native_rows[0].split("=",1)[1])
    assert native_metrics["packed_in_php"] is True
    assert native_metrics["answer_signature"]==reference["answer_signature"]
    assert native_metrics["chunks"]==reference["chunks"]
    print("RG2_046_NATIVE_PHP_PACK_COMPARE="+json.dumps({
        "chunks":native_metrics["chunks"],
        "same_ranked_answers":True,
        "pack_ms":native_metrics["pack_ms"],
        "peak_mib":native_metrics["peak_memory_mib"],
        "reference_peak_mib":reference["peak_memory_mib"],
        "php_limit_mib":256,
        "no_hosting_write":True
    },sort_keys=True))
    print("RG2_046_PACKED_PROTOTYPE_COMPARE="+json.dumps({
        "same_corpus_chunks":metrics["chunks"],
        "identical_ranked_answers":True,
        "reference_peak_mib":reference["peak_memory_mib"],
        "packed_peak_mib":metrics["peak_memory_mib"],
        "peak_memory_saved_mib":round(
            reference["peak_memory_mib"]-metrics["peak_memory_mib"],2),
        "source_content_logged":False,
        "private_index_published":False
    },sort_keys=True))
print("RG2_046_READ_ONLY=PASS INDEX_FROM_PRODUCTION=1 FTP_WRITES=0 NO_PHP_HOSTING_LOAD=1")
