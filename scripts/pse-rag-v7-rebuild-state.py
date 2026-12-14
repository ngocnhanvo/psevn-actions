#!/usr/bin/env python3
"""Read-only PSE production RAG reindex preflight / post-request check.

Only the native WordPress admin form performs the index schedule write.
Never writes FTP or CMS content. Prints no private paths or source bodies.
"""
import ftplib
import gzip
import io
import json
import os
import re
import ssl
import sys
from pathlib import Path
from urllib.parse import urlsplit

assert sys.argv[1:] in (["preflight"], ["readback"], ["verify-current"])
mode = sys.argv[1]
env = {}
for line in os.environ.get("ENV_FILE", "").splitlines():
    line = line.strip().removeprefix("export ")
    if line.startswith("WC_URL="):
        env["WC_URL"] = line.split("=", 1)[1].strip().strip("'\"")
wp = urlsplit(env.get("WC_URL", ""))
assert wp.scheme == "https" and wp.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
assert wp.path in ("", "/") and not wp.username and not wp.password
ftp_url = os.environ["FTP_SERVER"].strip()
ftp = urlsplit(ftp_url if "://" in ftp_url else "ftps://" + ftp_url)
assert ftp.scheme in ("ftp", "ftps") and ftp.hostname and ftp.port in (None, 21)
root = "/domains/" + wp.hostname + "/.pse-rag-index"

with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=25) as session:
    session.connect(ftp.hostname, ftp.port or 21)
    session.auth()
    session.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    session.prot_p()

    def read(name, limit=500000):
        out = io.BytesIO()

        def receive(data):
            if out.tell() + len(data) > limit:
                raise ValueError("Bounded FTPS read exceeded approved size")
            out.write(data)

        try:
            session.retrbinary("RETR " + root + "/" + name, receive, blocksize=65536)
        except ftplib.error_perm as error:
            if str(error).startswith("550"):
                return None
            raise
        return out.getvalue()

    ready_bytes = read("ready.json", 250000)
    assert ready_bytes, "Current production index pointer missing"
    ready = json.loads(ready_bytes)
    gen = ready.get("generation")
    assert int(ready.get("document_index_version", 0)) == 7
    assert isinstance(gen, str) and re.fullmatch(r"[0-9]{14}-[a-f0-9]{12}", gen)
    assert not ready.get("rollback_hold"), "Production rollback hold is active"
    build_bytes = read("build.json", 100000)

    if mode == "verify-current":
        assert build_bytes is None, "Rebuild still has a durable build cursor"
        generation = read("generations/" + gen + "/search-vi.json.gz", 25000000)
        assert generation, "Active VI generation binary not readable"
        index = json.loads(gzip.decompress(generation))
        assert index.get("locale") == "vi" and isinstance(index.get("chunks"), dict)
        chunks = index["chunks"]
        assert len(chunks) >= 500, "New v7 generation lost prior corpus coverage"
        parents = {(str(row.get("type")), str(row.get("id", "")).split(":", 1)[0])
                   for row in chunks.values() if isinstance(row, dict)
                   and row.get("type") in ("post", "page", "product")
                   and str(row.get("id", "")).split(":", 1)[0].isdecimal()}
        # Incremental OCR republish can omit snapshot-only ready counters,
        # so prove actual parent-source coverage from the immutable BM25
        # generation instead of trusting a possibly absent scalar.
        assert len(parents) >= 750, "Active VI generation lacks the migrated published source parents"
        original = "/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
        num = sum(1 for row in chunks.values() if
                  isinstance(row, dict) and row.get("type") == "document"
                  and str(row.get("url", "")).split("?")[0] == original
                  and str(row.get("text", "")).strip())
        assert num >= 1, "Original 2025 financial PDF lost in rebuilt generation"
        print("PSE_RAG_REBUILD_NEW_GENERATION=PASS eligible=" +
              str(len(parents)) +
              " indexed_chunks=" + str(len(chunks)) +
              " original_pdf_chunks=" + str(num) +
              " cursor_absent=1 rollback_hold=0 FTPS_WRITES=0")
    elif mode == "preflight":
        assert build_bytes is None, "A rebuild is already running: do not duplicate"
        published = read("generations/" + gen + "/search-vi.json.gz", 15000000)
        assert published, "Active Vietnamese index is missing"
        index = json.loads(gzip.decompress(published))
        assert index.get("locale") == "vi" and isinstance(index.get("chunks"), dict)
        chunks = index["chunks"]
        assert len(chunks) >= 500, "Existing v7 search snapshot failed retention gate"
        pdf = "/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
        pdf_hits = sum(1 for x in chunks.values() if
                       isinstance(x, dict) and pdf in str(x.get("url", "")))
        assert pdf_hits >= 1, "Protected original 2025 Q3 PDF missing from prior index"
        # A root stats field can be absent after incremental republish:
        # source parent identities in immutable chunks are the authority.
        parent_ids = {(str(row.get("type")), str(row.get("id", "")).split(":", 1)[0])
                      for row in chunks.values() if isinstance(row, dict)
                      and row.get("type") in ("post", "page", "product")
                      and str(row.get("id", "")).split(":", 1)[0].isdecimal()}
        assert len(parent_ids) < 750, (
            "Current active generation already contains migrated source parents; refusing duplicate rebuild"
        )
        preflight = {"index_version": 7, "generation": gen,
                     "build_absent": True, "rollback_hold": False}
        p = Path("pse-rag-v7-rebuild-preflight.json")
        fd = os.open(p, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as file:
            json.dump(preflight, file)
        print(f"PSE_RAG_REBUILD_FTPS_PREFLIGHT=PASS v7=1 chunks={len(chunks)} "
              f"protected_pdf_chunks={pdf_hits} cursor_absent=1")
        print("PSE_RAG_REBUILD_PROTECTION=PASS immutable_active_generation=1 "
              "rollback_hold=0 ftps_writes=0")
    else:
        previous = json.loads(Path("pse-rag-v7-rebuild-preflight.json").read_text())
        if build_bytes:
            build = json.loads(build_bytes)
            offset = int(build.get("offset", -1))
            assert 0 <= offset <= 877, "Rebuild cursor offset invalid"
            assert int(build.get("indexed", 0)) >= 0 and int(build.get("skipped", 0)) >= 0
            assert ready["generation"] == previous["generation"], (
                "Existing index changed during enqueue unexpectedly"
            )
            print(f"PSE_RAG_REBUILD_DURABLE_READBACK=PASS "
                  f"build_present=1 offset={offset} indexed={int(build.get('indexed', 0))} "
                  f"skipped={int(build.get('skipped', 0))} "
                  "active_old_generation_preserved=1 ftps_writes=0")
        else:
            assert ready["generation"] != previous["generation"], "Rebuild was not promoted"
            published = read("generations/" + gen + "/search-vi.json.gz", 25000000)
            assert published, "Completed generation binary not readable"
            published_index = json.loads(gzip.decompress(published))
            parents = {(str(row.get("type")), str(row.get("id", "")).split(":", 1)[0])
                       for row in published_index.get("chunks", {}).values()
                       if isinstance(row, dict)
                       and row.get("type") in ("post", "page", "product")
                       and str(row.get("id", "")).split(":", 1)[0].isdecimal()}
            assert len(parents) >= 750, "New verified generation source coverage incomplete"
            print("PSE_RAG_REBUILD_DURABLE_READBACK=PASS "
                  "completed_before_probe=1 new_generation=1 ftps_writes=0")
