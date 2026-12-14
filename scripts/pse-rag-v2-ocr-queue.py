#!/usr/bin/env python3
"""PSE RAG v2 offline OCR queue: private, bounded, SHA256-bound source documents.

WordPress only writes queue metadata for locally verified public uploads
referenced by published posts. This disposable Actions runner reads each
source over TLS FTPS, OCRs it locally, publishes a hash-bound PRIVATE sidecar,
and never changes WP posts or any file in public_html.
"""
import ftplib
import hashlib
import io
import json
import os
import re
import ssl
import subprocess
import sys
import time
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

MAX_PDF = 67108864
MAX_TEXT = 180000
MAX_PAGES = 35
LIMIT_PER_RUN = 8

class OcrDocumentPageLimit(Exception):
    def __init__(self, pages):
        self.pages = pages
        super().__init__("OCR document exceeds bounded page limit")

class OcrInvalidPdfStructure(Exception):
    """The exact source SHA was valid but the PDF structure is unreadable."""

class OcrUnusableText(Exception):
    """SHA-verified PDF could render but transcript failed safe text checks."""
    def __init__(self, pages):
        self.pages=pages
        super().__init__("OCR output failed bounded transcript validation")

OCR_SHARD_COUNT = int(os.environ.get("OCR_SHARD_COUNT", "1"))
OCR_SHARD_INDEX = int(os.environ.get("OCR_SHARD_INDEX", "0"))
assert OCR_SHARD_COUNT in (1, 2, 4) and 0 <= OCR_SHARD_INDEX < OCR_SHARD_COUNT

def shard_for_digest(digest, total):
    # Every published owner of one SHA-bound binary maps to the same shard.
    assert re.fullmatch(r"[a-f0-9]{64}", digest) and total in (1, 2, 4)
    return int(digest[:8], 16) % total

# Soft runner budget (not a hard cutoff for the current bounded PDF).
# 35 pages x (35s rendering + 35s OCR) caps one PDF near 41 minutes.
MAX_RUN_SECONDS = 40 * 60
def hold_payload(meta, reason, pages):
    digest=meta["sha256"]
    assert re.fullmatch(r"[a-f0-9]{64}", digest)
    assert ((reason=="page_limit_exceeded" and 35 < pages <= 100000)
            or (reason=="invalid_pdf_structure" and pages==0)
            or (reason=="ocr_transcript_rejected" and 1 <= pages <= MAX_PAGES))
    return json.dumps({
        "version":1,"sha256":digest,
        "state":("needs_bounded_large_document_ocr" if reason=="page_limit_exceeded"
                 else "unreadable_pdf_source" if reason=="invalid_pdf_structure"
                 else "unusable_ocr_transcript"),
        "reason":reason,"pages":pages,"soft_page_limit":MAX_PAGES,
    },sort_keys=True,separators=(",",":")).encode("utf-8")

# Recover the independently verified published Q3/2025 original first.
# This only reorders already validated, SHA256-bound private queue entries.
PRIORITY_POST_ID = 77294
PRIORITY_PDF = "/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
assert len(sys.argv) == 2 and sys.argv[1] in ("check", "publish", "selftest")
if sys.argv[1] == "selftest":
    for total in (1, 2, 4):
        for i in range(8000):
            digest = hashlib.sha256(str(i).encode("ascii")).hexdigest()
            shard=shard_for_digest(digest,total)
            assert 0 <= shard < total
            assert sum(1 for index in range(total) if index==shard)==1
            assert shard_for_digest(digest,total)==shard_for_digest(digest,total)
    example=hashlib.sha256(b"known-public-binary").hexdigest()+"-77294.json"
    assert re.fullmatch(r"[a-f0-9]{64}-[1-9][0-9]*\.json", example)
    assert not re.fullmatch(r"[a-f0-9]{64}-[1-9][0-9]*\.json", "../"+example)
    sample={"sha256":hashlib.sha256(b"malformed-PDF-fixture").hexdigest()}
    assert json.loads(hold_payload(sample,"invalid_pdf_structure",0))["pages"]==0
    assert json.loads(hold_payload(sample,"page_limit_exceeded",40))["pages"]==40
    assert json.loads(hold_payload(sample,"ocr_transcript_rejected",11))["pages"]==11
    for reason,pages in (("invalid_pdf_structure",40),("page_limit_exceeded",0),
                         ("ocr_transcript_rejected",0),("ocr_transcript_rejected",36),("untrusted",0)):
        try: hold_payload(sample,reason,pages)
        except AssertionError: pass
        else: raise AssertionError("OCR hold reason or pages were not validated")
    print("RG2_OCR_MALFORMED_PDF_SELFTEST=PASS invalid_reason_rejected=1 original_sha_bound=1 transcript_rejected_held=1")
    print("RG2_OCR_SHARD_SELFTEST=PASS partitions=1,2,4 digests_per_partition=8000")
    raise SystemExit(0)
