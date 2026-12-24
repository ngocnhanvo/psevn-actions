#!/usr/bin/env python3
"""Signed Astro ZIP deployment for PSE. Uses the inherited SOURCE_REPO_PAT token.

verify: read-only readiness + signed target check, before FTP upload.
unpack: verify artifact identity, then POST an authenticated unzip instruction.
"""
import base64
import concurrent.futures
import gzip
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zipfile import ZipFile

READY = "PSE_ASTRO_UNZIP_PROTOCOL=2"
ORIGIN_PATTERN = re.compile(r"^[a-z0-9][a-z0-9.-]*[a-z0-9]$")
TARGET_PATTERN = re.compile(r"^/domains/[A-Za-z0-9.-]+/public_html/$")


class RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("Deploy endpoint unexpectedly redirected")


OPENER = build_opener(RejectRedirect)


def env_value(text, name):
    matches = []
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("export "):
            line = line[7:].strip()
        if line.startswith(name + "="):
            value = line.split("=", 1)[1].strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
                value = value[1:-1]
            matches.append(value)
    if len(matches) != 1 or not matches[0]:
        raise ValueError("Exactly one " + name + " must appear in ENV_FILE")
    return matches[0]


def validate_url(raw):
    parsed = urlsplit(raw)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username
            or parsed.password or parsed.port not in (None, 443)
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment):
        raise ValueError("Expected an HTTPS origin URL without paths or query strings")
    host = parsed.hostname.lower()
    if not ORIGIN_PATTERN.fullmatch(host) or "." not in host or ".." in host:
        raise ValueError("Invalid domain name in ENV_FILE")
    return "https://" + parsed.netloc, host


def request(url, body=None, headers=None, timeout=20):
    method = "POST" if body is not None else "GET"
    req = Request(url, data=body, headers=headers or {}, method=method)
    try:
        with OPENER.open(req, timeout=timeout) as response:
            return response.read(1048577).decode("utf-8")
    except HTTPError as exc:
        detail = exc.read(1000).decode("utf-8", "replace")
        raise RuntimeError("Unpack server returned HTTP %s: %s" % (exc.code, detail)) from exc
    except URLError as exc:
        raise RuntimeError("Cannot reach unzip endpoint: %s" % exc.reason) from exc


def retry_transient_timeout(call, attempts=3):
    """Retry only bounded transport timeouts; never retry protocol/auth/target failures."""
    if attempts < 1:
        raise ValueError("attempts must be positive")
    for attempt in range(attempts):
        try:
            return call()
        except RuntimeError as error:
            detail = str(error).lower()
            retryable = (
                "timed out" in detail
                and (
                    "cannot reach unzip endpoint" in detail
                    or "handshake operation timed out" in detail
                )
            )
            if not retryable or attempt == attempts - 1:
                raise
            time.sleep(3 * (attempt + 1))
    raise RuntimeError("unreachable retry state")


