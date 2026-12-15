#!/usr/bin/env python3
"""RG2-037. Tiny LIVE synthetic PSE status messages with immutable, read-only FTPS oracle.

Only public source IDs are queried. No message/body, credentials, URL paths,
hashes or session IDs are logged. Every synthetic session is deleted even if
the SSE response fails. Never edits WordPress source, index, or documents.
"""
from __future__ import annotations

import ftplib
import hashlib
import io
import json
import os
import re
import ssl
import uuid
from datetime import datetime
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def config():
    values = {}
    for line in os.environ.get("ENV_FILE", "").splitlines():
        s = line.strip().removeprefix("export ").strip()
        if "=" not in s:
            continue
        key, value = s.split("=", 1)
        if key in ("WC_URL", "WOO_KEY", "WOO_SECRET"):
            values[key] = value.strip().strip("\"'")
    address = urlsplit(values.get("WC_URL", ""))
    assert (address.scheme == "https"
            and address.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
            and address.path in ("", "/") and address.port in (None, 443)
            and not any((address.username, address.password, address.query, address.fragment)))
    assert values.get("WOO_KEY") and values.get("WOO_SECRET")
    return values, address


conf, wp = config()
base = wp.geturl().rstrip("/")
ftp_address = os.environ.get("FTP_SERVER", "").strip()
url = urlsplit(ftp_address if "://" in ftp_address else "ftps://" + ftp_address)
assert url.scheme in ("ftp", "ftps") and url.hostname and url.port in (None, 21)
assert url.path in ("", "/") and not any((url.username, url.password, url.query, url.fragment))
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
root = "/domains/" + wp.hostname
rag = root + "/.pse-rag-index"
uploads = root + "/public_html/wp-content/mu-plugins/"

with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=35) as ftp:
    ftp.connect(url.hostname, url.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    ftp.prot_p()

    def read(path: str, cap: int) -> bytes:
        assert path.startswith(root + "/") and ".." not in path
        buf = io.BytesIO()

        def take(part):
            assert buf.tell() + len(part) <= cap, "Unexpected private file size"
            buf.write(part)

        ftp.retrbinary("RETR " + path, take, blocksize=8192)
        return buf.getvalue()

    def git_sha(body: bytes) -> str:
        data = body.replace(b"\r\n", b"\n")
        return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()

    assert git_sha(read(uploads + "pse-agent-rag.php", 350_000)) == (
        "bada0c89ac8e1ad657332741067721e511d768ba"
    ), "Audited RAG source-status route is not yet deployed"
    assert git_sha(read(uploads + "esc-agent/src/Core/Agent.php", 250_000)) == (
        "a479f7afbed0e1c308d14230eb428b28c88788b5"
    ), "Audited PSE source status response type is not yet deployed"
    print("RG2_037_LIVE_PHP_FINGERPRINTS=PASS exact_deployed=2 no_write=1")

    ready = json.loads(read(rag + "/ready.json", 300_000))
    assert ready.get("document_index_version", 0) >= 7
    assert not ready.get("rollback_hold")
    indexed_at = datetime.fromisoformat(str(ready.get("indexed_at", "")))

    def status(owner: int):
        assert owner in (80968, 77294, 82410, 82548, 82777, 82428, 82529, 82560, 82562, 82564)
        obj = json.loads(read(rag + "/source-status/" + str(owner) + ".json", 65_536))
        assert obj.get("post_id") == owner
        return obj

    empty = status(80968)
    assert empty.get("state") == "empty_body"
    assert not empty.get("document_count") and not empty.get("ocr_pending")
    indexed = status(77294)
    known_indexed = (indexed.get("source_complete") is True
                     and not indexed.get("ocr_pending")
                     and datetime.fromisoformat(str(indexed.get("checked_at", ""))) <= indexed_at)
    pending_owner = None
    for id in (82410, 82548, 82777, 82428, 82529, 82560, 82562, 82564):
        candidate = status(id)
        if int(candidate.get("ocr_pending", 0)) > 0:
            pending_owner = id
            break
    print("RG2_037_PRIVATE_STATUS_ORACLE=PASS published_empty=1 "
          + "known_indexed=" + str(known_indexed).lower()
          + " pending_ocr=" + str(pending_owner is not None).lower())


headers = {
    "Authorization": "Bearer " + conf["WOO_SECRET"],
    "X-ESC-Woo-Key": conf["WOO_KEY"],
    "Accept": "text/event-stream",
    "Content-Type": "application/json",
    "User-Agent": "PSE-RAG-Source-Status-Synthetic-QA/1.0",
}


def live_status(label: str, article_id: int, expected: str):
    session = str(uuid.uuid4())
    answer = None
    done = False
    cleared = False
    try:
        req = Request(
            base + "/wp-json/esc-agent/v1/chat-stream",
            method="POST",
            data=json.dumps({
                "message": "Kiểm tra trạng thái RAG bài " + str(article_id),
                "sessionId": session,
            }, ensure_ascii=False).encode("utf-8"),
            headers=headers,
        )
        with urlopen(req, timeout=105) as response:
            assert response.status == 200
            assert "text/event-stream" in response.headers.get("Content-Type", "")
            event, data, read_bytes = "", "", 0
            for _ in range(500):
                packet = response.readline(24_000)
                if not packet:
                    break
                read_bytes += len(packet)
                assert read_bytes <= 350_000, "SSE response exceeds size budget"
                line = packet.decode("utf-8", "replace").rstrip("\r\n")
                if line.startswith("event:"):
                    event = line[6:].strip()
                elif line.startswith("data:"):
                    data = line[5:].strip()
                elif line == "":
                    if event == "error":
                        raise AssertionError("SSE returned error instead of source status")
                    if event == "done":
                        answer = json.loads(data).get("reply")
                        done = True
                        break
                    event, data = "", ""
        assert done and isinstance(answer, str)
        assert re.search(r"\b" + re.escape(expected) + r"\b", answer), (
            "Live status code does not match authenticated private oracle")
        assert not re.search(r"\.pse-rag-index|/domains/|/home/|SECRET|TOKEN", answer, re.I), (
            "Private source or credential hint leaked in public response")
        print("RG2_037_LIVE_" + label + "=PASS done=1 exact_code=1 sanitized=1")
    finally:
        clear = Request(
            base + "/wp-json/esc/v1/clear-chat-history?session_id=" + session,
            method="POST",
            data=b"{}",
            headers={**headers, "Accept": "application/json"},
        )
        try:
            with urlopen(clear, timeout=30) as res:
                cleared = res.status == 200
        except HTTPError:
            cleared = False
        print("RG2_037_LIVE_" + label + "_HISTORY_CLEARED=" + str(cleared).lower())
        if not cleared:
            raise AssertionError("Synthetic status chat was not cleaned up")


live_status("NONPUBLIC", 999999, "PUBLIC_SOURCE_ABSENT")
live_status("EMPTY", 80968, "PUBLIC_CONTENT_ABSENT")
if known_indexed:
    live_status("INDEXED", 77294, "INDEXED")
if pending_owner is not None:
    live_status("OCR_PENDING", pending_owner, "EXTRACT_FAILED")
print("RG2_037_STATUS_LIVE_QA=PASS no_source_write=1 no_index_write=1 no_astrobuilt=1")