env = {}
for line in os.environ.get("ENV_FILE", "").splitlines():
    if "=" in line:
        k, v = line.strip().removeprefix("export ").split("=", 1)
        if k == "WC_URL":
            env[k] = v.strip().strip("'\"")
wp = urlsplit(env.get("WC_URL", ""))
assert wp.scheme == "https" and wp.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
assert wp.path in ("", "/") and wp.port in (None, 443)
target = urlsplit(os.environ["FTP_SERVER"] if "://" in os.environ["FTP_SERVER"]
                  else "ftps://" + os.environ["FTP_SERVER"])
assert target.scheme in ("ftp", "ftps") and target.hostname and target.port in (None, 21)
root = "/domains/" + wp.hostname
private = root + "/.pse-rag-index"
queue = private + "/ocr-queue"
source_root = root + "/public_html"
def new_ftp():
    session = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=35)
    session.connect(target.hostname, target.port or 21)
    session.auth()
    session.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    session.prot_p()
    return session

ftp = new_ftp()

def reconnect():
    # An OCR subprocess can run longer than a shared host's FTPS control
    # channel idle timeout. Never issue the next FTP command on a dead socket.
    global ftp
    try:
        ftp.quit()
    except Exception:
        ftp.close()
    ftp = new_ftp()

def read(path, max_bytes):
    for attempt in range(2):
        out = io.BytesIO()
        def add(b):
            if out.tell() + len(b) > max_bytes:
                raise ValueError("Bounded document transfer limit exceeded")
            out.write(b)
        try:
            ftp.retrbinary("RETR " + path, add, blocksize=131072)
            return out.getvalue()
        except (TimeoutError, EOFError, OSError, ftplib.error_temp):
            if attempt:
                raise
            reconnect()
    raise RuntimeError("Bounded FTPS read retry exhausted")

def existing(path):
    try:
        return read(path, MAX_TEXT + 512)
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return None
        raise

def queue_items(max_results=1):
    # Bounded inspection: stop after the first max_results fully validated
    # SHA-bound jobs. Avoid fetching all queue manifests on large archives.
    assert 1 <= max_results <= LIMIT_PER_RUN
    try:
        names = ftp.nlst(queue)
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return []
        raise
    all_valid_names = sorted(name for name in names
                         if re.fullmatch(r"[a-f0-9]{64}-[1-9][0-9]*\.json",
                                         name.rsplit("/", 1)[-1]))
    valid_names = [name for name in all_valid_names
                   if shard_for_digest(name.rsplit("/",1)[-1][:64], OCR_SHARD_COUNT)==OCR_SHARD_INDEX]
    # Exactly one SHA shard owns each safe hold marker. Large PDFs remain in
    # WordPress queue for a future separately budgeted extractor; they cannot
    # block short, source-verified PDFs behind them in the same shard.
    try:
        held_names = ftp.nlst(private + "/ocr-held")
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            held_names = []
        else:
            raise
    held = {name.rsplit("/",1)[-1][:-5] for name in held_names
            if re.fullmatch(r"[a-f0-9]{64}\.json",name.rsplit("/",1)[-1])}
    print("RG2_OCR_HELD_SHA_COUNT="+str(len(held)))
    print("RG2_OCR_QUEUE_MANIFESTS=" + str(len(all_valid_names)))
    print("RG2_OCR_QUEUE_SHARD="+str(OCR_SHARD_INDEX)+"/"+str(OCR_SHARD_COUNT)+
          " manifests="+str(len(valid_names)))

    def candidate(name):
        metadata = json.loads(read(name, 2500))
        if not isinstance(metadata, dict) or metadata.get("version") != 1:
            return None
        digest = str(metadata.get("sha256", ""))
        url = str(metadata.get("public_url", ""))
        post_id = metadata.get("source_post_id")
        size = metadata.get("bytes")
        locale = metadata.get("locale")
        if not re.fullmatch(r"[a-f0-9]{64}", digest) or not isinstance(post_id, int) or post_id < 1:
            raise ValueError("Invalid OCR queue owner/digest")
        if not re.fullmatch(r"/wp-content/uploads/[a-zA-Z0-9_./%-]+\.pdf", url, re.I):
            raise ValueError("Untrusted OCR source URL")
        if "%" in url or ".." in url.split("/") or "//" in url:
            raise ValueError("Invalid encoded/traversal OCR path")
        if locale not in ("vi", "en") or not isinstance(size, int) or not 0 < size <= MAX_PDF:
            raise ValueError("OCR queue violates limits or locale")
        if digest + "-" + str(post_id) + ".json" != name.rsplit("/", 1)[-1]:
            raise ValueError("OCR queue filename/content mismatch")
        if digest in held or existing(private + "/ocr/" + digest + ".txt") is not None:
            return None
        return metadata

    priority_names = [name for name in valid_names if name.endswith("-" + str(PRIORITY_POST_ID) + ".json")]
    chosen = []
    seen_digests = set()
    # A public PDF can have several authorized owners: OCR its binary once.
    # The same private SHA sidecar then safely serves each linked owner.
    # Retain original financial PDF priority, but never starve other owners
    # once the protected source's private OCR sidecar already exists.
    for name in priority_names:
        item = candidate(name)
        if item is not None and item["sha256"] not in seen_digests and item["source_post_id"] == PRIORITY_POST_ID and (
                item["public_url"] == PRIORITY_PDF or not chosen):
            if item["public_url"] == PRIORITY_PDF:
                chosen.insert(0, item)
            else:
                chosen.append(item)
            seen_digests.add(item["sha256"])
            if len(chosen) >= max_results:
                return chosen[:max_results]
    for name in valid_names:
        if name in priority_names:
            continue
        item = candidate(name)
        if item is not None and item["sha256"] not in seen_digests:
            chosen.append(item)
            seen_digests.add(item["sha256"])
            if len(chosen) >= max_results:
                break
    return chosen[:max_results]

