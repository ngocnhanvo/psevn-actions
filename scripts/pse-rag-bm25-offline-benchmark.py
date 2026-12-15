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
    # The *live* immutable generation may already be compact. Reconstruct
    # the legacy posting map strictly on this disposable runner so that
    # measured A/B baselines remain on the SAME source and chunks, not on
    # unrelated production generations. Never write reconstructed data back.
    decoded=gzip.decompress(payload)
    assert len(decoded)<180*1024*1024, "Unexpected decompressed index expansion"
    index_map=json.loads(decoded)
    del decoded
    postings=index_map.get("postings")
    assert isinstance(postings,dict) and len(postings)>100
    format_name=index_map.get("posting_format")
    assert format_name in (None,"json_term_map_v1")
    is_live_compact=format_name=="json_term_map_v1"
    if is_live_compact:
        assert all(isinstance(v,str) and 0<len(v)<=2*1024*1024
                   for v in postings.values())
        original_payload=payload
        for term,encoded in list(postings.items()):
            assert isinstance(term,str)
            mapped=json.loads(encoded)
            assert isinstance(mapped,dict) and mapped
            postings[term]=mapped
        index_map.pop("posting_format",None)
        baseline_payload=gzip.compress(json.dumps(index_map,
            ensure_ascii=False,separators=(",",":")).encode("utf-8"),compresslevel=6)
    else:
        assert all(isinstance(v,dict) and v for v in postings.values())
        baseline_payload=payload
        for term,frequencies in list(postings.items()):
            assert isinstance(term,str)
            postings[term]=json.dumps(frequencies,ensure_ascii=False,separators=(",",":"))
        index_map["posting_format"]="json_term_map_v1"
        original_payload=gzip.compress(json.dumps(index_map,
            ensure_ascii=False,separators=(",",":")).encode("utf-8"),compresslevel=6)
    del index_map,postings
    assert 1000<len(baseline_payload)<15*1024*1024
    assert 1000<len(original_payload)<15*1024*1024
    index=Path(td)/"private-vi-legacy-index.gz"
    index.write_bytes(baseline_payload)
    index.chmod(0o600)
    packed_index=Path(td)/"private-vi-compact-index.gz"
    packed_index.write_bytes(original_payload)
    packed_index.chmod(0o600)
    print("RG2_046_ACTIVE_GENERATION_FORMAT="+
          ("json_term_map_v1" if is_live_compact else "legacy_term_map")+
          " corpus_a_b_same_original_generation=1 read_only=1")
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
    # Reference is the reconstructed legacy posting shape with the SAME
    # chunks; packed variant is the unchanged LIVE production bytes when
    # the active generation has already switched to compact postings.
    reference=json.loads(allowed[0].split("=",1)[1])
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
    print("RG2_046_SAME_GENERATION_COMPARISON=PASS live_compact="+
          str(is_live_compact).lower()+" legacy_bytes="+str(len(baseline_payload))+
          " compact_bytes="+str(len(original_payload))+
          " ranked_answer_identity=1 no_hosting_write=1")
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
