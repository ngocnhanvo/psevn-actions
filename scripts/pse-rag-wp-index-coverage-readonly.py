#!/usr/bin/env python3
"""RG2-001 authoritative WordPress ID vs immutable private RAG index (read-only).

No raw WP bodies, customer data, private OCR transcripts or secrets in logs.
No full rebuild. Distinguishes current source inventory from index-time totals.
"""
import collections, ftplib, gzip, hashlib, io, json, os, re, ssl
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote, urlsplit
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
    def read_metadata_batch(relatives, byte_limit, max_workers=3):
        """Bounded read-only FTPS fanout on disposable CI runners only.

        Each TLS connection is private to one thread. We never retry stale
        source IDs or swallow FTP protocol failures. A 550 deleted-by-Cron
        manifest is represented as None for the caller to classify as drift.
        """
        if not relatives:
            return {}
        assert len(relatives)<=1000 and byte_limit<=80000
        workers=min(max_workers,len(relatives))
        partitions=[relatives[n::workers] for n in range(workers)]
        def fetch_partition(items):
            result={}
            with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as connection:
                connection.connect(ft.hostname,ft.port or 21)
                connection.auth()
                connection.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
                connection.prot_p()
                for relative in items:
                    assert relative.startswith(("source-status/","ocr-queue/"))
                    assert ".." not in relative and "/" not in relative.split("/",1)[1]
                    output=io.BytesIO()
                    def receive(chunk):
                        if output.tell()+len(chunk)>byte_limit:
                            raise ValueError("Bounded private source metadata file overflow")
                        output.write(chunk)
                    try:
                        connection.retrbinary("RETR "+root+"/"+relative,receive,blocksize=65536)
                    except ftplib.error_perm as exc:
                        if str(exc).startswith("550"):
                            result[relative]=None
                            continue
                        raise
                    result[relative]=output.getvalue()
            return result
        with ThreadPoolExecutor(max_workers=workers) as pool:
            fragments=list(pool.map(fetch_partition,partitions))
        combined={}
        for fragment in fragments:
            combined.update(fragment)
        assert len(combined)==len(relatives),"FTPS metadata fanout incomplete"
        print("RG2_BOUNDED_FTPS_METADATA_READ=PASS files="+str(len(relatives))+
              " max_connections="+str(workers)+" writes=0")
        return combined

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
    authoritative=data.get("authoritative_db") or []
    assert len(authoritative)==sum(map(len,ids.values())),"Private WordPress source inventory absent"
    source={int(r["id"]):r for r in authoritative}
    kind_of={pid:kind for kind in ("post","page","product") for pid in ids[kind]}
    assert len(kind_of)==len(source),"Authoritative owner type map collision"
    assert len(source)==len(authoritative),"Duplicated database source ID"
    assert set(source)==set().union(*ids.values()),"Database identities differ from REST"
    status_counts=collections.Counter()
    for kind in ("post","page","product"):
        language=collections.Counter(source[id]["lang"] for id in ids[kind])
        for id in ids[kind]:
            st=source[id].get("state") or "no_status_manifest"
            status_counts[(kind,st)]+=1
        print("RG2_DB_VERIFIED_LANG_"+kind+"="+json.dumps(dict(language),sort_keys=True))
    print("RG2_DB_SOURCE_STATUS_STATES="+json.dumps({
        kind:dict(collections.Counter(st for (type,st),n in status_counts.items()
             for _ in range(n) if type==kind))
        for kind in ids},sort_keys=True))
    print("RG2_DB_AUTHORITATIVE_SOURCE_IDS=PASS count="+str(len(source))+
          " source=WP_posts+latest_product_lang_meta+private_source_manifest")
    # A source with only PDF/TablePress chunks must be distinguished from
    # a missing source. Index 'document' record IDs encode their public owner.
    document_owners=set()
    table_owners=set()
    indexed_document_urls=set()
    for locale in ("vi","en"):
        try:
            search=json.loads(gzip.decompress(get("generations/"+gen+"/search-"+locale+".json.gz")))
        except ftplib.error_perm as exc:
            if str(exc).startswith("550"): continue
            raise
        for row in search.get("chunks",{}).values():
            if not isinstance(row,dict): continue
            ident=str(row.get("id","")).split(":",1)[0]
            kind=str(row.get("type",""))
            if kind=="document":
                match=re.match(r"^media-(\d+)-",ident)
                if match: document_owners.add(int(match.group(1)))
                indexed_document_urls.add(str(row.get("url","")))
            if kind in ("tablepress","table"):
                match=re.match(r"^table-(\d+)-",ident)
                if match: table_owners.add(int(match.group(1)))
    detail=data.get("details") or {}
    # Independent WordPress source shortcode scan vs actual published v7 table
    # chunks. A page merely mentioning a table shortcode is NOT index proof.
    table_ref_ids=set()
    for kind in ("post","page","product"):
        for pid in ids[kind]:
            meta=detail[kind][str(pid)]
            if meta.get("table_shortcode") and source[pid]["lang"] in ("vi","en"):
                table_ref_ids.add(pid)
    table_covered_ids=table_ref_ids.intersection(table_owners)
    # Current PHP PSE tableRecords() stores type="tablepress", not "table".
    # The identifier prefix alone is insufficient without the canonical type.
    print("RG2_017_TABLEPRESS_REFERENCES_INDEX_PROOF="+json.dumps({
        "published_shortcode_owner_count":len(table_ref_ids),
        "published_owners_with_actual_table_chunks":len(table_covered_ids),
        "published_owners_without_table_chunks":len(table_ref_ids-table_owners),
        "actual_table_chunk_owner_count":len(table_owners),
        "read_only":True,
    },sort_keys=True))
    for kind in ("post","page","product"):
        rows=detail.get(kind) or {}
        assert len(rows)==len(ids[kind]), "Missing authenticated source detail rows"
        documented=set(int(p) for p in rows)
        assert documented==ids[kind], "Detail IDs do not match authoritative count"
        owner_only=[pid for pid in ids[kind] if pid not in {i for (t,i) in indexed if t==kind}
                    and pid in (document_owners|table_owners)]
        truly_absent=[pid for pid in ids[kind] if pid not in {i for (t,i) in indexed if t==kind}
                      and pid not in (document_owners|table_owners)]
        by_lang=collections.Counter(
            ("rest_field_hidden" if not rows[str(pid)]["lang_exposed"] else
             (rows[str(pid)]["lang"] or "rest_field_empty")) for pid in truly_absent)
        linked=[(pid,url) for pid,r in ((id,rows[str(id)]) for id in ids[kind])
                for url in r.get("linked_document_urls",[])]
        unindexed=[(pid,url) for pid,url in linked if url not in indexed_document_urls]
        print("RG2_OWNER_ONLY_"+kind+"="+str(len(owner_only)))
        print("RG2_NO_KNOWN_INDEX_RECORD_"+kind+"="+str(len(truly_absent)))
        print("RG2_ABSENT_REST_FIELD_STATUS_"+kind+"="+json.dumps(dict(by_lang),sort_keys=True))
        print("RG2_LINKED_PUBLIC_FILES_"+kind+"="+str(len(linked)))
        print("RG2_LINKED_FILES_NO_DOC_CHUNKS_"+kind+"="+str(len(unindexed)))
        print("RG2_LINKED_FILES_NO_DOC_CHUNKS_SAMPLE_"+kind+"="+
              json.dumps([x[0] for x in unindexed[:12]]))
    print("RG2_WORDPRESS_AUTHORITATIVE_LANGUAGE_DISCLOSURE=CHECKED")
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
    # Distinguish missing language, usable content, document-only candidates
    # and unsynced source manifests instead of counting every 754 as "lost".
    for kind in ("post","page","product"):
        missing_ids=ids[kind]-covered[kind]
        lang_missing={i for i in missing_ids if source[i]["lang"]=="missing"}
        lang_invalid={i for i in missing_ids if source[i]["lang"]=="invalid"}
        with_valid_lang=missing_ids-lang_missing-lang_invalid
        unattempted={i for i in with_valid_lang if not source[i].get("state")}
        with_doc_link={i for i in with_valid_lang if int(source[i].get("document_links") or 0)>0}
        with_table={i for i in with_valid_lang if source[i].get("has_table")}
        with_text={i for i in with_valid_lang if source[i].get("has_body")}
        print("RG2_VERIFIED_UNINDEXED_REASONS_"+kind+"="+json.dumps({
            "total_no_parent_chunk":len(missing_ids),
            "current_db_missing_language":len(lang_missing),
            "current_db_invalid_language":len(lang_invalid),
            "valid_lang_no_parent_chunk":len(with_valid_lang),
            "valid_lang_without_last_attempt":len(unattempted),
            "valid_lang_with_visible_body":len(with_text),
            "valid_lang_with_document_link":len(with_doc_link),
            "valid_lang_with_table_shortcode":len(with_table)
        },sort_keys=True))
        print("RG2_VALID_LANG_ABSENT_SAMPLE_"+kind+"="+json.dumps(sorted(with_valid_lang)[:12]))
    total=sum(len(x) for x in ids.values())
    print("RG2_WP_INDEX_TOTAL "+json.dumps({
        "published":total,
        "indexed_parents":sum(len(covered[k]&ids[k]) for k in ids),
        "missing_parent":sum(len(missing[k]) for k in ids),
        "stale_parent":sum(len(stale[k]) for k in ids),
        "index_documents":dict(indexed_docs),
        "skipped_reason_from_ready_is_historical":True,
    },sort_keys=True))
    # Source-linked public files must be classified by CURRENT authoritative
    # language; invalid-locale references are not eligible indexed omissions.
    from_lang=collections.Counter()
    from_docs=collections.Counter()
    published_file_formats=collections.Counter()
    missing_file_formats=collections.Counter()
    unexpected_urls=[]
    for kind in ("post","page","product"):
        for owner_id in ids[kind]:
            meta=data["details"][kind][str(owner_id)]
            langs=source[owner_id]["lang"]
            for url in meta.get("linked_document_urls",[]):
                assert url.startswith("/wp-content/uploads/"),"Private or external source link was captured"
                extension=urlsplit(url).path.rsplit(".",1)[-1].lower()
                assert extension in ("pdf","doc","docx","xls","xlsx","ppt","pptx","odt","ods","txt"),"Unexpected linked document suffix"
                from_lang[langs]+=1
                published_file_formats[extension]+=1
                if url not in indexed_document_urls:
                    from_docs[langs]+=1
                    missing_file_formats[extension]+=1
                    if langs in ("vi","en") and len(unexpected_urls)<12:
                        unexpected_urls.append(owner_id)
    print("RG2_PUBLISHED_LINK_COUNTS_BY_AUTHORITATIVE_LANGUAGE="+json.dumps(dict(from_lang),sort_keys=True))
    print("RG2_UNINDEXED_DOCUMENT_LINK_COUNTS_BY_LANGUAGE="+json.dumps(dict(from_docs),sort_keys=True))
    print("RG2_PUBLISHED_DOCUMENT_FILE_FORMAT_PARITY="+json.dumps({
        ext:{"published":published_file_formats[ext],
             "indexed":published_file_formats[ext]-missing_file_formats[ext],
             "missing":missing_file_formats[ext]}
        for ext in sorted(published_file_formats)
    },sort_keys=True))
    print("RG2_VALID_LANG_NO_DOCUMENT_CHUNK_OWNER_SAMPLE="+json.dumps(unexpected_urls))
    # Bounded readback of exactly those published owners whose latest status
    # is partial/failure. Read metadata ONLY, never transcripts or document bytes.
    affected=[row for row in authoritative if str(row.get("state","")).endswith("_partial")
              or row.get("state") in ("document_limit_exceeded","extraction_failed","ocr_pending",
                  "invalid_permalink","no_usable_document","document_byte_budget_exceeded")]
    assert len(affected)<=len(owner_ids)<=1000,"Private source scan must stay within verified published ID set"
    classes=collections.Counter()
    failing_ids=[]
    failure_by_owner={}
    status_files=["source-status/"+str(int(row["id"]))+".json" for row in affected]
    status_bytes=read_metadata_batch(status_files,80000)
    for row in affected:
        owner=int(row["id"])
        if owner not in owner_ids: continue
        raw=status_bytes.get("source-status/"+str(owner)+".json")
        assert raw is not None,"Verified published owner source status unexpectedly absent"
        record=json.loads(raw)
        assert int(record.get("post_id",0))==owner,"Wrong source status document"
        # OCR sidecars can complete and WP-Cron can update private source-status
        # between authoritative DB read and this slower FTPS manifest scan.
        # This is NOT a WordPress postmeta mutation. Report the drift explicitly
        # and withhold atomic-parity acceptance, rather than aborting the entire
        # provenance report after hundreds of bounded read-only transfers.
        state=str(record.get("state",""))
        if state != str(row.get("state","")):
            classes["owner:status_changed_during_audit"]+=1
        classes["state:"+state]+=1
        checked_issues=[]
        for issue in record.get("failed_documents",[])[:32]:
            reason=str(issue.get("reason",""))
            doc_id=str(issue.get("document_id",""))
            if re.fullmatch(r"[a-z_]{1,50}",reason):
                classes["document:"+reason]+=1
                if re.fullmatch(r"media-[0-9]+-(?:file-[a-f0-9]{20}|[0-9]+)",doc_id):
                    checked_issues.append((doc_id,reason))
        failure_by_owner[owner]=checked_issues
        if int(record.get("ocr_pending") or 0)>0:
            classes["owner:ocr_pending"]+=1
            classes["ocr_jobs"]+=int(record.get("ocr_pending") or 0)
        if record.get("table_truncated"):classes["owner:table_truncated"]+=1
        if state in ("document_limit_exceeded","document_byte_budget_exceeded",
                     "invalid_permalink","empty_body") and len(failing_ids)<12:
            failing_ids.append(owner)
    print("RG2_SOURCE_PARTIAL_FAILURE_CLASSES="+json.dumps(dict(classes),sort_keys=True))
    print("RG2_PARTIAL_SOURCE_OWNERS="+str(len(affected)))
    print("RG2_SOURCE_STATUS_DRIFT_DURING_AUDIT="+str(classes["owner:status_changed_during_audit"]))
    print("RG2_SOURCE_STATUS_SNAPSHOT_ATOMIC="+str(classes["owner:status_changed_during_audit"]==0).lower())
    print("RG2_PARTIAL_STATUS_SAMPLE="+json.dumps(failing_ids))
    # Link vs immutable OCR-queue identity (source_id + public path + digest).
    # Counts include each owner-path only once; this is a read-only inventory,
    # NOT permission to process all queue entries on a hosting worker.
    try:
        manifest_names=ftp.nlst(root+"/ocr-queue")
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"): manifest_names=[]
        else: raise
    manifest_names=[n for n in manifest_names if re.fullmatch(
        r"[0-9a-f]{64}-[1-9][0-9]*\.json",str(n).rsplit("/",1)[-1])]
    assert len(manifest_names)<=500, "OCR queue exceeds bounded metadata-only audit"
    ocr_items={}
    digests=collections.defaultdict(set)
    ocr_locale=collections.Counter()
    queue_drift=0
    manifest_relatives=["ocr-queue/"+name.rsplit("/",1)[-1] for name in manifest_names]
    manifests=read_metadata_batch(manifest_relatives,3500)
    for name in manifest_names:
        # WordPress may acknowledge a verified SHA-bound transcript while this
        # concurrent audit reads its queue; report drift, never invent data.
        raw=manifests.get("ocr-queue/"+name.rsplit("/",1)[-1])
        if raw is None:
            queue_drift+=1
            continue
        meta=json.loads(raw)
        digest=str(meta.get("sha256",""))
        owner=meta.get("source_post_id")
        url=str(meta.get("public_url",""))
        lang=meta.get("locale")
        assert meta.get("version")==1 and re.fullmatch(r"[a-f0-9]{64}",digest)
        assert isinstance(owner,int) and owner in owner_ids
        assert url.startswith("/wp-content/uploads/") and url.endswith(".pdf")
        assert lang in ("vi","en") and source[owner]["lang"]==lang, "OCR owner locale changed"
        assert name.rsplit("/",1)[-1]==digest+"-"+str(owner)+".json","OCR manifest name mismatch"
        assert (owner,url) not in ocr_items,"Duplicate OCR source owner/path"
        ocr_items[(owner,url)]=digest
        digests[digest].add(owner)
        ocr_locale[lang]+=1
    linked_by_owner={
        (pid,url) for kind in ids for pid in ids[kind]
        for url in data["details"][kind][str(pid)].get("linked_document_urls",[])
        if source[pid]["lang"] in ("vi","en")
    }
    missing_link_pairs={(owner,url) for owner,url in linked_by_owner
                        if url not in indexed_document_urls}
    exact_queued=missing_link_pairs.intersection(ocr_items)
    pending_without_link=set(ocr_items)-linked_by_owner
    missing_without_ocr=missing_link_pairs-set(ocr_items)
    print("RG2_OCR_QUEUE_MANIFEST_DRIFT_DURING_AUDIT="+str(queue_drift))
    print("RG2_OCR_QUEUE_SNAPSHOT_ATOMIC="+str(queue_drift==0).lower())
    print("RG2_OCR_QUEUE_OWNER_PATH_PROOF="+json.dumps({
        "queue_manifests":len(ocr_items),
        "queue_unlinked_during_read":queue_drift,
        "unique_pdf_binary_sha":len(digests),
        "locale":dict(ocr_locale),
        "valid_lang_unique_link_pairs":len(linked_by_owner),
        "missing_doc_chunk_link_pairs":len(missing_link_pairs),
        "matched_ocr_queue_owner_links":len(exact_queued),
        "eligible_links_without_ocr":len(missing_without_ocr),
        "ocr_manifests_without_rest_body_link":len(pending_without_link),
    },sort_keys=True))
    # Bounded public owner IDs let the already-approved scoped WordPress
    # rescan ingest completed original-SHA OCR without broad rebuild or CMS edits.
    # Never log original paths, document contents or private SHA hashes.
    assert len(exact_queued)<=25, "Unexpectedly broad pending public PDF queue"
    pending_owners=sorted({int(owner) for owner,_ in exact_queued})
    print("RG2_OCR_PENDING_PUBLIC_OWNER_IDS="+json.dumps(pending_owners))
    # The OCR runner creates only the private sha.txt. It does not itself
    # cause WordPress to ingest these files. Use a strict FTPS SIZE check.
    ftp.voidcmd("TYPE I")
    ready_owner_ids=set()
    for owner,url in sorted(exact_queued):
        digest=ocr_items[(owner,url)]
        try:
            size=ftp.size(root+"/ocr/"+digest+".txt")
            if isinstance(size,int) and 20<=size<=180000:
                ready_owner_ids.add(int(owner))
        except ftplib.error_perm as exc:
            if not str(exc).startswith("550"): raise
    print("RG2_OCR_READY_PUBLIC_OWNER_IDS="+json.dumps(sorted(ready_owner_ids)))
    print("RG2_OCR_PENDING_OWNER_READBACK=PASS public_ids_only=1 no_private_paths=1")
    # Prove every unindexed, unqueued public owner+URL has either a
    # precise per-document reason or stays explicitly UNRESOLVED. Never
    # equate a failed owner with a specific URL without its stable identity.
    gap_reasons=collections.Counter()
    gap_unknown_owners=set()
    # Observe ONLY the 25 or fewer unqueued, published first-party upload links.
    # FTPS SIZE has no content read and no file mutation. A 550 can mean absent
    # OR access denied, so never claim an absent source from that alone.
    ftp.voidcmd("TYPE I")
    file_states=collections.Counter()
    unresolved_file_states=collections.Counter()
    oversized_pdf_owners=set()
    def public_upload_state(url):
        raw=urlsplit(url).path
        decoded=unquote(raw)
        if (not decoded.startswith("/wp-content/uploads/")
            or ".." in decoded.split("/") or "//" in decoded
            or any(ord(c)<32 for c in decoded)):
            return "unsafe_or_unsupported_path"
        try:
            count=ftp.size("/domains/"+wp.hostname+"/public_html"+decoded)
        except ftplib.error_perm as e:
            if str(e).startswith("550"):
                return "not_readable_or_missing"
            raise
        if not isinstance(count,int):
            return "size_unknown"
        if count == 0: return "file_present_empty"
        if count > 134217728: return "file_present_exceeds_128mib"
        if count > 67108864: return "file_present_64_to_128mib"
        if count > 33554432: return "file_present_32_to_64mib"
        if count > 16777216: return "file_present_16_to_32mib"
        return "file_present_within_16mib"
    gap_types=collections.Counter()
    gap_provenance=collections.Counter()
    unresolved_provenance=collections.Counter()
    owners_with_numeric_media=set()
    unqueued_owner_diagnostics={}
    for owner,url in sorted(missing_without_ocr):
        # PSE converts public href paths using PHP rawurldecode() before
        # computing the stable media-file ID. Compare exactly ONE unquote,
        # not the URL-encoded spelling returned by WordPress REST.
        canonical=unquote(urlsplit(url).path)
        candidates={
            "media-"+str(owner)+"-file-"+hashlib.sha256(url.encode("utf-8")).hexdigest()[:20],
            "media-"+str(owner)+"-file-"+hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:20],
        }
        exact=[reason for doc_id,reason in failure_by_owner.get(owner,[])
               if doc_id in candidates]
        extension=canonical.rsplit(".",1)[-1].lower() if "." in canonical else "none"
        if not re.fullmatch(r"[a-z0-9]{1,8}",extension): extension="invalid"
        gap_types[extension]+=1
        locations=data["details"][kind_of[owner]][str(owner)].get(
            "linked_document_sources",{}).get(url,[])
        assert isinstance(locations,list) and locations and all(
            item in ("content","excerpt","acf") for item in locations
        ),"Missing bounded link provenance for a verified owner URL"
        field_group="+".join(sorted(set(locations)))
        gap_provenance[field_group]+=1
        file_state=public_upload_state(url)
        file_states[file_state]+=1
        if extension=="pdf" and file_state in (
            "file_present_16_to_32mib","file_present_32_to_64mib",
            "file_present_64_to_128mib","file_present_exceeds_128mib"
        ):
            oversized_pdf_owners.add(owner)
        # Bounded private-source metadata only: no URLs, PDF bytes, post
        # titles, login details or per-document private paths in job logs.
        unqueued_owner_diagnostics[owner]={
            "source_state":str(source[owner].get("state","unknown"))[:64],
            "file_state":file_state,
            "failed_reason_codes":sorted({reason for _,reason in failure_by_owner.get(owner,[])})[:12],
            "numeric_attachment_reference":any(
                re.fullmatch(r"media-"+str(owner)+r"-[0-9]+",doc_id)
                for doc_id,_ in failure_by_owner.get(owner,[])),
        }
        if len(exact)==1:
            gap_reasons["exact:"+exact[0]]+=1
        else:
            # An attachment Media ID is not evidence for this specific href
            # without a URL-to-Media mapping. Preserve unresolved classification.
            if any(re.fullmatch(r"media-"+str(owner)+r"-[0-9]+",doc_id)
                   for doc_id,_ in failure_by_owner.get(owner,[])):
                owners_with_numeric_media.add(owner)
            gap_reasons["unresolved_link_or_attachment_identity"]+=1
            unresolved_file_states[file_state]+=1
            unresolved_provenance[field_group]+=1
            gap_unknown_owners.add(owner)
    print("RG2_OCR_UNQUEUED_LINK_EXTENSIONS="+json.dumps(dict(gap_types),sort_keys=True))
    print("RG2_OVERSIZED_PDF_REINDEX_OWNER_IDS="+json.dumps(sorted(oversized_pdf_owners)))
    print("RG2_OCR_UNQUEUED_FTPS_FILE_STATES="+json.dumps(dict(file_states),sort_keys=True))
    print("RG2_OCR_UNRESOLVED_FTPS_FILE_STATES="+json.dumps(dict(unresolved_file_states),sort_keys=True))
    print("RG2_OCR_UNQUEUED_LINK_PROVENANCE="+json.dumps(dict(gap_provenance),sort_keys=True))
    print("RG2_OCR_UNRESOLVED_LINK_PROVENANCE="+json.dumps(dict(unresolved_provenance),sort_keys=True))
    print("RG2_OCR_UNRESOLVED_NUMERIC_MEDIA_OWNER_COUNT="+str(len(owners_with_numeric_media)))
    assert sum(gap_reasons.values())==len(missing_without_ocr)
    assert len(unqueued_owner_diagnostics)<=25, "Unexpectedly broad diagnostic scope"
    # Distinguish a queued-but-never-executed WP-Cron rescan from a current
    # importer miss. Read only bounded private status metadata for exact owners.
    freshness_files=["source-status/"+str(owner)+".json"
                     for owner in sorted(unqueued_owner_diagnostics)]
    freshness=read_metadata_batch(freshness_files,80000)
    freshness_rows=[]
    for owner in sorted(unqueued_owner_diagnostics):
        raw=freshness.get("source-status/"+str(owner)+".json")
        status=json.loads(raw) if raw else {}
        assert not status or int(status.get("post_id",0))==owner
        timestamp=str(status.get("checked_at",""))
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\+00:00|Z)",timestamp):
            timestamp="UNKNOWN"
        freshness_rows.append({"owner":owner,"last_checked_utc":timestamp,
            "source_complete":status.get("source_complete"),
            "status":status.get("state","not_found"),
            "ocr_pending":int(status.get("ocr_pending") or 0)})
    print("RG2_OCR_UNQUEUED_SOURCE_FRESHNESS="+json.dumps(freshness_rows,sort_keys=True))
    normalized_index_paths={unquote(urlsplit(url).path) for url in indexed_document_urls}
    canonical_alias_owners=sorted({owner for owner,url in missing_without_ocr
        if unquote(urlsplit(url).path) in normalized_index_paths})
    print("RG2_OCR_UNQUEUED_CANONICAL_URL_ALIAS_OWNERS="+json.dumps(canonical_alias_owners))
    print("RG2_OCR_UNQUEUED_OWNER_REASONS="+json.dumps(
        [{"owner":owner,**unqueued_owner_diagnostics[owner]}
         for owner in sorted(unqueued_owner_diagnostics)],sort_keys=True))
    print("RG2_OCR_UNQUEUED_LINK_CLASSIFICATION="+json.dumps(
        dict(gap_reasons),sort_keys=True))
    print("RG2_OCR_UNRESOLVED_OWNER_SAMPLE="+json.dumps(sorted(gap_unknown_owners)[:12]))
    print("RG2_OCR_LINK_GAP_OWNER_SAMPLE="+json.dumps(
        sorted({x[0] for x in missing_without_ocr})[:12]))
    print("RG2_DOCUMENT_LINK_EXPLAINED="+str(
        not gap_unknown_owners and classes["owner:status_changed_during_audit"]==0
        and queue_drift==0).lower())
    print("RG2_OCR_INDEX_RECONCILIATION=OBSERVED read_only=1 "
          "source_status_snapshot_atomic="+str(classes["owner:status_changed_during_audit"]==0).lower()
          +" queued_not_automatically_processed=1")
    print("RG2_SOURCE_SKIP_CLASS_DIAGNOSTIC=PASS no_public_private_data=1 FTPS_WRITES=0")
    # Final P0 acceptance is an explicit all-source/all-original-link gate,
    # NOT the success of a read-only script or a completed OCR queue run.
    # A public post with empty effective content is a classified exclusion;
    # a stale parent, orphan link, missing source or untrusted OCR is not.
    empty_exclusions={
        pid for kind in ids for pid in missing[kind]
        if source[pid].get("state")=="empty_body"
        and source[pid]["lang"] in ("vi","en")
        # The rendered body can be empty despite nonempty raw HTML
        # (published Page 79300); only independently verified effective
        # empty_body is a safe exclusion, not a raw-html length heuristic.
        and not source[pid].get("has_table")
        and not source[pid].get("document_links")
    }
    all_absent={pid for kind in ids for pid in missing[kind]}
    proof=(
        total>0
        and all(source[pid]["lang"] in ("vi","en")
                for kind in ids for pid in ids[kind])
        and all(not stale[kind] for kind in ids)
        and all_absent==empty_exclusions
        and len(missing_link_pairs)==0
        and not any(missing_file_formats.values())
        and not ocr_items and not pending_without_link
        and not queue_drift and not affected
        and classes["owner:status_changed_during_audit"]==0
        and not gap_unknown_owners and not missing_without_ocr
        and not (table_ref_ids-table_owners)
    )
    summary={
        "published":total,
        "indexed_parent":total-len(all_absent),
        "classified_empty_parent":len(empty_exclusions),
        "public_link_pairs":len(linked_by_owner),
        "published_pdf_links":published_file_formats["pdf"],
        "indexed_pdf_links":published_file_formats["pdf"]-missing_file_formats["pdf"],
        "published_doc_links":published_file_formats["doc"],
        "indexed_doc_links":published_file_formats["doc"]-missing_file_formats["doc"],
        "pending_ocr":len(ocr_items),
        "stale_parent":sum(len(stale[k]) for k in ids),
        "partial_status":len(affected),
        "source_snapshot_atomic":not classes["owner:status_changed_during_audit"],
        "read_only":True,
    }
    print("RG2_001_FULL_SOURCE_INDEX_PARITY="+
          ("PASS " if proof else "NOT_YET_VERIFIED ")+
          json.dumps(summary,sort_keys=True))
    print("RG2_WP_INDEX_INVENTORY=OBSERVED READ_ONLY=PASS full_document_link_parity="+
          ("PASS" if proof else "NOT_YET_VERIFIED"))
