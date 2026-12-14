#!/usr/bin/env python3
"""Read-only PSE local RAG index verification after approved PHP release.

Triggers only official WP-Cron to let the already-installed RAG plugin build its
own index. Never modifies WordPress records, Git, FTP files, or production Astro.
"""
from __future__ import annotations

import ftplib
import gzip
import hashlib
import io
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

def env_value(key: str) -> str:
    entries = []
    for line in os.environ.get("ENV_FILE", "").splitlines():
        if line.lstrip().startswith("export "):
            line = line.replace("export ", "", 1)
        if line.strip().startswith(key + "="):
            entries.append(line.split("=", 1)[1].strip().strip("'\""))
    if len(entries) != 1:
        raise RuntimeError("Expected a single " + key + " in private environment")
    return entries[0]

wp = urlsplit(env_value("WC_URL"))
assert wp.scheme == "https" and wp.hostname in ("admin-pse.webnvn.com", "admin.pse.vn")
assert wp.path in ("", "/") and not wp.query and not wp.fragment
origin = "https://" + wp.hostname
raw_server = os.environ.get("FTP_SERVER", "").strip()
if "://" not in raw_server:
    raw_server = "ftp://" + raw_server
ftp_url = urlsplit(raw_server)
assert ftp_url.scheme in ("ftp", "ftps") and ftp_url.hostname and ftp_url.port in (None, 21)
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
base = "/domains/" + wp.hostname + "/.pse-rag-index"

def get_file(ftp: ftplib.FTP_TLS, filename: str) -> bytes | None:
    out = io.BytesIO()
    try:
        ftp.retrbinary("RETR " + filename, out.write)
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return None
        raise
    return out.getvalue()

def pulse() -> None:
    for suffix in ("/wp-json/wp/v2/", "/wp-cron.php?doing_wp_cron"):
        try:
            with urllib.request.urlopen(urllib.request.Request(
                origin + suffix, headers={"User-Agent": "PSE-RAG-Readiness/1.0"}
            ), timeout=15) as response:
                response.read(128)
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError):
            pass

