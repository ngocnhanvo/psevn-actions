#!/usr/bin/env python3
"""RG2-001 authoritative WordPress ID vs immutable private RAG index (read-only).

No raw WP bodies, customer data, private OCR transcripts or secrets in logs.
No full rebuild. Distinguishes current source inventory from index-time totals.
"""
import collections, ftplib, gzip, io, json, os, re, ssl
from pathlib import Path
from urllib.parse import urlsplit

data=json.loads(Path("pse-rag-auth-source-inventory.json").read_text())
assert data.get("complete") is True and data.get("source")=="wordpress-authenticated"
assert set(data.get("types",{}))=={"post","page","product"}
for kind,ids in data["types"].items():
    assert len(ids)==int(data["counts"][kind]) and ids==sorted(set(ids))
    assert all(isinstance(i,int) and i>0 for i in ids)
env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ")
    if line.startswith("WC_URL="):
        env["WC_URL"]=line.split("=",1)[1].strip().strip("'\"")
wp=urlsplit(env["WC_URL"])
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.path in ("","/") and wp.port in (None,443)
ft=urlsplit(os.environ["FTP_SERVER"] if "://" in os.environ["FTP_SERVER"] else
            "ftps://"+os.environ["FTP_SERVER"])
assert ft.scheme in ("ftp","ftps") and ft.hostname and ft.port in (None,21)
root="/domains/"+wp.hostname+"/.pse-rag-index"

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ft.hostname,ft.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    def get(relative,limit=15000000):
        output=io.BytesIO()
        def receive(chunk):
            if output.tell()+len(chunk)>limit:
                raise ValueError("Private RAG inventory exceeded bounded size")
            output.write(chunk)
        ftp.retrbinary("RETR "+root+"/"+relative,receive,blocksize=65536)
        return output.getvalue()
    ready=json.loads(get("ready.json",250000))
    assert int(ready.get("document_index_version",0))==7
    gen=ready.get("generation","")
    assert re.fullmatch(r"\d{14}-[0-9a-f]{12}",gen)
    ids={key:set(values) for key,values in data["types"].items()}
    owner_ids=set().union(*ids.values())
    indexed={}
    by_kind=collections.Counter()
    indexed_docs=collections.Counter()
    for locale in ("vi","en"):
        try:
            index=json.loads(gzip.decompress(get("generations/"+gen+"/search-"+locale+".json.gz")))
        except ftplib.error_perm as exc:
            if str(exc).startswith("550"):
                print("RG2_INDEX_LOCALE_MISSING="+locale)
                continue
            raise
        assert index.get("locale")==locale
        chunks=index.get("chunks",{})
        assert isinstance(chunks,dict)
        for c in chunks.values():
            if not isinstance(c,dict):
                continue
            kind=str(c.get("type",""))
            raw_id=str(c.get("id","")).split(":",1)[0]
            if kind in ids and raw_id.isdecimal():
                id=int(raw_id)
                key=(kind,id)
                indexed[key]=locale
                by_kind[(locale,kind)]+=1
            elif kind=="document":
                indexed_docs[locale]+=1
        print("RG2_INDEX_CHUNKS_"+locale+"="+str(len(chunks)))
    covered={kind:{pid for (t,pid) in indexed if t==kind} for kind in ids}
    missing={kind:ids[kind]-covered[kind] for kind in ids}
    stale={kind:covered[kind]-ids[kind] for kind in ids}
    print("RG2_INDEX_ACTIVE_VERSION="+str(ready.get("document_index_version")))
    print("RG2_INDEX_PUBLISHED_AT="+str(ready.get("indexed_at","unknown"))[:42])
    print("RG2_INDEX_READY_DISCOVERED="+str(ready.get("discovered_source_posts","unknown")))
    print("RG2_INDEX_READY_ELIGIBLE="+str(ready.get("eligible_source_posts","unknown")))
    print("RG2_INDEX_READY_SKIPS="+json.dumps(ready.get("skipped_by_reason",{}),sort_keys=True))
    for kind in ("post","page","product"):
        print("RG2_WP_INDEX_RECONCILE "+kind+" published="+str(len(ids[kind]))+
             " indexed_parents="+str(len(covered[kind]&ids[kind]))+
             " missing_parent="+str(len(missing[kind]))+
             " stale_parent="+str(len(stale[kind])))
        # Source IDs are public editor IDs, but avoid disclosing every CMS ID in CI logs.
        print("RG2_WP_MISSING_SAMPLE_"+kind+"="+json.dumps(sorted(missing[kind])[:15]))
        print("RG2_WP_STALE_SAMPLE_"+kind+"="+json.dumps(sorted(stale[kind])[:15]))
    total=sum(len(x) for x in ids.values())
    print("RG2_WP_INDEX_TOTAL "+json.dumps({
        "published":total,
        "indexed_parents":sum(len(covered[k]&ids[k]) for k in ids),
        "missing_parent":sum(len(missing[k]) for k in ids),
        "stale_parent":sum(len(stale[k]) for k in ids),
        "index_documents":dict(indexed_docs),
        "skipped_reason_from_ready_is_historical":True,
    },sort_keys=True))
    print("RG2_WP_INDEX_INVENTORY=OBSERVED READ_ONLY=PASS full_document_link_parity=NOT_YET_VERIFIED")