def signed_post(endpoint, token, data, timeout):
    raw = json.dumps(data, sort_keys=True, separators=(",", ":")).encode("utf-8")
    timestamp = str(int(time.time()))
    signature = hmac.new(token.encode("utf-8"), timestamp.encode("ascii") + b"\n" + raw, hashlib.sha256).hexdigest()
    response = request(
        endpoint,
        body=raw,
        headers={
            "Content-Type": "application/json",
            "X-Esc-Deploy-Timestamp": timestamp,
            "X-Esc-Deploy-Signature": signature,
        },
        timeout=timeout,
    )
    parsed = json.loads(response)
    if not isinstance(parsed, dict) or parsed.get("ok") is not True or parsed.get("protocol") != 2:
        raise RuntimeError("Server did not confirm signed unzip protocol v2")
    return parsed


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("verify", "manifest", "prepare", "cleanup-previous", "unpack", "home-mini"):
        raise ValueError("Usage: pse-remote-unzip.py verify|manifest|prepare|cleanup-previous|unpack|home-mini")
    mode = sys.argv[1]
    config = os.environ["ENV_FILE"]
    client_url = env_value(config, "WC_URL_CLIENT")
    admin_url = env_value(config, "WC_URL")
    _, client_host = validate_url(client_url)
    backend, _ = validate_url(admin_url)
    # PSE origin is WordPress-managed; a domain migration changes ENV_FILE,
    # not this deploy tool. The signed PSE-only PHP endpoint verifies the
    # tenant, WordPress-managed frontend domain and FTP destination.
    if not backend or backend == client_url:
        raise ValueError("Invalid PSE WordPress origin")
    ftp_target = os.environ["ASTRO_FTP_TARGET"].strip()
    derived = "/domains/%s/public_html/" % client_host
    if not TARGET_PATTERN.fullmatch(ftp_target) or ".." in ftp_target or "//" in ftp_target:
        raise ValueError("FTP destination must be an explicit website public_html path")
    explicit_override = os.environ.get("FTP_ASTRO_DIR", "").strip()
    # This path is configured per-project and must exactly correspond to the
    # WordPress-administered frontend origin. Never infer deployment from caller.
    if ftp_target != derived:
        raise ValueError("PSE FTP target differs from configured frontend origin")
    token = os.environ["SOURCE_REPO_PAT"]
    if len(token) < 20:
        raise ValueError("Existing SOURCE_REPO_PAT is unavailable")
    common = {
        "host": client_host,
        "target": ftp_target,
        "allow_override": bool(explicit_override and ftp_target != derived),
    }

    if mode == "verify":
        # The verified WordPress endpoint can occasionally stall at TLS/read time.
        # Retry only bounded transport timeouts; never ignore readiness, signature,
        # tenant, target, HTTP, protocol or authentication failures.
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            marker_future = pool.submit(
                retry_transient_timeout,
                lambda: request(backend + "/pse-unzip-v2.ready", timeout=30).strip(),
            )
            target_future = pool.submit(
                retry_transient_timeout,
                lambda: signed_post(
                    backend + "/pse-unzip.php", token, {"action": "check", **common}, 30
                ),
            )
            marker = marker_future.result()
            result = target_future.result()
        if marker != READY:
            raise RuntimeError("unzip-v2.ready is missing or incorrect; deploy the PHP endpoint first")
        if result.get("host") != client_host or result.get("target") != ftp_target:
            raise RuntimeError("Remote WordPress unzip target does not match the verified FTP target")
        print("SIGNED_UNZIP_PREFLIGHT_OK: %s" % ftp_target)
        return

    if mode == "home-mini":
        archive = Path(os.environ["ZIP_PATH"])
        if archive.name != "pse-home-mini.zip" or not archive.is_file():
            raise ValueError("Missing dedicated Mini SSG archive")
        with ZipFile(archive) as zipped:
            filenames = zipped.namelist()
            manifest = json.loads(zipped.read("pse-home-mini.json"))
            paths = manifest.get("paths")
            version = manifest.get("version")
            valid_path = re.compile(r"^(?:[A-Za-z0-9_.%-]+/)*index\.html$")
            product_mini = (version == 3 and manifest.get("kind") == "products"
                            and paths == ["data/cms-products.json"]
                            and isinstance(manifest.get("productIds"), list)
                            and 1 <= len(manifest["productIds"]) <= 100
                            and all(type(x) is int and 1 <= x <= 2147483647
                                    for x in manifest["productIds"])
                            and len(set(manifest["productIds"])) == len(manifest["productIds"]))
            ssg_mini = (version in (1, 2) and isinstance(paths, list)
                        and 1 <= len(paths) <= 24
                        and all(isinstance(p, str) and len(p) <= 256 and
                                valid_path.fullmatch(p) and
                                all(not seg.startswith(".") for seg in p.split("/"))
                                for p in paths)
                        and len(paths) == len(set(paths))
                        and (version != 1 or paths == ["index.html", "trang-chu/index.html"])
                        and (version != 2 or re.fullmatch(
                            r"[a-f0-9]{64}", str(manifest.get("selectiveIndexSha", "")))))
            if (not (product_mini or ssg_mini)
                    or manifest.get("target") != client_host):
                raise ValueError("Mini ZIP manifest identity mismatch")
            allowed = ["pse-home-mini.json"] + ["client/" + p for p in paths]
            if sorted(filenames) != sorted(allowed) or len(set(filenames)) != len(filenames):
                raise ValueError("Mini ZIP contains unexpected route or duplicate entry")
        checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
        result = signed_post(
            backend + "/pse-unzip.php", token,
            {"action": "home_mini", "sha256": checksum, **common}, 35,
        )
        if (result.get("sha256") != checksum or result.get("target") != ftp_target or
                result.get("sourceSha") != manifest.get("sourceSha") or
                result.get("revision") != manifest.get("revision")):
            raise RuntimeError("Mini SSG signed activation receipt mismatch")
        print("PSE_HOME_MINI_ACTIVATED=PASS changed=%s source=%s" % (
            bool(result.get("changed")), manifest["sourceSha"][:12]), flush=True)
        return

    if mode == "manifest":
        # Reject stale preflight left by a previous persistent runner attempt.
        Path("source/.pse-remote-image-manifest.json").unlink(missing_ok=True)
        # Existing v2 PHP may not yet support manifest. Only this one expected
        # compatibility response causes FULL ZIP fallback (never auth failure).
        try:
            result = signed_post(backend + "/pse-unzip.php", token,
                                 {"action": "image_manifest", **common}, 30)
        except RuntimeError as error:
            detail = str(error)
            if ("HTTP 400" in detail and "Invalid archive checksum" in detail) or (
                    "HTTP 409" in detail and "Image manifest unavailable" in detail):
                print("PSE_IMAGE_DELTA=FULL_FALLBACK (remote manifest unavailable)")
                return
            raise
        if result.get("host") != client_host or result.get("target") != ftp_target:
            raise RuntimeError("Signed image inventory came from unexpected frontend")
        images = result.get("images")
        if not isinstance(images, dict) or len(images) > 5000:
            raise RuntimeError("Invalid signed image inventory")
        total = 0
        for name, meta in images.items():
            if not isinstance(name, str) or len(name) > 240:
                raise RuntimeError("Invalid image name")
            pieces = name.split("/")
            if (not all(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", p)
                        and p not in (".", "..") for p in pieces) or
                    not isinstance(meta, dict) or type(meta.get("size")) is not int or
                    meta["size"] < 0 or meta["size"] > 26214400 or
                    not isinstance(meta.get("sha256"), str) or
                    not re.fullmatch("[0-9a-f]{64}", meta["sha256"])):
                raise RuntimeError("Invalid signed image inventory item")
            total += meta["size"]
            if total > 524288000:
                raise RuntimeError("Signed image inventory too large")
        inventory = {"images": images}
        # Read authenticated Live generation and only stable source identifiers.
        live = result.get("live")
        if live is not None:
            if (not isinstance(live, dict) or "epoch" not in live
                    or (live["epoch"] is not None and
                        not re.fullmatch(r"[a-f0-9]{32}", str(live["epoch"])))):
                raise RuntimeError("Invalid PSE Live Build epoch")
            for field in ("groups", "pages", "posts", "tables"):
                values = live.get(field)
                if not isinstance(values, list) or len(values)>20000:
                    raise RuntimeError("Invalid PSE Live Build handoff")
                if field == "tables":
                    if any(not isinstance(v,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}",v) for v in values):
                        raise RuntimeError("Invalid ESC Table handoff")
                elif any(type(v) is not int or v<=0 for v in values):
                    raise RuntimeError("Invalid CMS identity handoff")
            inventory["live"] = live
            print("PSE_LIVE_PREFLIGHT=PASS")

        # The signed PHP inventory may optionally include client-only HTML,
        # CSS/JS/JSON and v2 approved public fonts/media, all signed by PHP.
        # Older PHP has no 'static' key: full ZIP fallback.
        static = result.get("static")
        static_scope = result.get("static_scope")
        if static_scope is not None and static_scope not in (
                "exclude-images-v1", "exclude-images-v2-media"):
            raise RuntimeError("Unsupported signed static inventory scope")
        if static_scope is not None and static is None:
            raise RuntimeError("Signed static inventory scope without static data")
        if static is not None:
            if not isinstance(static, dict) or len(static) > 5000:
                raise RuntimeError("Invalid signed static inventory")
            if static_scope in ("exclude-images-v1", "exclude-images-v2-media") and any(
                    name.startswith("images/") for name in static):
                raise RuntimeError("Signed static inventory unexpectedly includes images")
            static_bytes = 0
            # The explicit signed v2 capability is required before accepting
            # public media/fonts; old/unspecified schemas keep v1 allowlist.
            approved_ext = (r"\.(?:html|css|js|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|pdf)$"
                            if static_scope == "exclude-images-v2-media"
                            else r"\.(?:html|css|js|json)$")
            for name, meta in static.items():
                if (not isinstance(name, str) or len(name) > 240 or name == "index.html"
                    or not re.search(approved_ext, name)):
                    raise RuntimeError("Invalid signed static asset name")
                pieces = name.split("/")
                if (not all(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", p)
                            and p not in (".", "..") for p in pieces)
                    or not isinstance(meta, dict) or type(meta.get("size")) is not int
                    or meta["size"] < 0 or meta["size"] > 26214400
                    or not isinstance(meta.get("sha256"), str)
                    or not re.fullmatch(r"[0-9a-f]{64}", meta["sha256"])):
                    raise RuntimeError("Invalid signed static asset digest")
                static_bytes += meta["size"]
                if static_bytes > 104857600:
                    raise RuntimeError("Signed static inventory too large")
            inventory["static"] = static
            if static_scope is not None:
                inventory["static_scope"] = static_scope
            print("PSE_STATIC_DELTA_REMOTE_FILES=%d remote_bytes=%d" %
                  (len(static), static_bytes))
        target_file = Path("source/.pse-remote-image-manifest.json")
        if not target_file.parent.is_dir():
            raise RuntimeError("Expected checked-out production source directory")
        target_file.write_text(json.dumps(inventory, sort_keys=True),
                               encoding="utf-8")
        print("PSE_IMAGE_DELTA_REMOTE_IMAGES=%d remote_bytes=%d" % (len(images), total))
        return

    if mode == "cleanup-previous":
        started = time.monotonic()
        result = signed_post(backend + "/pse-unzip.php", token, {
            "action": "cleanup_previous_backup",
            **common,
        }, 90)
        if (result.get("host") != client_host or result.get("target") != ftp_target
                or type(result.get("removed")) is not bool
                or type(result.get("cleanup_ms")) is not int
                or result["cleanup_ms"] < 0 or result["cleanup_ms"] > 90000):
            raise RuntimeError("Previous backup cleanup response does not match this deployment")
        print("PSE_PREVIOUS_BACKUP_CLEANUP removed=%d seconds=%.3f server_ms=%d" % (
            1 if result["removed"] else 0,
            time.monotonic() - started,
            result["cleanup_ms"],
        ))
        return

    if mode == "prepare":
        image_path = Path("source/deploy/pse-image-delta.json")
        static_path = Path("source/deploy/pse-static-delta.json")
        image_marker = image_path.read_text(encoding="utf-8") if image_path.is_file() else None
        static_marker = static_path.read_text(encoding="utf-8") if static_path.is_file() else None
        ticket_path = Path("source/.pse-prepared-reuse.json")
        if ticket_path.exists() or ticket_path.is_symlink():
            ticket_path.unlink()
        if image_marker is None and static_marker is None:
            print("PSE_PREPARED_REUSE=SKIPPED no-delta-markers")
            return

        prepare_id = secrets.token_hex(16)
        started = time.monotonic()

        def compressed_marker(value):
            if value is None:
                return None
            raw = gzip.compress(value.encode("utf-8"), compresslevel=9, mtime=0)
            return base64.b64encode(raw).decode("ascii")

        image_encoded = compressed_marker(image_marker)
        static_encoded = compressed_marker(static_marker)
        encoded_bytes = sum(len(value or "") for value in (image_encoded, static_encoded))
        original_bytes = sum(len((value or "").encode("utf-8"))
                             for value in (image_marker, static_marker))
        print("PSE_PREPARED_REUSE_PAYLOAD original_bytes=%d encoded_chars=%d" %
              (original_bytes, encoded_bytes))

        result = signed_post(backend + "/pse-unzip.php", token, {
            "action": "prepare_reuse",
            **common,
            "prepare_id": prepare_id,
            "marker_encoding": "gzip-base64",
            "image_marker_gzip_b64": image_encoded,
            "static_marker_gzip_b64": static_encoded,
        }, 120)
        if (result.get("host") != client_host or result.get("target") != ftp_target
                or result.get("prepare_id") != prepare_id
                or type(result.get("images")) is not int or result["images"] < 0
                or type(result.get("static")) is not int or result["static"] < 0):
            raise RuntimeError("Prepared reuse response does not match this deployment")
        ticket_path.write_text(json.dumps({
            "format": 1,
            "prepare_id": prepare_id,
        }, sort_keys=True), encoding="utf-8")
        elapsed = round(time.monotonic() - started, 3)
        print("PSE_PREPARED_REUSE=READY id=%s images=%d static=%d seconds=%.3f server_ms=%s" % (
            prepare_id, result["images"], result["static"], elapsed, result.get("prepare_ms", "?")))
        return

    archive = Path(os.environ.get("ZIP_PATH", "source/upload/pse-astro.zip"))
    if not archive.is_file():
        raise ValueError("No Astro deployment ZIP exists")
    # Archived recovery ZIPs from a previous domain must not be deployed to a new domain.
    live_epoch_marker = None
    has_live_marker = False
    with ZipFile(archive) as zf:
        staging = os.environ.get("PSE_STAGING_SOURCE") == "github"
        production = os.environ.get("PSE_PRODUCTION_SOURCE") == "master"
        if staging and production:
            raise ValueError("Ambiguous PSE deployment source")
        if staging or production:
            # Both modern deployment paths are credential-free signed ZIPs.
            # The marker name remains compatible with the existing PHP
            # atomic activation and sitemap revision hand-off protocol.
            if ".env" in zf.namelist():
                raise ValueError("Refusing PSE deploy archive containing public-root .env")
            manifest = json.loads(zf.read("pse-staging-build.json").decode("utf-8"))
            expected_branch = "master" if production else "github"
            commit = os.environ.get("PSE_DEPLOY_COMMIT" if production else "PSE_STAGING_COMMIT", "")
            if (manifest.get("branch") != expected_branch
                    or manifest.get("commit") != commit
                    or not re.fullmatch(r"[0-9a-f]{40}", commit)
                    or manifest.get("target") != client_host
                    or ftp_target != derived):
                raise ValueError("Unsigned or mismatched PSE source provenance")
        else:
            packaged_env = zf.read(".env").decode("utf-8")
            packaged_url = env_value(packaged_env, "WC_URL_CLIENT")
            if validate_url(packaged_url)[1] != client_host:
                raise ValueError("Archived ZIP was built for a different frontend domain")
        if "client/esc-live-release.json" in zf.namelist():
            if not (production or staging):
                raise ValueError("Live marker requires signed modern source provenance")
            live_marker = json.loads(zf.read("client/esc-live-release.json"))
            if (not isinstance(live_marker, dict) or "live_epoch" not in live_marker
                    or not re.fullmatch(r"[a-f0-9]{32}", str(live_marker.get("release_id")))
                    or live_marker.get("commit") != manifest.get("commit")
                    or (live_marker["live_epoch"] is not None and
                        not re.fullmatch(r"[a-f0-9]{32}",str(live_marker["live_epoch"])))):
                raise ValueError("Invalid fenced PSE release marker")
            has_live_marker = True
            live_epoch_marker = live_marker["live_epoch"]
        if "server/entry.mjs" not in zf.namelist():
            raise ValueError("Deployment ZIP is missing Astro server entry")
        if "client/index.html" not in zf.namelist():
            raise ValueError("Deployment ZIP missing Astro client index")
    sha = hashlib.sha256()
    with archive.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            sha.update(chunk)
    expected = sha.hexdigest()
    unpack_body = {
        "action": "unpack", **common, "sha256": expected,
    }
    if has_live_marker:
        unpack_body["live_epoch"] = live_epoch_marker
    ticket_path = Path("source/.pse-prepared-reuse.json")
    if ticket_path.is_file() and not ticket_path.is_symlink():
        ticket = json.loads(ticket_path.read_text(encoding="utf-8"))
        prepare_id = ticket.get("prepare_id") if isinstance(ticket, dict) else None
        if (ticket.get("format") != 1 or not isinstance(prepare_id, str)
                or not re.fullmatch(r"[0-9a-f]{32}", prepare_id)):
            raise RuntimeError("Invalid local prepared reuse ticket")
        unpack_body["prepare_id"] = prepare_id

    result = signed_post(backend + "/pse-unzip.php", token, unpack_body, 180)
    if (result.get("host") != client_host or result.get("target") != ftp_target
            or result.get("sha256") != expected or result.get("files_activated", 0) < 2
            or result.get("rollback_backup_retained") is not True):
        raise RuntimeError("Unzip response did not match the uploaded deployment package")
    print("SIGNED_UNZIP_SUCCESS: target=%s files=%s" % (ftp_target, result["files_activated"]))
    if ticket_path.exists() or ticket_path.is_symlink():
        ticket_path.unlink()
    timings = result.get("timings_ms")
    required = ("bootstrap", "auth_target_lock", "archive_sha256", "zip_extract",
                "image_restore", "static_restore", "sitemap_activate", "backup_retain", "cleanup")
    if isinstance(timings, dict) and all(type(timings.get(k)) is int
            and 0 <= timings[k] <= 240000 for k in required):
        print("PSE_ACTIVATE_PHP_MS " +
              json.dumps({k: timings[k] for k in required}, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("::error::Signed unzip failed: %s" % exc, file=sys.stderr)
        sys.exit(1)
