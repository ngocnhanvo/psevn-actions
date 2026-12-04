#!/usr/bin/env python3
"""One-time PSE protected wp-config HMAC key repair over verified FTPS.

No credential or protected PHP content is written to GitHub or logs.
Only an existing literal VCS_GH_ACTIONS_TOKEN value is replaced; all unrelated
configuration bytes remain identical. Backup is kept outside public_html.
"""
import ftplib
import hashlib
import io
import os
import re
import ssl
import sys
import uuid
from urllib.parse import urlsplit

MAX_CONFIG = 262144
TOKEN_DEFINE = re.compile(
    r"(?m)^[ \t]*define\s*\(\s*(['\"])VCS_GH_ACTIONS_TOKEN\1\s*,"
    r"\s*(?P<q>['\"])(?P<value>[^'\"\r\n]+)(?P=q)\s*\)\s*;[ \t]*(?://[^\r\n]*)?$"
)


def digest(data):
    return hashlib.sha256(data).digest()


def read_bytes(ftp, file_name):
    buf = io.BytesIO()
    ftp.retrbinary("RETR " + file_name, buf.write)
    if buf.tell() > MAX_CONFIG:
        raise RuntimeError("Protected configuration exceeds bounded size")
    return buf.getvalue()


def checked_settings():
    env = [r.strip().split("=", 1)[1].strip().strip("\"'") for r in os.environ["ENV_FILE"].splitlines()
           if r.strip().startswith("WC_URL=")]
    if len(env) != 1:
        raise RuntimeError("Expected exactly one configured PSE WP URL")
    wp = urlsplit(env[0])
    if not (wp.scheme == "https" and wp.hostname == "admin.pse.vn"
            and wp.port in (None, 443) and wp.path in ("", "/")
            and not wp.username and not wp.password and not wp.query and not wp.fragment):
        raise RuntimeError("Refusing unexpected WordPress deployment host")
    raw = os.environ["FTP_SERVER"].strip()
    ftp = urlsplit(raw if "://" in raw else "ftps://" + raw)
    if not (ftp.scheme in ("ftp", "ftps") and ftp.hostname and ftp.port in (None, 21)
            and not ftp.username and not ftp.password and ftp.path in ("", "/")
            and not ftp.query and not ftp.fragment):
        raise RuntimeError("Untrusted FTP server configuration")
    pat = os.environ["SOURCE_REPO_PAT"]
    if not re.fullmatch(r"[A-Za-z0-9_]{21,}", pat):
        raise RuntimeError("Secret format must be plain GitHub token characters")
    return ftp.hostname, ftp.port or 21, pat


def matching_candidate(source, pat):
    data = source.decode("utf-8")
    matches = list(TOKEN_DEFINE.finditer(data))
    # Both must be actual, un-commented, single-line PHP define statements.
    if len(matches) != 2:
        raise RuntimeError("Expected exactly two active, single-line token definitions")
    first, second = matches
    if second.group("value") != pat:
        raise RuntimeError("Second token does not match the configured Actions secret")
    if first.group("value") == pat:
        print("PSE_PROTECTED_KEY_STATE=ALREADY_CONSISTENT")
        return None
    # Keep all PHP structure and all secrets except the stale first token.
    updated = data[:first.start("value")] + second.group("value") + data[first.end("value"):]
    updated_matches = list(TOKEN_DEFINE.finditer(updated))
    if len(updated_matches) != 2 or any(m.group("value") != pat for m in updated_matches):
        raise RuntimeError("Candidate key-parity check failed")
    print("PSE_PROTECTED_KEY_PRECHECK=PASS stale_first=true correct_second=true")
    return updated.encode("utf-8")


def ftp_mode(ftp, name):
    lines = []
    ftp.retrlines("LIST " + name, lines.append)
    if len(lines) != 1:
        raise RuntimeError("Cannot determine protected config permissions")
    match = re.match(r"^[-l]([rwxstST-]{9})\s", lines[0])
    if not match or match.group(1).find("s") >= 0 or match.group(1).find("t") >= 0:
        raise RuntimeError("Unsupported protected config permission format")
    bits = match.group(1)
    value = 0
    for i, enabled in enumerate(("r", "w", "x") * 3):
        if bits[i] == enabled:
            value |= 1 << (8 - i)
        elif bits[i] != "-":
            raise RuntimeError("Unsupported permission flag")
    return format(value, "04o")


