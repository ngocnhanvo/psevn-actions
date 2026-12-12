#!/usr/bin/env python3
"""Retire ONLY the exact one-time PSE TablePress repair MU plugin after QA.

No CMS writes. Guard with FTP remote SHA256 matching immutable PHP source.
Move the file to a private non-webroot rollback folder; never remove another file.
"""
import argparse
import ftplib
import hashlib
import io
import os
import secrets
import ssl
from pathlib import Path
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
mode = parser.add_mutually_exclusive_group(required=True)
mode.add_argument("--check-only", action="store_true")
mode.add_argument("--retire", action="store_true")
args = parser.parse_args()

relative = Path("wp-content/mu-plugins/pse-agent-tablepress-repair-once.php")
source = Path("source-php") / relative
assert source.exists(), "Expected PSE reviewed source file missing"
expected = hashlib.sha256(source.read_bytes()).hexdigest()
wp_values = []
for line in os.getenv("ENV_FILE", "").splitlines():
    line = line.strip().removeprefix("export ").strip()
    if line.startswith("WC_URL="):
        wp_values.append(line.split("=", 1)[1].strip().strip("'\""))
assert len(wp_values) == 1
wp = urlsplit(wp_values[0])
assert wp.scheme == "https" and wp.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
assert wp.port in (None, 443) and wp.path in ("", "/")
assert not any((wp.username, wp.password, wp.query, wp.fragment))
host = os.environ["FTP_SERVER"].strip()
if "://" not in host:
    host = "ftp://" + host
ftp_url = urlsplit(host)
assert ftp_url.scheme in ("ftp", "ftps") and ftp_url.hostname and ftp_url.port in (None, 21)
assert not any((ftp_url.username, ftp_url.password, ftp_url.path.strip("/"),
                ftp_url.query, ftp_url.fragment))
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
root = f"/domains/{wp.hostname}/public_html"
remote_dir = root + "/wp-content/mu-plugins"
name = relative.name
private_root = f"/domains/{wp.hostname}/.pse-agent-rollback"
ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=25)
staged_backup = None
def cd(d):
    ftp.cwd(d)
    assert ftp.pwd().rstrip("/") == d.rstrip("/")
def exists(d, filename):
    cd(d)
    ftp.voidcmd("TYPE I")
    try:
        ftp.size(filename)
        return True
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return False
        raise
def digest(d, filename):
    cd(d)
    buf = io.BytesIO()
    ftp.retrbinary("RETR " + filename, buf.write)
    return hashlib.sha256(buf.getvalue()).hexdigest()

try:
    ftp.connect(ftp_url.hostname, ftp_url.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    cd(root)
    assert exists(root, "wp-load.php"), "Wrong PSE WordPress root"
    assert exists(remote_dir, "esc-agent.php"), "PSE Agent not found"
    if not exists(remote_dir, name):
        if args.check_only:
            raise RuntimeError("Expected one-time repair file is missing")
        print("PSE_TABLEPRESS_REPAIR_RETIRE=ALREADY_RETIRED")
    else:
        assert digest(remote_dir, name) == expected, "Remote repair file differs from reviewed source"
        print("PSE_TABLEPRESS_REPAIR_REMOTE_ATTESTATION=PASS")
        if args.retire:
            try:
                cd(private_root)
            except ftplib.error_perm:
                ftp.mkd(private_root)
                cd(private_root)
            suffix = secrets.token_hex(8)
            staged_backup = f"{private_root}/{suffix}-{name}.backup"
            assert not exists(private_root, f"{suffix}-{name}.backup")
            cd(remote_dir)
            ftp.rename(name, staged_backup)
            assert not exists(remote_dir, name), "Repair action still active"
            assert digest(private_root, staged_backup.rsplit("/", 1)[-1]) == expected
            print("PSE_TABLEPRESS_REPAIR_RETIRE=PASS moved=1 source_writes=0 cms_writes=0")
        else:
            print("PSE_TABLEPRESS_REPAIR_RETIRED_PREFLIGHT=PASS moves=0")
except BaseException:
    if staged_backup:
        try:
            if exists(private_root, staged_backup.rsplit("/", 1)[-1]) and not exists(remote_dir, name):
                cd(private_root)
                ftp.rename(staged_backup, remote_dir + "/" + name)
            print("PSE_TABLEPRESS_REPAIR_RETIRE_ROLLBACK=PASS")
        except Exception:
            print("PSE_TABLEPRESS_REPAIR_RETIRE_ROLLBACK=MANUAL_REVIEW_REQUIRED")
    raise
finally:
    try:
        ftp.quit()
    except Exception:
        ftp.close()
