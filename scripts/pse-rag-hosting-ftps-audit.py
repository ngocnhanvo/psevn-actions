#!/usr/bin/env python3
"""Read-only PSE hosting directory and existing BM25 index size audit."""
import ftplib
import gzip
import re
import io
import json
import os
import ssl
from urllib.parse import urlsplit

config = {}
for line in os.environ.get("ENV_FILE", "").splitlines():
    line = line.strip().removeprefix("export ").strip()
    if "=" in line:
        k, v = line.split("=", 1)
        config[k.strip()] = v.strip().strip("\"'")
hosts = {}
for k in ("WC_URL", "WC_URL_CLIENT"):
    u = urlsplit(config.get(k, ""))
    if not (u.scheme == "https" and u.hostname and not u.username and not u.password
            and u.port in (None, 443) and u.path in ("", "/") and not u.query and not u.fragment):
        raise SystemExit("PSE_FTPS_AUDIT=INVALID_ENV_ORIGIN")
    hosts[k] = u.hostname
if hosts["WC_URL"] not in ("admin.pse.vn", "admin-pse.webnvn.com") or hosts["WC_URL_CLIENT"] != "pse.vn":
    raise SystemExit("PSE_FTPS_AUDIT=WRONG_SITE")
raw = os.environ.get("FTP_SERVER", "")
u = urlsplit(raw if "://" in raw else "ftps://" + raw)
if not (u.scheme in ("ftp", "ftps") and u.hostname and u.port in (None, 21)
        and not u.username and not u.password and u.path in ("", "/") and not u.query):
    raise SystemExit("PSE_FTPS_AUDIT=INVALID_FTP_ENDPOINT")
