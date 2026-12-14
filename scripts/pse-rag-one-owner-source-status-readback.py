#!/usr/bin/env python3
"""Bounded authenticated FTPS readback for exactly one nonce-guarded PSE owner recheck.

After the admin confirms an actual Cron event, this probe proves whether that
owner completed a *new* source-status attempt. It never reads PDF bytes, writes
WordPress/FTPS data or infers index coverage from an empty Cron queue.
"""
import ftplib
import io
import json
import os
import re
import ssl
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

SCOPES = {
    "one_legacy_large_pdf_owner": (49319689491, {82428, 82529, 82560, 82562, 82564}),
    "one_public_proxy_pdf_owner": (49320499791, {82410, 82548, 82777}),
    "one_original_sha_ocr_ready_owner": (49344119152, {77825, 82508}),
}
request = json.loads(Path(".pse-rag-one-owner-rescan-request").read_text(encoding="utf-8"))
assert set(request) == {
    "project", "scope", "source_post_id", "verified_inventory_run", "no_full_rebuild"
}
assert request["project"] == "pse.vn"
assert request["scope"] in SCOPES
expected_inventory, allowed = SCOPES[request["scope"]]
assert request["verified_inventory_run"] == expected_inventory
assert request["no_full_rebuild"] is True
owner = request["source_post_id"]
assert type(owner) is int and owner in allowed
proof = json.loads(Path("pse-rag-rescan-one-owner-proof.json").read_text(encoding="utf-8"))
assert set(proof) == {"owner", "requested_at"} and proof["owner"] == owner
requested = datetime.fromisoformat(proof["requested_at"].replace("Z", "+00:00"))
assert requested.tzinfo is not None
requested = requested.astimezone(timezone.utc)

env = {}
for line in os.environ.get("ENV_FILE", "").splitlines():
    match = re.fullmatch(r"\s*(?:export\s+)?(WC_URL)\s*=(.*)\s*", line)
    if match:
        env[match[1]] = match[2].strip().strip("'\"")
wp = urlsplit(env.get("WC_URL", ""))
assert (wp.scheme == "https" and wp.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
        and wp.path in ("", "/") and wp.port in (None, 443)
        and not wp.username and not wp.password and not wp.query and not wp.fragment)
raw_ftp = os.environ.get("FTP_SERVER", "")
host = urlsplit(raw_ftp if "://" in raw_ftp else "ftps://" + raw_ftp)
assert (host.scheme in ("ftp", "ftps") and host.hostname and host.port in (None, 21)
        and not host.username and not host.password and host.path in ("", "/")
        and not host.query and not host.fragment)
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
source_file = "/domains/" + wp.hostname + "/.pse-rag-index/source-status/" + str(owner) + ".json"


def read_status():
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=35) as ftp:
        ftp.connect(host.hostname, host.port or 21)
        ftp.auth()
        ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
        ftp.prot_p()
        result = io.BytesIO()

        def receive(chunk):
            if result.tell() + len(chunk) > 45000:
                raise ValueError("Private source status exceeded bounded size")
            result.write(chunk)

        ftp.retrbinary("RETR " + source_file, receive, blocksize=8192)
    status = json.loads(result.getvalue())
    assert type(status.get("post_id")) is int and status["post_id"] == owner
    checked = datetime.fromisoformat(str(status.get("checked_at", "")).replace("Z", "+00:00"))
    assert checked.tzinfo is not None
    return checked.astimezone(timezone.utc), status


for attempt in range(7):
    try:
        checked, status = read_status()
    except ftplib.error_perm as error:
        # A missing status file is observable failure, not successful indexing.
        if not str(error).startswith("550"):
            raise
        checked, status = None, {}
    if checked is not None and checked > requested:
        state = str(status.get("state", "unknown"))
        assert re.fullmatch(r"[a-z_]{1,50}", state)
        if request["scope"] == "one_public_proxy_pdf_owner":
            assert int(status.get("document_count", 0)) >= 1 or int(status.get("ocr_pending", 0)) >= 1, (
                "Public /api/files PDF was not recognized by the deployed importer")
            print("RG2_001_PROXY_PDF_SOURCE_RECOGNIZED=PASS owner=" + str(owner)
                  + " document_or_ocr=1 no_index_pass_claim=1")
        print("RG2_001_ONE_OWNER_SOURCE_EXECUTED=PASS"
              + " owner=" + str(owner)
              + " state=" + state
              + " documents=" + str(int(status.get("document_count", 0)))
              + " ocr_pending=" + str(int(status.get("ocr_pending", 0)))
              + " failures=" + str(int(status.get("failed_document_count", 0)))
              + " FTPS_READ_ONLY=1 no_index_pass_claim=1")
        break
    if attempt < 6:
        time.sleep(20)
else:
    print("RG2_001_ONE_OWNER_SOURCE_EXECUTED=NOT_OBSERVED"
          + " owner=" + str(owner) + " attempts=7"
          + " existing_or_empty_source_status=1"
          + " FTPS_READ_ONLY=1")
    raise SystemExit(1)
