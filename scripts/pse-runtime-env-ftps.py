#!/usr/bin/env python3
"""Deploy PSE Astro runtime .env into public_html via FTPS with HTTP deny check.

The source is the existing protected Actions ENV_FILE secret. This program
never prints, checks in, or stages env contents in a public ZIP.
The HTTP deny probe MUST pass before any secret is placed in webroot.
"""
from __future__ import annotations

import ftplib
import hashlib
import io
import os
import re
import secrets
import ssl
import sys
import time
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

NAME = ".env"
MAX_BYTES = 65536


def origin(value: str) -> str:
    parsed = urlsplit(value)
    if (parsed.scheme != "https" or not parsed.hostname
            or parsed.port not in (None, 443) or parsed.username or parsed.password
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment):
        raise ValueError("Invalid PSE environment origin")
    return parsed.hostname


def env_values(raw: str) -> dict[str, str]:
    values = {}
    for line in raw.splitlines():
        match = re.fullmatch(
            r"\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*", line
        )
        if match:
            values[match.group(1)] = match.group(2).strip().strip("\\\"'")
    return values


def ftp_digest(ftp: ftplib.FTP_TLS, name: str) -> str:
    sha = hashlib.sha256()
    ftp.retrbinary("RETR " + name, sha.update)
    return sha.hexdigest()


def file_present(ftp: ftplib.FTP_TLS, name: str) -> bool:
    try:
        ftp.voidcmd("TYPE I")
        return ftp.size(name) is not None
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return False
        raise


def http_denies_env(frontend: str, *, post_activation: bool = False) -> bool:
    """Require a direct 403/404. Retry transient upstream faults in both phases.

    Never read response bytes, follow redirects, or accept HTTP 200. The new
    runtime .env is rolled back by main() if the guard remains unavailable.
    """
    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = build_opener(NoRedirect())
    attempts = 6 if post_activation else 4
    for attempt in range(1, attempts + 1):
        url = "https://" + frontend + "/.env?__pse_guard=" + secrets.token_hex(8)
        request = Request(url, headers={"Cache-Control": "no-store"}, method="GET")
        try:
            with opener.open(request, timeout=20) as response:
                status = response.status
        except HTTPError as exc:
            status = exc.code
            exc.close()  # No response body is read, even for a failed probe.
        except (URLError, OSError):
            status = 0
        print("PSE_RUNTIME_ENV_HTTP_GUARD attempt=" + str(attempt) +
              " phase=" + ("post_activation" if post_activation else "preflight") +
              " status=" + str(status))
        if status in (403, 404):
            return True
        # Redirects and HTTP 200 immediately fail closed. Only temporary
        # upstream errors are eligible for a bounded health retry.
        if status not in (0, 429, 500, 502, 503, 504):
            return False
        if attempt < attempts:
            time.sleep(2 * attempt)
    return False


def ensure_http_guard(ftp: ftplib.FTP_TLS, frontend: str) -> bool:
    """Verify the exact public_html .env guard and return pre-existing state.

    The caller is already inside the PWD-checked public_html directory.
    Keep the checked state to avoid a redundant FTP SIZE round trip on
    unchanged runtime credentials. The digest still checks actual bytes.
    """
    if file_present(ftp, NAME):
        if not http_denies_env(frontend):
            raise ValueError("HTTP access to webroot .env is not blocked")
        return True
    # A harmless .env probe proves the exact path is denied BEFORE uploading
    # any credentials. Never replace a live .env with a probe.
    marker = b"PSE_HTTP_DENY_PROBE=1\\n"
    ftp.storbinary("STOR " + NAME, io.BytesIO(marker))
    try:
        ftp.sendcmd("SITE CHMOD 600 " + NAME)
        if not http_denies_env(frontend):
            raise ValueError("HTTP guard did not deny webroot .env")
    finally:
        ftp.delete(NAME)
    return False