if not os.environ.get("FTP_USERNAME") or not os.environ.get("FTP_PASSWORD"):
    raise SystemExit("PSE_FTPS_AUDIT=MISSING_FTP_AUTH")
ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=22)
try:
    ftp.connect(u.hostname, u.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    roots = {
        "WORDPRESS": "/domains/" + hosts["WC_URL"] + "/public_html",
        "FRONTEND": "/domains/" + hosts["WC_URL_CLIENT"] + "/public_html",
    }
    for name, root in roots.items():
        try:
            ftp.cwd(root)
            print("PSE_HOST_FTPS_" + name + "_ROOT=READABLE")
        except ftplib.error_perm:
            print("PSE_HOST_FTPS_" + name + "_ROOT=UNAVAILABLE")
    # Pure read-only FTP control-channel probes. SITE QUOTA is an optional
    # provider extension, not a universal FTP feature. STAT may include
    # capacity only on some servers. Never disclose raw server reply: it can
    # contain hostnames, IPs, user IDs or absolute filesystem paths.
    import re
    quota_values = {}
    for command in ("SITE QUOTA", "STAT"):
        try:
            reply = ftp.sendcmd(command)
        except ftplib.all_errors:
            continue
        for field, raw_value in re.findall(
            r"(?i)\\b(used|limit|free|available|total)\\s*(?:space|disk)?\\s*[:=]\\s*([0-9][0-9., ]{0,22}\\s*(?:TiB|GiB|MiB|KiB|TB|GB|MB|KB|B|bytes))\\b",
            reply,
        ):
            label = field.upper()
            value = raw_value.strip()
            if label not in quota_values and len(value) <= 36:
                quota_values[label] = value
        if quota_values:
            break
    print("PSE_HOST_FTPS_DISK_QUOTA_REPORT=" + (
        json.dumps(quota_values, sort_keys=True) if quota_values else "NOT_EXPOSED_BY_SERVER"
    ))
    # Published Q3/2026 reports: diagnose whether legacy public PDFs physically
    # live in WordPress uploads, frontend uploads, both, or neither.
    source_files = {
        "Q3_2026_CBTT": "2026/10/pse-legacy-76977-01-285604171799.pdf",
        "Q3_2026_CORRECTION": "2026/11/20261104-CV-26-83-DNB-HDQT-Dinh_chinh_thong_tin_da_cong_bo_trong_BCTC_quy_3.2026.pdf",
    }
    try:
        ftp.voidcmd("TYPE I")
    except ftplib.all_errors:
        pass
    for name, root in roots.items():
        for source_name, relative in source_files.items():
            path = root + "/wp-content/uploads/" + relative
            try:
                bytes_found = ftp.size(path)
                print("PSE_FISCAL_PDF_" + name + "_" + source_name + "_BYTES="
                      + str(bytes_found if isinstance(bytes_found, int) else "UNKNOWN"))
            except ftplib.all_errors:
                print("PSE_FISCAL_PDF_" + name + "_" + source_name + "=NOT_PRESENT")
    # Read only the WordPress wp-content control-file presence and public log
    # metadata. Never print log text, any existing .htaccess text, or paths.
    wp_content = roots["WORDPRESS"] + "/wp-content"
    def file_state(item):
        try:
            size = ftp.size(wp_content + "/" + item)
        except ftplib.all_errors:
            return "NOT_PRESENT_OR_UNREADABLE"
        if not isinstance(size,int) or size<0:
            return "UNKNOWN"
        return "EXISTS_ZERO_BYTES" if size==0 else "EXISTS_NONEMPTY"
    print("PSE_HOST_WP_CONTENT_HTACCESS="+file_state(".htaccess"))
    print("PSE_HOST_WP_CONTENT_DEBUG_LOG="+file_state("debug.log"))
    # Cross-check .htaccess absence without reading or exposing its contents.
    # A 550 SIZE alone cannot distinguish absence from access denial.
    htaccess_visibility="UNKNOWN"
    try:
        entries=list(ftp.mlsd(wp_content))
        htaccess_visibility=("PRESENT" if any(name.rsplit("/",1)[-1]==".htaccess"
                             for name,_ in entries) else "ABSENT_BY_MLSD")
    except ftplib.all_errors:
        try:
            listed=ftp.nlst(wp_content)
            htaccess_visibility=("PRESENT" if any(name.rsplit("/",1)[-1]==".htaccess"
                                 for name in listed) else "ABSENT_BY_NLST_WEAK")
        except ftplib.all_errors:
            pass
    print("PSE_HOST_WP_CONTENT_HTACCESS_LISTING="+htaccess_visibility)
    origin = "/domains/" + hosts["WC_URL"]
    indexroot = origin + "/.pse-rag-index"
    try:
        ftp.cwd(indexroot)
    except ftplib.error_perm:
        print("PSE_HOST_FTPS_RAG_INDEX=NOT_ACCESSIBLE_AT_CONFIGURED_ROOT")
    else:
        for item in ("ready.json", "search-vi.json.gz", "search-en.json.gz"):
            try:
                sz = ftp.size(item)
                print("PSE_HOST_FTPS_FILE_" + item.replace(".", "_").replace("-", "_").upper() +
                      "_BYTES=" + str(sz if sz is not None else "UNKNOWN"))
            except ftplib.error_perm:
                print("PSE_HOST_FTPS_FILE_" + item.replace(".", "_").replace("-", "_").upper() +
                      "_BYTES=NOT_ACCESSIBLE")
        ready = io.BytesIO()
        try:
            ftp.retrbinary("RETR ready.json", ready.write, blocksize=8192)
            if ready.tell() > 100_000:
                raise RuntimeError("RAG index status exceeds expected size")
            stats = json.loads(ready.getvalue().decode("utf-8"))
            if isinstance(stats, dict):
                docs = stats.get("documents")
                locales = stats.get("locales")
                print("PSE_HOST_FTPS_RAG_DOCUMENT_INDEX_VERSION=" +
                      str(stats.get("document_index_version", "legacy")))
                if isinstance(docs, int) and 0 <= docs < 10000000:
                    print("PSE_HOST_FTPS_RAG_DOCUMENTS=" + str(docs))
                if isinstance(locales, dict):
                    for lang in ("vi", "en"):
                        n = locales.get(lang)
                        if isinstance(n, int) and 0 <= n < 100000000:
                            print("PSE_HOST_FTPS_RAG_CHUNKS_" + lang.upper() + "=" + str(n))
        except (ftplib.error_perm, ValueError, UnicodeDecodeError, OSError):
            print("PSE_HOST_FTPS_RAG_STATS=UNAVAILABLE")
        # Inspect only the *active* immutable generation format. Read and
        # decompress on the disposable QA runner, never on WordPress. Print
        # no document text, postings, local paths, credentials or SHA values.
        try:
            gen = stats.get("generation") if isinstance(stats, dict) else None
            assert isinstance(gen,str) and re.fullmatch(
                r"[0-9]{14}-[a-f0-9]{12}",gen)
            payload = io.BytesIO()
            def append_index(chunk):
                if payload.tell()+len(chunk)>25*1024*1024:
                    raise ValueError("Active generation exceeds bounded index transfer")
                payload.write(chunk)
            ftp.retrbinary(
                "RETR "+indexroot+"/generations/"+gen+"/search-vi.json.gz",
                append_index,blocksize=65536)
            raw_index=gzip.decompress(payload.getvalue())
            assert 10000<len(raw_index)<180*1024*1024
            compact=b'"posting_format":"json_term_map_v1"' in raw_index
            legacy=b'"postings":{' in raw_index and not compact
            assert compact or legacy, "Unexpected indexed posting schema"
            print("RG2_046_ACTIVE_IMMUTABLE_POSTINGS_FORMAT="+
                  ("json_term_map_v1" if compact else "legacy_term_map"))
            print("RG2_046_LIVE_FORMAT_SAFETY=PASS bounded=1 immutable=1 no_content_logged=1")
        except (ftplib.all_errors,ValueError,OSError,AssertionError,EOFError):
            print("RG2_046_LIVE_FORMAT_SAFETY=UNAVAILABLE")
        building = io.BytesIO()
        try:
            ftp.retrbinary("RETR build.json", building.write, blocksize=8192)
            state = json.loads(building.getvalue().decode("utf-8"))
            print("PSE_HOST_FTPS_RAG_BUILD_OFFSET=" + str(state.get("offset", 0)))
            print("PSE_HOST_FTPS_RAG_BUILD_INDEXED=" + str(state.get("indexed", 0)))
        except (ftplib.error_perm, ValueError, UnicodeDecodeError, OSError):
            print("PSE_HOST_FTPS_RAG_BUILD=NOT_ACTIVE")
    # Read only compact, non-sensitive health metadata. A missing/latest
    # success must not be confused with a specific rescan succeeding.
    try:
        health_raw = io.BytesIO()
        def health_recv(part):
            if health_raw.tell() + len(part) > 16000:
                raise ValueError("Unexpected health manifest size")
            health_raw.write(part)
        ftp.retrbinary("RETR " + indexroot + "/health.json", health_recv, blocksize=4096)
        health = json.loads(health_raw.getvalue())
        allowed_op = {"sync", "publish", "build", "schedule", "build-item"}
        if not isinstance(health, dict):
            raise ValueError("Invalid health format")
        for label, key in (("LATEST", "latest"), ("UNRESOLVED", "unresolved_error")):
            e = health.get(key)
            if not isinstance(e, dict):
                print("PSE_RAG_HEALTH_" + label + "=NONE")
                continue
            op = e.get("operation")
            pid = e.get("post_id", 0)
            at = e.get("at", 0)
            summary = {
                "operation": op if op in allowed_op else "unknown",
                "post_id": pid if type(pid) is int and 0 <= pid <= 999999 else 0,
                "at_epoch": at if type(at) is int and 0 < at < 2147483647 else 0,
            }
            if label == "LATEST":
                summary["ok"] = e.get("ok") is True
            else:
                name = str(e.get("error_class", ""))
                summary["error_class"] = name if name in ("RuntimeException",
                    "Error", "Exception", "TypeError", "ValueError") else "other"
            print("PSE_RAG_HEALTH_" + label + "=" + json.dumps(summary, sort_keys=True))
        sample=health.get("last_publisher_resources")
        if isinstance(sample,dict):
            at=sample.get("at")
            elapsed=sample.get("elapsed_ms")
            peak=sample.get("peak_php_bytes")
            sapi=sample.get("php_sapi")
            safe=(type(at) is int and 0<at<2147483647
                and type(elapsed) is int and 0<=elapsed<=3600000
                and type(peak) is int and 0<peak<=1099511627776
                and sapi in ("fpm-fcgi","cli","cgi-fcgi","apache2handler"))
            if safe:
                print("RG2_046_PUBLISHER_REAL_PHP_SAMPLE="+json.dumps({
                    "at_epoch":at,"ok":sample.get("ok") is True,
                    "elapsed_ms":elapsed,"php_peak_bytes":peak,"php_sapi":sapi,
                    "scope":"incremental_real_host_process_readonly"
                },sort_keys=True))
            else:
                print("RG2_046_PUBLISHER_REAL_PHP_SAMPLE=INVALID_PRIVATE_VALUES")
        else:
            print("RG2_046_PUBLISHER_REAL_PHP_SAMPLE=NOT_YET_RECORDED")
    except (ftplib.all_errors, ValueError, UnicodeDecodeError, OSError):
        print("PSE_RAG_HEALTH_PRIVATE=UNAVAILABLE")
    # Read-only finite classification for PSE's exact SHA-verified
    # outstanding public PDF owners. Never expose source URL/filename,
    # digest, binary data, OCR text, credentials, or private directory.
    try:
        queue_names=ftp.nlst(indexroot+"/ocr-queue")
        queue_names=[v for v in queue_names if re.fullmatch(
            r"[a-f0-9]{64}-[1-9][0-9]*\.json",v.rsplit("/",1)[-1])]
        assert len(queue_names)<=25, "Unexpectedly broad OCR queue"
        held={}
        for name in ftp.nlst(indexroot+"/ocr-held"):
            filename=name.rsplit("/",1)[-1]
            if not re.fullmatch(r"[a-f0-9]{64}\.json",filename):
                continue
            if len(held)>=25: raise ValueError("Too many held PDF records")
            packet=io.BytesIO()
            def take_hold(chunk):
                if packet.tell()+len(chunk)>3500:
                    raise ValueError("Oversized held OCR metadata")
                packet.write(chunk)
            ftp.retrbinary("RETR "+name,take_hold,blocksize=4096)
            info=json.loads(packet.getvalue())
            if info.get("sha256")!=filename[:-5]:
                raise ValueError("Held OCR digest/identity mismatch")
            held[filename[:-5]]=info
        owners=[]
        for name in queue_names:
            filename=name.rsplit("/",1)[-1]
            m=re.fullmatch(r"([a-f0-9]{64})-([1-9][0-9]*)\.json",filename)
            if not m:continue
            packet=io.BytesIO()
            def take_queue(chunk):
                if packet.tell()+len(chunk)>3500:
                    raise ValueError("Oversized PDF queue metadata")
                packet.write(chunk)
            ftp.retrbinary("RETR "+name,take_queue,blocksize=4096)
            info=json.loads(packet.getvalue())
            owner=int(m.group(2))
            digest=m.group(1)
            assert info.get("sha256")==digest and info.get("source_post_id")==owner
            assert info.get("locale") in ("vi","en")
            hold=held.get(digest,{})
            reason=hold.get("reason","none")
            assert reason in ("none","page_limit_exceeded","invalid_pdf_structure",
                              "ocr_transcript_rejected")
            pages=hold.get("pages",0)
            assert type(pages) is int and 0<=pages<=100000
            size=info.get("bytes")
            assert type(size) is int and 0<size<=67108864
            long_candidate=(reason=="page_limit_exceeded" and 35<pages<=150
                and hold.get("version")==1)
            owners.append({
                "owner":owner,"reason":reason,"pages":pages,
                "ocr_done":reason=="none",
                "source_bytes_band":("0-16MiB" if size<=16777216 else "16-64MiB"),
                "sha_shard":int(digest[:8],16)%4,
                "long_candidate":long_candidate,
                "held_version_valid":hold.get("version")==1,
                "held_state":str(hold.get("state",""))[:45],
            })
        print("RG2_001_HELD_PDF_OWNER_REASONS="+json.dumps(sorted(
            owners,key=lambda x:x["owner"]),sort_keys=True))
        print("RG2_001_HELD_PDF_AUDIT=PASS private_source_only=1 no_file_content=1")
    except (ftplib.all_errors,ValueError,UnicodeDecodeError,OSError,
            AssertionError,EOFError):
        print("RG2_001_HELD_PDF_AUDIT=UNAVAILABLE")
    # Confirm only the existence/count of immutable private OCR transcripts.
    # Never print private filenames or data. This is an FTPS read-only audit.
    try:
        ftp.cwd(indexroot + "/ocr")
        import re
        names = ftp.nlst()
        verified = sum(1 for item in names
                       if re.fullmatch(r"[0-9a-f]{64}\.txt", item.rsplit("/", 1)[-1]))
        print("PSE_RAG_PRIVATE_VERIFIED_OCR_FILES=" + str(verified))
    except ftplib.all_errors:
        print("PSE_RAG_PRIVATE_VERIFIED_OCR_FILES=UNAVAILABLE")
    print("PSE_HOST_FTPS_FREE_RAM=NOT_OBSERVABLE_OVER_FTPS")
    print("PSE_HOST_FTPS_DISK_CAPACITY=" + (
        "PARTIAL_PROVIDER_QUOTA" if quota_values else "NOT_OBSERVABLE_OVER_FTPS"))
    print("PSE_HOST_FTPS_AUDIT=PASS READ_ONLY=true")
finally:
    try:
        ftp.quit()
    except ftplib.all_errors:
        ftp.close()