end = time.monotonic() + 560
last_state = "not-ready"
while time.monotonic() < end:
    pulse()
    try:
        with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=25) as ftp:
            ftp.connect(ftp_url.hostname, ftp_url.port or 21)
            ftp.auth()
            ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
            ftp.prot_p()
            try:
                ftp.cwd(base)
            except ftplib.error_perm:
                last_state = "private-index-dir-not-created"
                time.sleep(5)
                continue
            ready = get_file(ftp, "ready.json")
            if ready:
                stats = json.loads(ready.decode("utf-8"))
                if not isinstance(stats, dict) or not stats.get("documents"):
                    last_state = "index-has-no-documents"
                elif not stats.get("locales", {}).get("vi"):
                    last_state = "index-missing-vi"
                elif int(stats.get("document_index_version") or 0) < 7:
                    last_state = "historical-document-backfill-pending"
                else:
                    # ready.json is the atomic pointer. Root-level shadows are
                    # intentionally NOT updated by two-phase full-build promotion.
                    # Always read the immutable active generation, never a stale
                    # compatibility shadow, and bind it to its manifest SHA.
                    gen = stats.get("generation", "")
                    if not isinstance(gen, str) or not re.fullmatch(r"\\d{14}-[a-f0-9]{12}", gen):
                        last_state = "active-generation-invalid"
                        time.sleep(5)
                        continue
                    manifest_bytes = get_file(ftp, "generations/" + gen + "/manifest.json")
                    if not manifest_bytes:
                        last_state = "active-generation-manifest-missing"
                        time.sleep(5)
                        continue
                    manifest = json.loads(manifest_bytes)
                    assert manifest.get("generation") == gen
                    assert manifest.get("stats") == stats, "Ready/manifest generation stats mismatch"
                    expected_sha = manifest.get("files", {}).get("search-vi.json.gz")
                    assert isinstance(expected_sha, str) and re.fullmatch(r"[0-9a-f]{64}", expected_sha)
                    payload = get_file(ftp, "generations/" + gen + "/search-vi.json.gz")
                    if not payload:
                        last_state = "vi-index-absent-in-active-generation"
                    else:
                        assert hashlib.sha256(payload).hexdigest() == expected_sha, "Index generation SHA mismatch"
                        index = json.loads(gzip.decompress(payload))
                        assert index.get("locale") == "vi"
                        chunks = index.get("chunks", {})
                        assert isinstance(chunks, dict) and chunks
                        assert len(chunks) == int(stats["locales"]["vi"])
                        assert all(isinstance(row, dict) and row.get("lang") == "vi"
                                   and str(row.get("url", "")).startswith("/")
                                   and not str(row.get("url", "")).startswith("//")
                                   for row in chunks.values())
                        # A v7 build cannot be accepted as complete unless the
                        # published WordPress post 77294's original Q3/2025 PDF
                        # has a nonempty indexed document record.
                        target_pdf = "/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
                        target_chunks = [
                            row for row in chunks.values()
                            if str(row.get("url", "")).split("?")[0] == target_pdf
                            and row.get("type") == "document"
                            and str(row.get("text", "")).strip()
                        ]
                        if not target_chunks:
                            last_state = "q3-2025-original-pdf-not-indexed"
                            print("PSE_RAG_2025_TARGET_PROOF=WAIT indexed_chunks=0")
                            time.sleep(5)
                            continue
                        print("PSE_RAG_2025_TARGET_PROOF=PASS indexed_chunks="
                              + str(len(target_chunks)))
                        document_chunks = [row for row in chunks.values()
                                           if row.get("type") == "document"]
                        pdf_chunks = [row for row in document_chunks
                                      if str(row.get("url", "")).lower().split("?")[0].endswith(".pdf")]
                        if not pdf_chunks:
                            last_state = "no-pdf-text-evidence-in-current-index"
                            print("PSE_RAG_DOCUMENT_PROGRESS " + last_state +
                                  " all_documents=" + str(stats["documents"]) +
                                  " document_chunks=" + str(len(document_chunks)))
                        else:
                            assert all(str(row.get("text", "")).strip()
                                       and str(row.get("url", "")).startswith("/wp-content/uploads/")
                                       for row in pdf_chunks), "Unsafe or empty PDF evidence"
                            q3_2026 = [row for row in pdf_chunks
                                       if "2026" in str(row.get("title", ""))
                                       and any(q in str(row.get("title", "")).lower()
                                               for q in ("q3", "quý 3", "quy 3", "9 tháng"))]
                            print("PSE_RAG_FINANCE_PROOF q3_2026_pdf_chunks=" + str(len(q3_2026))
                                  + " total_pdf_chunks=" + str(len(pdf_chunks)))
                            if not q3_2026:
                                last_state = "q3-2026-pdf-evidence-missing"
                                time.sleep(5)
                                continue
                            correction = [
                                row for row in q3_2026
                                if "/2026/11/20261104-" in str(row.get("url", ""))
                            ]
                            correction_text = " ".join(str(row.get("text", "")) for row in correction)
                            if not all(num in correction_text for num in (
                                "21.439.803.865", "7.557.996.989"
                            )):
                                last_state = "q3-corrected-financial-ocr-figures-not-indexed"
                                time.sleep(5)
                                continue
                            print("PSE_RAG_VERIFIED_FINANCIAL=PASS "
                                  "corrected_pdf_chunks=" + str(len(correction)) +
                                  " before_tax_9m=21439803865 before_tax_q3=7557996989")
                            print("PSE_RAG_INDEX_READY=PASS documents=" + str(stats["documents"]) +
                                  " vi_chunks=" + str(len(chunks)) +
                                  " locales=" + ",".join(sorted(stats["locales"])) +
                                  " document_chunks=" + str(len(document_chunks)) +
                                  " pdf_chunks=" + str(len(pdf_chunks)) +
                                  " pdf_sample_url=" + str(pdf_chunks[0]["url"]))
                            exit(0)
            else:
                state = get_file(ftp, "build.json")
                if state:
                    obj = json.loads(state)
                    last_state = "building:offset=" + str(obj.get("offset", 0))
                else:
                    last_state = "not-started"
    except ftplib.all_errors as exc:
        last_state = "connect-or-read-failure:" + type(exc).__name__
    print("PSE_RAG_INDEX_PROGRESS " + last_state)
    time.sleep(5)
raise SystemExit("PSE_RAG_INDEX_VERIFY=FAIL last_state=" + last_state)