def run():
    host, port, pat = checked_settings()
    ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=30)
    original = None
    rollback = None
    stage = None
    moved = False
    installed = False
    domain_root = "/domains/admin.pse.vn"
    live = domain_root + "/public_html/wp-config.php"
    ident = os.environ.get("GITHUB_RUN_ID", uuid.uuid4().hex)
    if not re.fullmatch(r"[0-9A-Za-z_-]{6,64}", ident):
        raise RuntimeError("Invalid isolated release identifier")
    backup_name = ".pse-wp-config-hmac-" + ident + ".backup"
    stage_name = ".pse-wp-config-hmac-" + ident + ".stage"
    rollback_name = ".pse-wp-config-hmac-" + ident + ".rollback"

    try:
        ftp.connect(host, port)
        ftp.auth()
        ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
        ftp.prot_p()
        ftp.cwd(domain_root)
        if ftp.pwd().rstrip("/") != domain_root:
            raise RuntimeError("FTP directory guard mismatch")

        original = read_bytes(ftp, live)
        updated = matching_candidate(original, pat)
        if updated is None:
            return
        mode = ftp_mode(ftp, "public_html/wp-config.php")
        # No protected config content may be staged under public_html.
        for name in (backup_name, stage_name, rollback_name):
            try:
                ftp.size(name)
                raise RuntimeError("Protected release path collision")
            except ftplib.error_perm as e:
                if not str(e).startswith("550"):
                    raise
        ftp.storbinary("STOR " + backup_name, io.BytesIO(original))
        if digest(read_bytes(ftp, backup_name)) != digest(original):
            raise RuntimeError("Protected pre-deploy backup mismatch")
        print("PSE_PROTECTED_KEY_BACKUP=PASS outside_webroot=true")

        ftp.storbinary("STOR " + stage_name, io.BytesIO(updated))
        try:
            ftp.sendcmd("SITE CHMOD " + mode + " " + stage_name)
        except ftplib.error_perm as e:
            raise RuntimeError("Unable to preserve protected file permissions") from e
        if ftp_mode(ftp, stage_name) != mode or digest(read_bytes(ftp, stage_name)) != digest(updated):
            raise RuntimeError("Protected candidate permission or checksum mismatch")
        if digest(read_bytes(ftp, live)) != digest(original):
            raise RuntimeError("Protected config changed since preflight")

        ftp.rename(live, rollback_name)
        moved = True
        try:
            ftp.rename(stage_name, live)
            installed = True
        except Exception:
            # Immediately restore the original live PHP config on rename failure.
            ftp.rename(rollback_name, live)
            moved = False
            raise
        if digest(read_bytes(ftp, live)) != digest(updated):
            raise RuntimeError("Activated wp-config checksum differs from verified candidate")
        if ftp_mode(ftp, "public_html/wp-config.php") != mode:
            raise RuntimeError("Activated wp-config permissions differ from original")
        print("PSE_PROTECTED_KEY_REPAIR=PASS changed_definition=first_only secret_printed=false")
        ftp.delete(rollback_name)
        moved = False
        installed = False
        print("PSE_PROTECTED_KEY_READBACK=PASS rollback_backup_outside_webroot=true")
    except Exception:
        if moved and original is not None:
            try:
                if installed:
                    ftp.delete(live)
                ftp.rename(rollback_name, live)
                if digest(read_bytes(ftp, live)) != digest(original):
                    raise RuntimeError("Rollback checksum mismatch")
                print("PSE_PROTECTED_KEY_ROLLBACK=PASS")
            except Exception:
                print("PSE_PROTECTED_KEY_ROLLBACK=MANUAL_REVIEW_REQUIRED")
        raise
    finally:
        if not moved:
            try:
                ftp.delete(stage_name)
            except Exception:
                pass
        try:
            ftp.quit()
        except Exception:
            ftp.close()


if __name__ == "__main__":
    try:
        run()
    except Exception as e:
        # Never print an untrusted exception that could contain protected file
        # content or FTP secrets. The failure class is enough for CI.
        print("PSE_PROTECTED_KEY_REPAIR=FAIL exception_type=" + type(e).__name__)
        sys.exit(1)
