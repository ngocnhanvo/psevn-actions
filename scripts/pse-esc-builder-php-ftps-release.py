#!/usr/bin/env python3
"""PSE Visual Builder-only FTPS release: exact PHP source, verified rollback.

Does not touch the Astro frontend, other WordPress plugins, CMS content or DB.
"""
from __future__ import annotations

import ftplib
import hashlib
import io
import os
from pathlib import Path
import re
import secrets
import ssl
import subprocess
from urllib.parse import urlsplit

PLUGIN = "wp-content/plugins/esc-visual-builder"
SOURCE = Path("source-php") / PLUGIN
FILES = (
    "includes/change-index.php",
    "includes/image-editor-ui.php",
    "includes/image-editor.php",
    "includes/item-manager.php",
    "includes/item-section-ui.php",
    "includes/page-image.php",
    "includes/page-text.php",
    "includes/rich-editor.php",
    "includes/section-independent.php",
    "includes/section-order.php",
    "includes/shared-footer-assets-ui.php",
    "includes/shared-footer-assets.php",
    "includes/shared-footer-media-ui.php",
    "includes/shared-footer-media.php",
    "includes/shared-footer-ui.php",
    "includes/shared-footer.php",
    "includes/shared-menu-ui.php",
    "includes/shared-menu.php",
    "includes/site-config.php",
    "includes/text-editor-ui.php",
    "includes/text-editor.php",
    # Main entrypoint activates the new include graph ONLY after files exist.
    "esc-visual-builder.php",
)

# Exact one-file PSE row-2 item label release. Existing full Builder mode is unchanged.
LABEL_ONLY = os.environ.get("PSE_BUILDER_ITEM_LABELS_ONLY") == "1"
LABEL_PATH = "includes/item-manager.php"
LABEL_OLD = "1a29d7ae30c253f79dc222d602b5e96432e33130"
LABEL_NEW = "51602733e97fbba126d0f135612d1383beeb2dee"
if LABEL_ONLY:
    FILES = (LABEL_PATH,)

# Exact two-file Visual Builder inspector layout scope.
RIGHT_PANEL_ONLY = os.environ.get("PSE_BUILDER_RIGHT_PANEL_ONLY") == "1"
RIGHT_PANEL_BLOBS = {
    "includes/item-section-ui.php": (
        "3c693aaec1d75ebec8411c1ae22b1868eee21707",
        "be42c386a7b3f2c3fbff8718f0e7586521784b0b"
    ),
    "esc-visual-builder.php": (
        "c41c44a065c2de83410537945941b3214b8e3950",
        "b251a32e68301c40b1f7c9a97d2cedf9960706c8"
    )
}
if RIGHT_PANEL_ONLY:
    if LABEL_ONLY:
        raise RuntimeError("Conflicting scoped release modes")
    FILES = tuple(RIGHT_PANEL_BLOBS)


# Narrow Advanced Editor release; never publish unrelated Builder code.
RICH_STYLE_ONLY = os.environ.get("PSE_BUILDER_RICH_STYLE_ONLY") == "1"
RICH_VISUAL_ONLY = os.environ.get("PSE_BUILDER_RICH_VISUAL_ONLY") == "1"
RICH_LABELS_ONLY = os.environ.get("PSE_BUILDER_RICH_LABELS_ONLY") == "1"
ITEM_DELETE_ONLY = os.environ.get("PSE_BUILDER_ITEM_DELETE_ONLY") == "1"
RICH_EDITOR_ONLY = os.environ.get("PSE_BUILDER_RICH_EDITOR_ONLY") == "1" or RICH_STYLE_ONLY or RICH_VISUAL_ONLY or RICH_LABELS_ONLY or ITEM_DELETE_ONLY
if RICH_EDITOR_ONLY:
    if LABEL_ONLY or RIGHT_PANEL_ONLY:
        raise RuntimeError("Conflicting scoped release modes")
    FILES = (
        "includes/rich-editor.php",
        "includes/item-manager.php",
        "includes/text-editor.php",
        "includes/item-section-ui.php",
        "includes/text-editor-ui.php",
        "esc-visual-builder.php",
    )
    if RICH_STYLE_ONLY:
        FILES = ("includes/rich-editor.php", "includes/item-manager.php", "includes/text-editor.php")
    if RICH_VISUAL_ONLY:
        FILES = ("includes/rich-editor.php", "includes/item-manager.php", "includes/text-editor.php", "includes/item-section-ui.php", "includes/text-editor-ui.php")
    if RICH_LABELS_ONLY or ITEM_DELETE_ONLY:
        FILES = ("includes/item-section-ui.php",)


def git_blob(data: bytes) -> str:
    raw = data.replace(b"\r\n", b"\n")
    return hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()

