#!/usr/bin/env python3
"""PSE v7 immutable generation financial source-health diagnostics (READ ONLY).

Read only private versioned index metadata. Print counts and verification
statuses, never OCR transcript text, raw chat, private paths or credentials.
"""
import collections
import ftplib
import gzip
import io
import json
import os
import re
import ssl
from urllib.parse import urlsplit

def env_value(key):
    arr=[]
    for line in os.environ.get("ENV_FILE","").splitlines():
        line=line.strip().removeprefix("export ")
        if line.startswith(key+"="):
            arr.append(line.split("=",1)[1].strip().strip("'\""))
    assert len(arr)==1
    return arr[0]

wp=urlsplit(env_value("WC_URL"))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.path in ("","/") and wp.port in (None,443)
ft=urlsplit(os.environ["FTP_SERVER"] if "://" in os.environ["FTP_SERVER"] else "ftps://"+os.environ["FTP_SERVER"])
assert ft.scheme in ("ftp","ftps") and ft.hostname and ft.port in (None,21)
base="/domains/"+wp.hostname+"/.pse-rag-index"

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ft.hostname,ft.port or 21);ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);ftp.prot_p()
    def read(path,limit):
        buf=io.BytesIO()
        def add(chunk):
            if buf.tell()+len(chunk)>limit: raise ValueError("Private RAG proof exceeded byte limit")
            buf.write(chunk)
        ftp.retrbinary("RETR "+base+"/"+path,add,blocksize=65536)
        return buf.getvalue()
    ready=json.loads(read("ready.json",200000))
    assert int(ready.get("document_index_version",0))>=7 and not ready.get("rollback_hold")
    generation=str(ready.get("generation",""))
    assert re.fullmatch(r"\d{14}-[a-f0-9]{12}",generation)
    prefix="generations/"+generation+"/"
    facts=json.loads(gzip.decompress(read(prefix+"facts-vi.json.gz",3_000_000)))
    search=json.loads(gzip.decompress(read(prefix+"search-vi.json.gz",15_000_000)))
    assert facts.get("locale")=="vi" and search.get("locale")=="vi"
    rows=[r for r in facts.get("facts",[]) if isinstance(r,dict)]
    reviews=[r for r in facts.get("needs_review",[]) if isinstance(r,dict)]
    print("RG2_FINANCE_READY_VERSION="+str(ready.get("document_index_version")))
    print("RG2_FINANCE_PARSER_REVISION="+str(ready.get("financial_parser_revision","unset")))
    assert int(ready.get("financial_parser_revision") or 0)>=4, "Source-bound financial parser rev4 has not yet published an active generation"
    print("RG2_FINANCE_GENERATION_FACTS="+str(len(rows)))
    print("RG2_FINANCE_GENERATION_NEEDS_REVIEW="+str(len(reviews)))
    print("RG2_FINANCE_READY_FACTS_VI="+str(ready.get("financial_facts",{}).get("vi")))
    print("RG2_FINANCE_READY_REVIEW_VI="+str(ready.get("financial_needs_review",{}).get("vi")))
    years=collections.Counter(str(x.get("report_year","unknown")) for x in rows)
    print("RG2_FINANCE_FACTS_BY_YEAR="+json.dumps(dict(years),sort_keys=True))
    # A missing currency unit may only be accepted when BOTH comparative
    # columns in the corrected report agree and the explicit VND source from
    # the immediately previous fiscal year independently corroborates them.
    def proof(f):
        if f.get("verification")=="cross_statement":
            return f.get("raw_unit") in ("vnd","thousand_vnd","million_vnd")
        if f.get("verification")!="cross_document_unit" or f.get("raw_unit")!="vnd":
            return False
        return any(p.get("verification")=="cross_statement" and p.get("raw_unit")=="vnd"
                   and p.get("report_year")==f.get("report_year",0)-1
                   and p.get("period_type")==f.get("period_type")
                   and p.get("metric")==f.get("metric")
                   and p.get("statement_scope")==f.get("statement_scope")
                   and p.get("signed_decimal")==f.get("comparative_ytd_signed_decimal")
                   and p.get("source_sha256")==f.get("unit_attestation_source_sha256")
                   and p.get("citation_url")==f.get("unit_attestation_url")
                   for p in rows)

    for year in (2025,2026):
        matching=[r for r in rows
                  if r.get("report_year")==year and r.get("period_type")=="YTD9"
                  and r.get("metric")=="profit_before_tax" and proof(r)]
        print("RG2_FINANCE_VERIFIED_YTD9_"+str(year)+"="+str(len(matching)))
        print("RG2_FINANCE_YTD9_"+str(year)+"_UNIQUE_VALUES="+str(len(set(
            str(r.get("signed_decimal","")) for r in matching))))
    original="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
    print("RG2_FINANCE_2025_ORIGINAL_VERIFIED="+str(any(
        r.get("citation_url")==original and r.get("report_year")==2025
        and r.get("verification")=="cross_statement" for r in rows)).lower())
    corrected=[r for r in rows if r.get("report_year")==2026
        and proof(r)
        and "/2026/11/20261104-" in str(r.get("citation_url",""))]
    print("RG2_FINANCE_2026_CORRECTED_VERIFIED="+str(len(corrected)))
    assert len(corrected)==1 and proof(corrected[0]), "Corrected 2026 primary PDF lacks verified VND unit chain"
    assert len([v for v in rows if v.get("report_year")==2025
                and v.get("metric")=="profit_before_tax"
                and v.get("verification")=="cross_statement"
                and v.get("raw_unit")=="vnd"])>=1, "2025 original primary PDF verification missing"
    chunks=search.get("chunks",{})
    for label,predicate in (
      ("2025_ORIGINAL",lambda u:u==original),
      ("2026_CORRECTED",lambda u:"/2026/11/20261104-" in u)):
        matches=[r for r in chunks.values() if isinstance(r,dict)
                 and r.get("type")=="document"
                 and predicate(str(r.get("url","")))
                 and str(r.get("text","")).strip()]
        print("RG2_FINANCE_"+label+"_DOC_CHUNKS="+str(len(matches)))
    print("RG2_FINANCE_INDEX_READONLY=PASS CMS_WRITES=0 FTPS_WRITES=0 LLM_CALLS=0")
