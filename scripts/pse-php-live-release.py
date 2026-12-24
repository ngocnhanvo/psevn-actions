#!/usr/bin/env python3
"""Install PSE's approved PHP files, including the image endpoint, via verified FTPS.

One-shot release: input is checked-out psevn-php/master, target is the validated
PSE WordPress docroot. STOR temporary + verified readback; old files are renamed
to rollback backups before atomic activation. Never touch Astro/frontend root.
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
from urllib.parse import urlsplit

SOURCE = Path("source-php")
# Existing production releaser: optionally restrict a real request to the two
# signed Delta ZIP PHP contracts or the redirect log endpoint; all other
# authorized releases stay unchanged.
RELEASE_SCOPE = os.environ.get("PSE_PHP_RELEASE_SCOPE", "full")
if RELEASE_SCOPE not in ("full", "delta", "redirect", "page-snapshot", "page-shortcut", "joomla-source-title", "multilingual-admin", "rest-perf", "build-status", "seo", "category-registry", "product-category-logs", "product-logs", "caption-alignment", "esc-live-parity"):
    raise ValueError("Unsupported PSE PHP release scope")
ALL_FILES = (
    "esc-tool/image.php",
    "pse-image-delta.php",
    "pse-unzip.php",
    "pse-unzip-v2.ready",
    "wp-content/mu-plugins/esc-github-trigger-config.php",
    "wp-content/mu-plugins/esc-seo-files.php",
    "wp-content/mu-plugins/esc-url-routing-manager.php",
    "wp-content/mu-plugins/pse-legacy-article-seo-rest.php",
    "wp-content/mu-plugins/pse-post-routing-defaults.php",
    "wp-content/mu-plugins/pse-published-post-search.php",
    "wp-content/mu-plugins/pse-buildhub-direct.php",
    "wp-content/mu-plugins/pse-public-contact-form-id.php",
    "wp-content/mu-plugins/esc-native-page-cssmore-editor.php",
    "wp-content/mu-plugins/pse-contact-editor-preview.php",
    "wp-content/mu-plugins/pse-contact-editor-preview.js",
    "wp-content/mu-plugins/pse-contact-editor-preview.css",
    "wp-content/mu-plugins/pse-support-editor-preview.php",
    "wp-content/mu-plugins/pse-support-editor-preview.js",
    "wp-content/mu-plugins/pse-support-editor-preview.css",
    "wp-content/plugins/github-trigger/vcs-build-trigger.php",
    "wp-content/plugins/github-trigger/vcs-hook.php",
    "wp-content/plugins/github-trigger/vcs-build-trigger.js",
    "wp-content/plugins/esc-visual-builder/includes/site-config.php",
    "wp-content/plugins/esc-visual-builder/includes/text-editor.php",
    "wp-content/plugins/esc-visual-builder/includes/text-editor-ui.php",
    "wp-content/plugins/esc-visual-builder/includes/image-editor.php",
    "wp-content/themes/vibe-code-theme/inc/tools/menu-import.php",
    "wp-content/themes/vibe-code-theme/inc/tools/menu.php",
)
DELTA_FILES = ("pse-image-delta.php", "pse-unzip.php")
REDIRECT_FILES = ("wp-content/plugins/github-trigger/redirects/endpoint.php",)
PAGE_SNAPSHOT_FILES = (
    "wp-content/mu-plugins/disable-plugins-for-api.php",
    "wp-content/plugins/github-trigger/pages/endpoint.php",
)
PAGE_SHORTCUT_FILES = ("wp-content/mu-plugins/esc-visual-builder-page-shortcut.php",)
JOOMLA_SOURCE_TITLE_FILES = ("wp-content/mu-plugins/pse-legacy-article-seo-rest.php",)
MULTILINGUAL_ADMIN_FILES = ("wp-content/mu-plugins/esc-multilingual-admin.php",)
REST_PERF_FILES = ("wp-content/mu-plugins/pse-published-post-search.php",)
CATEGORY_REGISTRY_FILES = ("wp-content/mu-plugins/disable-plugins-for-api.php",)
PRODUCT_CATEGORY_LOG_FILES = (
    "wp-content/mu-plugins/disable-plugins-for-api.php",
    "wp-content/plugins/github-trigger/product-categories/endpoint.php",
)
PRODUCT_LOG_FILES = (
    "wp-content/mu-plugins/disable-plugins-for-api.php",
    "wp-content/plugins/github-trigger/products/endpoint.php",
)
BUILD_STATUS_FILES = (
    "wp-content/mu-plugins/pse-buildhub-direct.php",
    "wp-content/plugins/github-trigger/vcs-build-trigger.php",
    "wp-content/plugins/github-trigger/vcs-build-trigger.js",
)
CAPTION_ALIGNMENT_FILES = (
    "wp-content/mu-plugins/pse-caption-alignment.php",
    "wp-content/mu-plugins/pse-caption-alignment.js",
    "wp-content/mu-plugins/pse-caption-alignment.css",
)
SEO_FILES = ("wp-content/mu-plugins/esc-seo-files.php",)
ESC_LIVE_PARITY_FILES = (
    "wp-content/plugins/esc-table/includes/esc-mini-dependency-contracts.php",
    "wp-content/plugins/github-trigger/esc-live-fence.php",
    "wp-content/plugins/github-trigger/esc-live-products.php",
    "wp-content/plugins/github-trigger/esc-live-publish.php",
    "wp-content/plugins/github-trigger/esc-live-scope.php",
    "wp-content/plugins/github-trigger/esc-live-setting.php",
    "wp-content/plugins/github-trigger/esc-live-spool.php",
    "wp-content/plugins/github-trigger/esc-live-worker.php",
    "wp-content/plugins/github-trigger/vcs-mini-events.php",
    "wp-content/plugins/esc-table/esc-table.php",
    "wp-content/plugins/esc-table/controllers/controller-admin_ajax.php",
    "wp-content/themes/vibe-code-theme/inc/tablepress/endpoint.php",
    "wp-content/themes/vibe-code-theme/inc/tablepress/index.php",
    "wp-content/plugins/github-trigger/pages/endpoint.php",
    "wp-content/mu-plugins/pse-home-mini.php",
    "wp-content/plugins/github-trigger/vcs-hook.php",
    "wp-content/plugins/github-trigger/vcs-build-trigger.php",
    "pse-unzip.php",
)
FILES = (ESC_LIVE_PARITY_FILES if RELEASE_SCOPE == "esc-live-parity" else
         DELTA_FILES if RELEASE_SCOPE == "delta" else
         REDIRECT_FILES if RELEASE_SCOPE == "redirect" else
         PAGE_SNAPSHOT_FILES if RELEASE_SCOPE == "page-snapshot" else
         PAGE_SHORTCUT_FILES if RELEASE_SCOPE == "page-shortcut" else
         JOOMLA_SOURCE_TITLE_FILES if RELEASE_SCOPE == "joomla-source-title" else
         MULTILINGUAL_ADMIN_FILES if RELEASE_SCOPE == "multilingual-admin" else
         REST_PERF_FILES if RELEASE_SCOPE == "rest-perf" else
         CATEGORY_REGISTRY_FILES if RELEASE_SCOPE == "category-registry" else
         PRODUCT_CATEGORY_LOG_FILES if RELEASE_SCOPE == "product-category-logs" else
         PRODUCT_LOG_FILES if RELEASE_SCOPE == "product-logs" else
         BUILD_STATUS_FILES if RELEASE_SCOPE == "build-status" else
         CAPTION_ALIGNMENT_FILES if RELEASE_SCOPE == "caption-alignment" else
         SEO_FILES if RELEASE_SCOPE == "seo" else ALL_FILES)
raw = os.environ.get("FTP_SERVER", "").strip()
if "://" not in raw:
    raw = "ftp://" + raw
u = urlsplit(raw)
assert u.hostname and u.scheme in ("ftp", "ftps") and u.port in (None,21)
assert not u.username and not u.password and not u.path.strip("/")
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
env = os.environ.get("ENV_FILE", "")
vals = {}
for line in env.splitlines():
    line = line.strip()
    if line.startswith("export "):
        line=line[7:].strip()
    if line.startswith("WC_URL="):
        vals["WC_URL"]=line.split("=",1)[1].strip().strip("'\"")
base=urlsplit(vals.get("WC_URL",""))
assert base.scheme=="https" and base.hostname and base.port in (None,443) and base.path in ("","/")
assert not base.query and not base.fragment and not base.username and not base.password
if RELEASE_SCOPE in ("category-registry", "product-category-logs", "product-logs", "page-snapshot", "caption-alignment", "esc-live-parity") and base.hostname != "admin.pse.vn":
    raise ValueError("PSE WordPress production origin does not match admin.pse.vn")
root=f"/domains/{base.hostname}/public_html"
for name in FILES:
    assert (SOURCE/name).is_file() and (SOURCE/name).stat().st_size>0, name
assert (SOURCE/"pse-unzip-v2.ready").read_text().strip()=="PSE_ASTRO_UNZIP_PROTOCOL=2"
trigger_php = (SOURCE / "wp-content/plugins/github-trigger/vcs-build-trigger.php").read_text()
# The shared trigger intentionally derives its owner/repository from the
# active site's wp-config.php; requiring a literal project repo here would
# wrongly reject a portable, already verified WordPress plugin.
assert "VCS_GH_REPO" in trigger_php and "VCS_GH_OWNER" in trigger_php
assert "wp_trigger_build" in trigger_php
assert "nghiencuukhoahoc-actions" not in trigger_php

ftp=ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=25)
id=secrets.token_hex(8)
processed=[]
created_live_includes=False
def in_dir(directory):
    ftp.cwd(directory)
    actual=ftp.pwd().rstrip("/")
    if actual!=directory.rstrip("/"):
        raise RuntimeError("Remote folder mismatch (abort without write)")
def exists(name):
    ftp.voidcmd("TYPE I")
    try:
        ftp.size(name)
        return True
    except ftplib.error_perm as e:
        if str(e).startswith("550"):
            return False
        raise
def remote_hash(name):
    target=io.BytesIO()
    ftp.retrbinary("RETR "+name,target.write)
    return hashlib.sha256(target.getvalue()).hexdigest()
def delete_if_exists(name):
    if exists(name):
        ftp.delete(name)

try:
    ftp.connect(u.hostname,u.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    in_dir(root)
    for required in ("wp-load.php","wp-admin","wp-content"):
        # wp-load.php must be readable, WordPress dirs navigable.
        if required.endswith(".php"):
            assert exists(required), "PSE WordPress root not recognized"
        else:
            in_dir(root+"/"+required)
            in_dir(root)
    print("PSE_PHP_RELEASE tls=PASS identity=PASS wp_docroot=PASS")

    if RELEASE_SCOPE == "esc-live-parity":
        parent=root+"/wp-content/plugins/esc-table"
        in_dir(parent)
        assert exists("esc-table.php"), "PSE ESC Table plugin not installed"
        try:
            in_dir(parent+"/includes")
        except ftplib.error_perm as exc:
            if not str(exc).startswith("550"): raise
            in_dir(parent)
            ftp.mkd("includes")
            created_live_includes=True
            in_dir(parent+"/includes")
            print("PSE_PHP_RELEASE created=esc-table/includes")
    for rel in FILES:
        directory=root+"/"+str(Path(rel).parent).replace("\\","/")
        if directory.endswith("/."):directory=root
        if RELEASE_SCOPE == "esc-live-parity": print("PSE_PHP_RELEASE checking="+rel,flush=True)
        in_dir(directory)
        name=Path(rel).name
        b=(SOURCE/rel).read_bytes()
        digest=hashlib.sha256(b).hexdigest()
        if exists(name) and remote_hash(name)==digest:
            print("PSE_PHP_RELEASE unchanged="+rel)
            continue
        tmp=f".pse-release-{id}-{name}.tmp"
        bak=f".pse-release-{id}-{name}.backup"
        assert not exists(tmp) and not exists(bak), "Unexpected release tmp/backup collision"
        entry={"dir":directory,"name":name,"tmp":tmp,"bak":bak,"was_there":False,"activated":False}
        processed.append(entry)
        ftp.storbinary("STOR "+tmp,io.BytesIO(b))
        assert remote_hash(tmp)==digest, "FTP temporary readback differs"
        entry["was_there"]=exists(name)
        if entry["was_there"]:
            ftp.rename(name,bak)
        ftp.rename(tmp,name)
        entry["activated"]=True
        assert remote_hash(name)==digest, "FTP activation hash mismatch"
        print("PSE_PHP_RELEASE installed="+rel+" sha256_verified=PASS")
    # Only after ALL activated and verified, remove rollback backups.
    for ent in processed:
        in_dir(ent["dir"])
        if ent["was_there"]:
            ftp.delete(ent["bak"])
    print("PSE_PHP_RELEASE completed=PASS files_checked="+str(len(FILES)))
    print("PSE_PHP_RELEASE no_astro_build=PASS")
except BaseException as err:
    print("PSE_PHP_RELEASE FAILED; restoring previous PHP files where possible")
    rollback_ok=True
    for ent in reversed(processed):
        try:
            in_dir(ent["dir"])
            if ent["was_there"] and exists(ent["bak"]):
                delete_if_exists(ent["name"])
                ftp.rename(ent["bak"],ent["name"])
            elif ent["activated"]:
                delete_if_exists(ent["name"])
            delete_if_exists(ent["tmp"])
        except Exception:
            rollback_ok=False
    if created_live_includes:
        try:
            in_dir(root+"/wp-content/plugins/esc-table")
            ftp.rmd("includes")
        except Exception:
            rollback_ok=False
    print("PSE_PHP_RELEASE rollback="+("PASS" if rollback_ok else "PARTIAL_MANUAL_REVIEW_REQUIRED"))
    print("PSE_PHP_RELEASE error_class="+type(err).__name__)
    raise SystemExit(1)
finally:
    try:ftp.quit()
    except Exception:ftp.close()