def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def parse_origin() -> str:
    values = []
    for line in os.environ.get("ENV_FILE", "").splitlines():
        match = re.fullmatch(r"\s*(?:export\s+)?WC_URL\s*=\s*(.*?)\s*", line)
        if match:
            values.append(match.group(1).strip().strip("'\""))
    if len(values) != 1:
        raise RuntimeError("Missing or ambiguous WordPress origin")
    u = urlsplit(values[0])
    if not (u.scheme == "https" and u.hostname and u.port in (None, 443)
            and u.path in ("", "/") and not u.username and not u.password
            and not u.query and not u.fragment):
        raise RuntimeError("Invalid WordPress origin")
    return "/domains/" + u.hostname + "/public_html"

def main() -> None:
    expected_sha = os.environ.get("PSE_PHP_SOURCE_SHA", "")
    if not re.fullmatch(r"[0-9a-f]{40}", expected_sha):
        raise RuntimeError("Invalid pinned PHP commit")
    # The tests/ directory is intentionally NOT deployed. Audit only the
    # plugin entrypoint and executable include graph.
    files_on_disk = {"esc-visual-builder.php"} | {
        "includes/" + p.name for p in (SOURCE / "includes").glob("*.php")
    }
    if not (LABEL_ONLY or RIGHT_PANEL_ONLY or RICH_EDITOR_ONLY) and files_on_disk != set(FILES):
        raise RuntimeError("Visual Builder manifest does not match source tree")
    for name in FILES:
        if not (SOURCE / name).is_file() or (SOURCE / name).stat().st_size == 0:
            raise RuntimeError("Missing Visual Builder code file: " + name)
    entry = (SOURCE / "esc-visual-builder.php").read_text(encoding="utf-8")
    for include in FILES[:-1]:
        if ("'/"+include+"'") in entry:
            # A legacy literal include format is permitted.
            continue
        if ("'/"+include.replace("includes/", "includes/")+"'") not in entry and (
            "'" + "/" + include + "'" not in entry
        ):
            # The entrypoint uses '/includes/<file>' in require_once lines.
            raise RuntimeError("Builder entrypoint omits dependency: " + include)
    if LABEL_ONLY and ("'/" + LABEL_PATH + "'") not in entry:
        raise RuntimeError("Item manager is not included by Builder")
    if "esc-builder/v1" not in entry:
        raise RuntimeError("Unexpected Visual Builder entrypoint")

    raw = os.environ.get("FTP_SERVER", "").strip()
    if "://" not in raw:
        raw = "ftp://" + raw
    u = urlsplit(raw)
    if not (u.scheme in ("ftp", "ftps") and u.hostname and u.port in (None, 21)
            and not u.username and not u.password and not u.path.strip("/")
            and not u.query and not u.fragment):
        raise RuntimeError("Invalid FTPS server")
    if not os.environ.get("FTP_USERNAME") or not os.environ.get("FTP_PASSWORD"):
        raise RuntimeError("Missing FTPS credentials")

    docroot = parse_origin()
    if (LABEL_ONLY or RIGHT_PANEL_ONLY or RICH_EDITOR_ONLY) and docroot != "/domains/admin.pse.vn/public_html":
        raise RuntimeError("Wrong project origin for scoped Builder release")
    root = docroot + "/" + PLUGIN
    client = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=35)
    token = secrets.token_hex(8)
    items = []
    changed = []
    try:
        client.connect(u.hostname, u.port or 21)
        client.auth()
        client.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
        client.prot_p()

        def cwd(folder: str) -> None:
            client.cwd(folder)
            if client.pwd().rstrip("/") != folder.rstrip("/"):
                raise RuntimeError("FTPS path identity mismatch")

        def exists(name: str) -> bool:
            client.voidcmd("TYPE I")
            try:
                client.size(name)
                return True
            except ftplib.error_perm as error:
                if str(error).startswith("550"):
                    return False
                raise

        def read(name: str) -> bytes:
            out = io.BytesIO()
            client.retrbinary("RETR " + name, out.write)
            return out.getvalue()

        def remove(name: str) -> None:
            if exists(name):
                client.delete(name)

        cwd(docroot)
        if not exists("wp-load.php"):
            raise RuntimeError("Wrong WordPress document root")
        cwd(root)
        if not exists("esc-visual-builder.php"):
            raise RuntimeError("Builder plugin does not exist on target")
        existing = read("esc-visual-builder.php")
        if b"Plugin Name:" not in existing or b"Visual Builder" not in existing:
            raise RuntimeError("Remote plugin identity mismatch")
        print("PSE_BUILDER_FTPS identity=PASS tls=PASS plugin=PASS")

        # Stage *every* changed file before activating anything. The current
        # entrypoint remains live until all dependencies have been activated.
        for rel in FILES:
            folder = root + "/" + str(Path(rel).parent).replace("\\", "/")
            if folder.endswith("/."):
                folder = root
            cwd(folder)
            name = Path(rel).name
            data = (SOURCE / rel).read_bytes()
            digest = sha(data)
            if LABEL_ONLY:
                if rel != LABEL_PATH or git_blob(data) != LABEL_NEW or not exists(name):
                    raise RuntimeError("Unexpected item label candidate")
                live = git_blob(read(name))
                if live not in (LABEL_OLD, LABEL_NEW):
                    raise RuntimeError("Unapproved item manager production drift: " + live)
                print("PSE_ITEM_LABEL_PREDECESSOR=PASS blob=" + live)
            if RIGHT_PANEL_ONLY:
                previous, expected = RIGHT_PANEL_BLOBS[rel]
                if git_blob(data) != expected or not exists(name):
                    raise RuntimeError("Unexpected right panel candidate")
                live = git_blob(read(name))
                if live not in (previous, expected):
                    raise RuntimeError("Unapproved right panel production drift: " + rel)
                print("PSE_RIGHT_PANEL_PREDECESSOR=PASS " + rel)
            if RICH_EDITOR_ONLY:
                baseline = os.environ.get("PSE_BUILDER_BASE_SHA", "")
                if not re.fullmatch(r"[0-9a-f]{40}", baseline):
                    raise RuntimeError("Missing rich editor baseline")
                previous = subprocess.run(["git", "-C", "source-php", "show", baseline + ":" + PLUGIN + "/" + rel],
                                          capture_output=True, check=False)
                live = sha(read(name)) if exists(name) else None
                baseline_digest = sha(previous.stdout) if previous.returncode == 0 else None
                if previous.returncode != 0 and rel != "includes/rich-editor.php":
                    raise RuntimeError("Missing baseline file " + rel)
                if live not in (baseline_digest, digest):
                    raise RuntimeError("Unapproved production drift: " + rel)
                print("PSE_RICH_EDITOR_PREDECESSOR=PASS " + rel)
            if exists(name) and sha(read(name)) == digest:
                print("PSE_BUILDER_FTPS unchanged=" + rel)
                continue
            tmp = ".pse-builder-" + token + "-" + name + ".stage"
            backup = ".pse-builder-" + token + "-" + name + ".backup"
            if exists(tmp) or exists(backup):
                raise RuntimeError("Temporary FTPS filename collision")
            item = dict(folder=folder, name=name, rel=rel, tmp=tmp, backup=backup,
                        had_original=False, activated=False, digest=digest)
            items.append(item)
            client.storbinary("STOR " + tmp, io.BytesIO(data))
            if sha(read(tmp)) != digest:
                raise RuntimeError("Staging checksum mismatch")
        print("PSE_BUILDER_FTPS staging=PASS files=" + str(len(items)))

        for item in items:
            cwd(item["folder"])
            item["had_original"] = exists(item["name"])
            if item["had_original"]:
                client.rename(item["name"], item["backup"])
            client.rename(item["tmp"], item["name"])
            item["activated"] = True
            if sha(read(item["name"])) != item["digest"]:
                raise RuntimeError("Activated checksum mismatch")
            changed.append(item["rel"])
            print("PSE_BUILDER_FTPS activated=" + item["rel"] + " sha256=PASS")

        # Cleanup is post-activation. On a cleanup problem, preserve the
        # remaining backups and report that manual cleanup is necessary.
        cleanup_errors = 0
        for item in items:
            cwd(item["folder"])
            if item["had_original"] and exists(item["backup"]):
                try:
                    client.delete(item["backup"])
                except ftplib.all_errors:
                    cleanup_errors += 1
        print("PSE_BUILDER_FTPS result=PASS source_sha=" + expected_sha +
              " changed=" + str(len(changed)) +
              " checked=" + str(len(FILES)) +
              " cleanup_pending=" + str(cleanup_errors))
        print("PSE_BUILDER_FTPS NO_ASTRO_BUILD=PASS NO_CMS_WRITE=PASS")
        if cleanup_errors:
            raise SystemExit("PSE_BUILDER_FTPS cleanup_manual_review_required")
    except BaseException as e:
        # Never delete a good live file after successful activation merely
        # because optional backup cleanup failed.
        if len(changed) == len(items):
            raise
        print("PSE_BUILDER_FTPS activation_failed rollback=BEGIN error_class=" +
              type(e).__name__)
        rollback_ok = True
        for item in reversed(items):
            try:
                cwd(item["folder"])
                if item["had_original"] and exists(item["backup"]):
                    remove(item["name"])
                    client.rename(item["backup"], item["name"])
                elif item["activated"]:
                    remove(item["name"])
                remove(item["tmp"])
            except ftplib.all_errors:
                rollback_ok = False
        print("PSE_BUILDER_FTPS rollback=" + ("PASS" if rollback_ok else "PARTIAL"))
        raise
    finally:
        try:
            client.quit()
        except Exception:
            client.close()

if __name__ == "__main__":
    main()
