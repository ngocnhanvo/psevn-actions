#!/usr/bin/env python3
"""PSE Q3/2025 exact source-bound financial proof (READ ONLY).

Checks the active *generation* rather than a stale root compatibility file.
Only primary-source cross-statement verified VND facts can pass. No raw OCR
transcripts, chat histories, credentials or customer responses are logged.
"""
import ftplib
import gzip
import io
import json
import os
import re
import ssl
from urllib.parse import urlsplit

TARGET="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"

def env_value(key):
    values=[]
    for line in os.environ.get("ENV_FILE","").splitlines():
        line=line.strip().removeprefix("export ")
        if line.startswith(key+"="):
            values.append(line.split("=",1)[1].strip().strip("'\""))
    if len(values)!=1:
        raise RuntimeError("Missing/ambiguous required private config: "+key)
    return values[0]

wp=urlsplit(env_value("WC_URL"))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.path in ("","/") and wp.port in (None,443)
url=os.environ["FTP_SERVER"]
ft=urlsplit(url if "://" in url else "ftps://"+url)
assert ft.scheme in ("ftp","ftps") and ft.hostname and ft.port in (None,21)
base="/domains/"+wp.hostname+"/.pse-rag-index"

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ft.hostname,ft.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()

    def get(rel,maxbytes=3_000_000):
        out=io.BytesIO()
        def store(block):
            if out.tell()+len(block)>maxbytes:
                raise ValueError("Bounded private proof file too large")
            out.write(block)
        ftp.retrbinary("RETR "+base+"/"+rel,store,blocksize=65536)
        return out.getvalue()

    ready=json.loads(get("ready.json",200000))
    assert isinstance(ready,dict) and int(ready.get("document_index_version",0))>=7
    assert not ready.get("rollback_hold"),"RAG rollback hold is active"
    gen=str(ready.get("generation",""))
    assert re.fullmatch(r"[0-9]{14}-[a-f0-9]{12}",gen),"No active immutable v7 generation"
    prefix="generations/"+gen+"/"

    index=json.loads(gzip.decompress(get(prefix+"search-vi.json.gz",15_000_000)))
    facts=json.loads(gzip.decompress(get(prefix+"facts-vi.json.gz",3_000_000)))
    assert index.get("locale")=="vi" and facts.get("locale")=="vi"
    chunks=index.get("chunks",{})
    assert isinstance(chunks,dict) and chunks

    target_chunks=[v for v in chunks.values()
                   if isinstance(v,dict) and v.get("url")==TARGET
                   and v.get("type")=="document" and v.get("lang")=="vi"
                   and str(v.get("text","")).strip()]
    verified=[v for v in facts.get("facts",[])
              if isinstance(v,dict)
              and v.get("report_year")==2025
              and v.get("period_type")=="YTD9"
              and v.get("metric")=="profit_before_tax"
              and v.get("verification")=="cross_statement"
              and v.get("citation_url")==TARGET
              and v.get("source_column")=="current_cumulative"
              and v.get("raw_unit") in ("vnd","thousand_vnd","million_vnd")
              and re.fullmatch(r"-?(?:0|[1-9][0-9]{0,17})",str(v.get("signed_decimal","")))
              and re.fullmatch(r"[a-f0-9]{64}",str(v.get("source_sha256","")))
              and isinstance(v.get("source_page_income"),int)
              and isinstance(v.get("source_page_cashflow"),int)]
    review=[v for v in facts.get("needs_review",[])
            if isinstance(v,dict) and v.get("status")=="NEEDS_REVIEW"]
    print("RG2_2025_ORIGINAL_INDEXED_CHUNKS="+str(len(target_chunks)))
    print("RG2_2025_ORIGINAL_VERIFIED_FACTS="+str(len(verified)))
    print("RG2_2025_FINANCE_NEEDS_REVIEW_ALL="+str(len(review)))
    assert target_chunks,"Original PDF has no text-bearing chunk in active v7 generation"
    assert verified,"Original PDF exists in index but has no independently validated numeric fact"
    values={str(x["signed_decimal"]) for x in verified}
    scopes={str(x.get("statement_scope","unspecified")) for x in verified}
    assert len(values)==1 and len(scopes)==1,"Ambiguous values or reporting scope"
    amount=next(iter(values))
    assert len(amount.lstrip("-"))<=18 and int(amount)!=0
    print("RG2_2025_V7_FACT_SOURCE_PROOF=PASS first_party_original_pdf=1 cross_statement=1")
    with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as output:
        output.write("amount="+amount+"\n")