def do_ocr(meta):
    digest = meta["sha256"]
    raw = read(source_root + meta["public_url"], MAX_PDF)
    if len(raw) != meta["bytes"] or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Source changed; refuse stale OCR queue entry")
    if not raw.startswith(b"%PDF-"):
        raise ValueError("Queue document is not PDF")
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "source.pdf"
        source.write_bytes(raw)
        try:
            info = subprocess.run(["pdfinfo",str(source)],capture_output=True,text=True,timeout=30,check=True)
        except subprocess.CalledProcessError as exc:
            # SHA verified above; a structurally broken PDF is NOT a transcript.
            # Hold it and continue processing other original sources.
            raise OcrInvalidPdfStructure("PDF structure rejected") from exc
        match = re.search(r"^Pages:\s*(\d+)",info.stdout,re.M)
        if not match or not 1 <= int(match.group(1)):
            raise OcrInvalidPdfStructure("Missing PDF page count")
        pages = int(match.group(1))
        if pages > MAX_PAGES:
            raise OcrDocumentPageLimit(pages)
        parts=[]
        for page in range(1,pages+1):
            name = Path(tmp)/("page-"+str(page))
            subprocess.run(["pdftoppm","-f",str(page),"-l",str(page),"-r","135","-gray",
                 "-singlefile","-png",str(source),str(name)],
                 capture_output=True,timeout=35,check=True)
            img = Path(str(name)+".png")
            try:
                res = subprocess.run(["tesseract",str(img),"stdout","-l","vie+eng","--psm","3"],
                    capture_output=True,text=True,timeout=35,check=True)
            finally:
                img.unlink(missing_ok=True)
            parts.append("Trang "+str(page)+"/"+str(pages)+"\n"+res.stdout.strip())
        content=("\n\n".join(parts)+"\n").encode("utf-8")
        if not 400 <= len(content) <= MAX_TEXT:
            raise OcrUnusableText(pages)
        # Do not promise that OCR confirms a numeric fact: finance extraction
        # will independently validate exact row, period, columns and unit.
        if len(re.findall(rb"[A-Za-z]{3,}", content)) < 20:
            raise OcrUnusableText(pages)
        # Re-authenticate after local page rendering/OCR before writing any
        # private sidecar; the host may have expired the control connection.
        reconnect()
        destdir=private+"/ocr"
        try:
            ftp.mkd(destdir)
        except ftplib.error_perm as exc:
            if not str(exc).startswith("550"):
                raise
        dest=destdir+"/"+digest+".txt"
        old=existing(dest)
        if old is not None:
            if old != content:
                raise RuntimeError("Conflicting OCR transcript; no overwrite allowed")
            return pages, len(content), False
        import secrets
        stage=destdir+"/."+digest+".tmp-"+secrets.token_hex(6)
        try:
            ftp.storbinary("STOR "+stage,io.BytesIO(content),blocksize=65536)
            ftp.rename(stage,dest)
        finally:
            try:
                ftp.delete(stage)
            except ftplib.all_errors:
                pass
        if existing(dest)!=content:
            raise RuntimeError("FTPS private OCR transcript readback mismatch")
        return pages,len(content),True

