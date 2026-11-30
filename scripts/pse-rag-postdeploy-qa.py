#!/usr/bin/env python3
"""Read-only PSE local RAG index verification after approved PHP release.

Triggers only official WP-Cron to let the already-installed RAG plugin build its
own index. Never modifies WordPress records, Git, FTP files, or production Astro.
"""
from __future__ import annotations

import ftplib
import gzip
import io
import json
import os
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
assert wp.scheme == "https" and wp.hostname == "admin-pse.webnvn.com"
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
                else:
                    payload = get_file(ftp, "search-vi.json.gz")
                    if not payload:
                        last_state = "vi-index-absent"
                    else:
                        index = json.loads(gzip.decompress(payload))
                        assert index.get("locale") == "vi"
                        chunks = index.get("chunks", {})
                        assert isinstance(chunks, dict) and chunks
                        assert len(chunks) == int(stats["locales"]["vi"])
                        assert all(isinstance(row, dict) and row.get("lang") == "vi"
                                   and str(row.get("url", "")).startswith("/")
                                   and not str(row.get("url", "")).startswith("//")
                                   for row in chunks.values())
                        print("PSE_RAG_INDEX_READY=PASS documents=" + str(stats["documents"]) +
                              " vi_chunks=" + str(len(chunks)) +
                              " locales=" + ",".join(sorted(stats["locales"])))
                        exit(0)
            else:
                state = get_file(ftp, "build.json")
                if state:
                    obj = json.loads(state)
                    last_state = "building:offset=" + str(obj.get("offset", 0))
                else:
                    last_state = "not-started"
    except (OSError, ftplib.all_errors) as exc:
        last_state = "connect-or-read-failure:" + type(exc).__name__
    print("PSE_RAG_INDEX_PROGRESS " + last_state)
    time.sleep(5)
raise SystemExit("PSE_RAG_INDEX_VERIFY=FAIL last_state=" + last_state)
