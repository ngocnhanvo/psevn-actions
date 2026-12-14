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
from urllib.parse import urlsplit, unquote
from urllib.request import Request, urlopen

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

    # RG2-021: inspect REAL immutable published fact rows, not a mocked parser.
    # Fiscal page/column coordinates are bound to the original SHA-256 binary;
    # 'comparative' is a prior-year COLUMN, never silently treated as current.
    def signed_decimal(value):
        return isinstance(value,str) and re.fullmatch(r"-?(?:0|[1-9][0-9]{0,17})",value) is not None

    typed=0
    typed_years=set()
    for fact in rows:
        if fact.get("report_year") not in (2025,2026) or fact.get("metric")!="profit_before_tax":
            continue
        year=int(fact["report_year"])
        assert isinstance(fact.get("schema"),int) and fact["schema"]>=1, "Finance schema missing"
        assert fact.get("period_type")=="YTD9", "Q3-alone period cannot replace cumulative 9M"
        assert fact.get("period_start")==f"{year}-01-01"
        assert fact.get("period_end")==f"{year}-09-30"
        assert fact.get("aggregation")=="cumulative" and fact.get("basis")=="current"
        assert fact.get("statement_scope") in ("unspecified","separate","consolidated")
        assert fact.get("raw_unit") in ("vnd","thousand_vnd","million_vnd")
        assert signed_decimal(fact.get("signed_decimal")), "No valid signed current VND amount"
        assert signed_decimal(fact.get("comparative_ytd_signed_decimal")), "Prior-year comparative column absent"
        assert fact.get("source_column")=="current_cumulative" and fact.get("source_column_index")==3
        assert isinstance(fact.get("source_page_income"),int) and fact["source_page_income"]>0
        assert isinstance(fact.get("source_page_cashflow"),int) and fact["source_page_cashflow"]>0
        assert isinstance(fact.get("source_sha256"),str) and re.fullmatch(r"[0-9a-f]{64}",fact["source_sha256"])
        assert isinstance(fact.get("document_id"),str) and 0<len(fact["document_id"])<180
        assert isinstance(fact.get("citation_url"),str) and re.fullmatch(
            r"/wp-content/uploads/[0-9]{4}/[0-9]{2}/[^/?#\s]+\.pdf",fact["citation_url"])
        assert fact.get("revision_kind") in ("original","correction")
        assert proof(fact),"Structured fact does not have independently verifiable monetary unit"
        typed+=1
        typed_years.add(year)
    # OCR may reveal the original 2026 filing alongside its verified correction.
    # Source evidence should be retained, while end-user 2026 facts cite only
    # the source-bound correction, never whichever copy happened to index first.
    assert typed>=2 and typed_years=={2025,2026} and len(rows)>=typed, (
        "Both reporting years need fully typed, independently verified page/column facts")
    print("RG2_021_TYPED_FINANCE_FACTS="+str(typed))
    print("RG2_021_FINANCE_SOURCE_MULTIPLICITY=PASS extra_original_allowed=1")
    print("RG2_021_YEAR_PERIOD_CURRENT_PRIOR_SCOPE_UNIT_SIGNED_PAGE_COLUMN_SHA=PASS")
    print("RG2_021_INDEX_READONLY=PASS CMS_WRITES=0 INDEX_WRITES=0")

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
    # RG2-052: test what a VISITOR receives from actual pse.vn citations,
    # not only whether an FTP file exists on admin hosting.
    public_pdfs=[]
    for year in (2025,2026):
        verified=[f for f in rows if f.get("report_year")==year
                  and f.get("metric")=="profit_before_tax"
                  and f.get("period_type")=="YTD9" and proof(f)]
        if year==2025:
            candidates=[f for f in verified if
                str(f.get("citation_url",""))==original
                and f.get("revision_kind")=="original"]
        else:
            candidates=[f for f in verified if
                "/2026/11/20261104-" in str(f.get("citation_url",""))
                and f.get("revision_kind")=="correction"]
        assert len(candidates)==1, "Ambiguous authoritative public original/correction for "+str(year)
        relative=str(candidates[0].get("citation_url",""))
        assert re.fullmatch(r"/wp-content/uploads/[0-9]{4}/[0-9]{2}/[A-Za-z0-9._%+-]+\.pdf",relative), "Unsafe public PDF citation"
        public_pdfs.append((year,relative))
    assert len(set(rel for _,rel in public_pdfs))==2,"Two independent original public PDF citations required"
    for year,relative in public_pdfs:
        request=Request("https://pse.vn"+relative,method="GET",headers={
            "Accept":"application/pdf","User-Agent":"PSE-RAG-Public-Citation-ReadOnly/1.0"})
        with urlopen(request,timeout=45) as response:
            status=response.status
            public_host=urlsplit(response.geturl()).hostname
            kind=response.headers.get("Content-Type","").split(";",1)[0].strip().lower()
            prefix_bytes=response.read(8)
        assert status==200 and public_host in ("pse.vn","www.pse.vn","admin.pse.vn"), "PDF citation redirected outside PSE or HTTP not 200"
        assert kind in ("application/pdf","application/octet-stream") and prefix_bytes.startswith(b"%PDF"), "Visitor citation is not a real PDF"
        print("RG2_052_PUBLIC_PDF_"+str(year)+"=PASS http=200 pdf_header=1 first_party=1")
    # Audit all source links for first-party structure; GET a deterministic,
    # bounded per-type sample so QA does not hammer public WordPress/Astro.
    all_by_kind=collections.defaultdict(set)
    checked=0
    for chunk in chunks.values():
        if not isinstance(chunk,dict):
            continue
        url=str(chunk.get("url","")).strip()
        if not url:
            continue
        parsed=urlsplit(url)
        decoded=unquote(parsed.path)
        assert url.startswith("/") and not url.startswith("//"), "Nonrelative RAG citation"
        assert not parsed.scheme and not parsed.netloc and not parsed.fragment, "External or fragment citation"
        assert "\\" not in decoded and ".." not in decoded.split("/"), "Path traversal in public RAG citation"
        assert "example.com" not in url.lower() and "localhost" not in url.lower(), "Placeholder RAG citation"
        assert not decoded.startswith(("/wp-admin/","/.pse-rag-index/")), "Private or administrative citation"
        kind=str(chunk.get("type","")).strip().lower()
        if kind in ("document","post","page","product"):
            all_by_kind[kind].add(url)
        checked+=1
    assert checked>0 and len(all_by_kind)>=3, "Document, article and page categories must be present"
    samples=[]
    already={url for _,url in public_pdfs}
    for kind in ("post","page","product","document"):
        pool=sorted(url for url in all_by_kind.get(kind,set()) if url not in already)
        for relative in pool[:2]:
            samples.append((kind,relative))
    assert len(samples)>=5 and len(samples)<=8, "Expected bounded stratified source sample"
    for kind,relative in samples:
        req=Request("https://pse.vn"+relative,method="GET",headers={
            "Accept":"*/*","User-Agent":"PSE-RAG-Indexed-Public-Citation-QA/1.0"})
        with urlopen(req,timeout=35) as response:
            status=response.status
            final_host=urlsplit(response.geturl()).hostname
            mime=response.headers.get("Content-Type","").split(";",1)[0].strip().lower()
            magic=response.read(8)
        assert status==200 and final_host in ("pse.vn","www.pse.vn","admin.pse.vn"), (
            "Indexed "+kind+" URL not publicly served: "+relative[:130])
        if urlsplit(relative).path.lower().endswith(".pdf"):
            assert magic.startswith(b"%PDF"), "Indexed PDF citation returned non-PDF body"
        print("RG2_052_PUBLIC_INDEX_CATEGORY="+kind+" HTTP=200 first_party=1")
    print("RG2_052_ALL_INDEX_CITATION_URLS_CANONICAL=PASS checked_chunks="+str(checked))
    print("RG2_052_STRATIFIED_LIVE_HTTP=PASS sample="+str(len(samples))+
          " source_types="+str(len(all_by_kind))+" CMS_WRITES=0 FTPS_WRITES=0")
    print("RG2_052_PUBLIC_FINANCIAL_CITATIONS=PASS count=2 bad_external_urls=0 CMS_WRITES=0 FTPS_WRITES=0")
    print("RG2_FINANCE_INDEX_READONLY=PASS CMS_WRITES=0 FTPS_WRITES=0 LLM_CALLS=0")