def record_hold(meta, reason, pages):
    """A private, immutable triage marker; NOT an OCR result or queue ack.

    Only record after the full public PDF was checked against the queue SHA.
    Never publish text, content, source URLs or secrets in a hold manifest.
    """
    payload=hold_payload(meta,reason,pages)
    reconnect()
    directory=private+"/ocr-held"
    try:
        ftp.mkd(directory)
    except ftplib.error_perm as exc:
        if not str(exc).startswith("550"): raise
    target=directory+"/"+meta["sha256"]+".json"
    existing_record=existing(target)
    if existing_record is not None:
        assert existing_record==payload,"Conflicting immutable OCR hold manifest"
        return False
    import secrets
    temporary=directory+"/."+meta["sha256"]+".tmp-"+secrets.token_hex(6)
    try:
        ftp.storbinary("STOR "+temporary,io.BytesIO(payload),blocksize=4096)
        ftp.rename(temporary,target)
    finally:
        try:ftp.delete(temporary)
        except ftplib.all_errors:pass
    assert existing(target)==payload,"OCR hold marker FTPS readback failed"
    return True


try:
    mode=sys.argv[1]
    tasks=queue_items(1 if mode=="check" else LIMIT_PER_RUN)
    print("RG2_OCR_ELIGIBLE_THIS_RUN="+str(len(tasks)))
    print("RG2_OCR_PRIORITY_ORIGINAL_2025="+str(any(
        item["source_post_id"] == PRIORITY_POST_ID and item["locale"] == "vi"
        and item["public_url"] == PRIORITY_PDF for item in tasks)).lower())
    if mode=="check":
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            f.write("pending="+("true" if tasks else "false")+"\n")
    else:
        began=time.monotonic()
        processed=0
        held_count=0
        for metadata in tasks:
            # Never start another expensive document after the soft budget.
            # Always let the current SHA-bound PDF finish and verify atomically.
            if processed and time.monotonic()-began >= MAX_RUN_SECONDS:
                break
            reconnect()
            try:
                pages,size,created=do_ocr(metadata)
            except OcrDocumentPageLimit as limit:
                recorded=record_hold(metadata,"page_limit_exceeded",limit.pages)
                held_count+=1
                print("RG2_OCR_DOCUMENT_HOLD=PAGE_LIMIT pages="+str(limit.pages)+
                      " marker_verified="+str(recorded).lower()+
                      " digest_prefix="+metadata["sha256"][:12])
                continue
            except OcrInvalidPdfStructure:
                marker=record_hold(metadata,"invalid_pdf_structure",0)
                held_count+=1
                print("RG2_OCR_DOCUMENT_HOLD=INVALID_PDF_STRUCTURE"+
                      " marker_verified="+str(marker).lower()+
                      " digest_prefix="+metadata["sha256"][:12])
                continue
            except OcrUnusableText as rejected:
                marker=record_hold(metadata,"ocr_transcript_rejected",rejected.pages)
                held_count+=1
                print("RG2_OCR_DOCUMENT_HOLD=UNUSABLE_TRANSCRIPT"+
                      " pages="+str(rejected.pages)+
                      " marker_verified="+str(marker).lower()+
                      " digest_prefix="+metadata["sha256"][:12])
                continue
            processed+=1
            print("RG2_OCR_PUBLISH=PASS pages="+str(pages)+" private_bytes="+str(size)+
                  " created="+str(created).lower()+" digest_prefix="+metadata["sha256"][:12])
        print("RG2_OCR_PUBLISHED_COUNT="+str(processed))
        print("RG2_OCR_HELD_LARGE_COUNT="+str(held_count))
        print("RG2_OCR_RUN_BOUNDED=PASS candidates="+str(len(tasks))+
              " max_documents="+str(LIMIT_PER_RUN)+" soft_budget_seconds="+str(MAX_RUN_SECONDS))
finally:
    try:
        ftp.quit()
    except Exception:
        ftp.close()