def main() -> int:
    ftp = None
    temp = None
    backup = None
    original_moved = False
    installed = False
    try:
        raw = os.environ["ENV_FILE"]
        payload = (raw.rstrip("\r\n") + "\n").encode("utf-8")
        if not (0 < len(payload) <= MAX_BYTES) or b"\x00" in payload:
            raise ValueError("Invalid environment length")
        values = env_values(raw)
        if not all(values.get(name) for name in ("WC_URL", "WC_URL_CLIENT", "WOO_KEY", "WOO_SECRET")):
            raise ValueError("Required PSE environment variables missing")
        frontend = origin(values["WC_URL_CLIENT"])
        backend = origin(values["WC_URL"])
        if (frontend != os.environ["PSE_CLIENT_HOST"]
                or backend != urlsplit(os.environ["PSE_WP_ORIGIN"]).hostname
                or frontend == backend):
            raise ValueError("PSE runtime environment target mismatch")

        raw_server = os.environ["FTP_SERVER"].strip()
        uri = urlsplit(raw_server if "://" in raw_server else "ftp://" + raw_server)
        if (uri.scheme not in ("ftp", "ftps") or not uri.hostname
                or uri.port not in (None, 21) or uri.username or uri.password
                or uri.path.strip("/") or uri.query or uri.fragment):
            raise ValueError("Invalid encrypted FTP destination")
        ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=40)
        ftp.connect(uri.hostname, uri.port or 21)
        ftp.auth()
        ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
        ftp.prot_p()

        # Same validated PSE frontend domain as the official signed ZIP target.
        domain_root = "/domains/" + frontend
        ftp.cwd(domain_root)
        if ftp.pwd().rstrip("/") != domain_root:
            raise ValueError("Domain root mismatch")
        ftp.cwd("public_html")
        if ftp.pwd().rstrip("/") != domain_root + "/public_html":
            raise ValueError("Frontend root mismatch")
        # Already inside the verified Astro public_html root above.
        existing_env = ensure_http_guard(ftp, frontend)
        web_env = domain_root + "/public_html/" + NAME

        expected = hashlib.sha256(payload).hexdigest()
        # The HTTP guard already checked the exact .env path. Reuse the
        # presence result, but always digest the real remote bytes before
        # accepting an unchanged secret. Changed env still gets fresh
        # pre-write collision checks and the original rollback procedure.
        if existing_env and ftp_digest(ftp, web_env) == expected:
            ftp.sendcmd("SITE CHMOD 600 " + web_env)
            print("PSE_RUNTIME_ENV_FTPS=PASS state=unchanged webroot=guarded")
            return 0

        # Never leave temporary credentials or .env backups under public_html;
        # only the exact .env path has been verified as HTTP-inaccessible.
        ftp.cwd(domain_root)
        suffix = secrets.token_hex(8)
        temp = domain_root + "/.pse-env." + suffix + ".tmp"
        backup = domain_root + "/.pse-env." + suffix + ".rollback"
        if file_present(ftp, temp) or file_present(ftp, backup):
            raise ValueError("Unexpected staging file collision")
        ftp.storbinary("STOR " + temp, io.BytesIO(payload))
        ftp.sendcmd("SITE CHMOD 600 " + temp)
        if ftp_digest(ftp, temp) != expected:
            raise ValueError("Env staging verification failed")
        if file_present(ftp, web_env):
            ftp.rename(web_env, backup)
            original_moved = True
            ftp.sendcmd("SITE CHMOD 600 " + backup)
        ftp.rename(temp, web_env)
        temp = None
        installed = True
        ftp.sendcmd("SITE CHMOD 600 " + web_env)
        if ftp_digest(ftp, web_env) != expected:
            raise ValueError("Env activation verification failed")
        if not http_denies_env(frontend, post_activation=True):
            raise ValueError("Webroot env no longer HTTP-denied after activation")
        print("PSE_RUNTIME_ENV_FTPS=PASS state=updated webroot=guarded rollback_kept=" + str(original_moved).lower())
        return 0
    except ftplib.all_errors + (OSError, ValueError, KeyError) as exc:
        # Restore the original guarded .env if staging/activation failed.
        if ftp is not None:
            try:
                web_env = "/domains/" + frontend + "/public_html/" + NAME
                if original_moved and backup:
                    if installed and file_present(ftp, web_env):
                        ftp.delete(web_env)
                    ftp.rename(backup, web_env)
                elif installed and file_present(ftp, web_env):
                    ftp.delete(web_env)
                if temp and file_present(ftp, temp):
                    ftp.delete(temp)
            except ftplib.all_errors + (OSError,):
                print("PSE_RUNTIME_ENV_ROLLBACK=MANUAL_REVIEW_REQUIRED")
        # Only publish fixed error categories; never expose ENV_FILE, remote
        # paths, server responses, FTP credentials, or exception bodies.
        if isinstance(exc, ValueError):
            reason = {
                "Invalid environment length": "INVALID_ENV_LENGTH",
                "Required PSE environment variables missing": "MISSING_REQUIRED_KEYS",
                "PSE runtime environment target mismatch": "RUNTIME_TARGET_MISMATCH",
                "Invalid encrypted FTP destination": "INVALID_FTP_DESTINATION",
                "Domain root mismatch": "FTP_DOMAIN_ROOT_MISMATCH",
                "Frontend root mismatch": "FTP_FRONTEND_ROOT_MISMATCH",
                "HTTP access to webroot .env is not blocked": "HTTP_GUARD_NOT_DENIED",
                "HTTP guard did not deny webroot .env": "HTTP_PROBE_NOT_DENIED",
                "Unexpected staging file collision": "FTP_STAGING_COLLISION",
                "Env staging verification failed": "STAGING_SHA_MISMATCH",
                "Env activation verification failed": "ACTIVATED_SHA_MISMATCH",
                "Webroot env no longer HTTP-denied after activation": "ACTIVATED_HTTP_GUARD_FAILURE",
                "Invalid PSE environment origin": "INVALID_RUNTIME_ORIGIN",
            }.get(str(exc), "UNCLASSIFIED_VALUE_ERROR")
            print("PSE_RUNTIME_ENV_FTPS_REASON=" + reason)
        print("PSE_RUNTIME_ENV_FTPS=FAIL error_class=" + type(exc).__name__)
        return 1
    finally:
        if ftp is not None:
            try:
                ftp.quit()
            except ftplib.all_errors + (OSError,):
                ftp.close()


if __name__ == "__main__":
    sys.exit(main())
