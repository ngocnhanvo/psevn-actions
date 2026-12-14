#!/usr/bin/env python3
"""PSE-only, narrowly scoped FTP/TLS log-access guard with automatic rollback.

Never reads or prints debug.log bytes. Only creates wp-content/.htaccess after
independent absence proof. Refuses replacing pre-existing access controls.
"""
import argparse
import ftplib
import hashlib
import io
import os
import secrets
import ssl
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

EXPECTED = (
    b"# PSE WordPress: prevent public access to the PHP runtime debug log.\n"
    b"# Target only this log; do not change normal WordPress or uploads routing.\n"
    b'<Files "debug.log">\n'
    b"    Require all denied\n"
    b"</Files>\n"
)
parser=argparse.ArgumentParser()
parser.add_argument("mode",choices=["check","deploy"])
args=parser.parse_args()

source=Path("source-php/wp-content/.htaccess")
if source.read_bytes()!=EXPECTED:
    raise RuntimeError("Unreviewed WordPress log guard source")
config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        key,value=line.split("=",1)
        config[key.strip()]=value.strip().strip("\"'")
def validate_origin(raw,approved):
    u=urlsplit(raw)
    if not (u.scheme=="https" and u.hostname in approved and
            u.path in ("","/") and not u.query and not u.fragment
            and u.port in (None,443) and not u.username and not u.password):
        raise RuntimeError("Wrong PSE origin identity")
    return u.hostname
wp=validate_origin(config.get("WC_URL",""),("admin.pse.vn",))
public=validate_origin(config.get("WC_URL_CLIENT",""),("pse.vn",))
raw=os.environ.get("FTP_SERVER","")
ft=urlsplit(raw if "://" in raw else "ftps://"+raw)
if not(ft.scheme in ("ftp","ftps") and ft.hostname and ft.port in (None,21)
       and ft.path in ("","/") and not ft.username and not ft.password
       and not ft.query and not ft.fragment):
    raise RuntimeError("Invalid FTPS identity")
if not os.environ.get("FTP_USERNAME") or not os.environ.get("FTP_PASSWORD"):
    raise RuntimeError("Missing FTPS identity")

def http_status(url):
    assert url.startswith("https://admin.pse.vn/")
    req=urllib.request.Request(url,headers={
        "User-Agent":"PSE-RAG-LogGuard-Metadata/1.0",
        "Cache-Control":"no-cache",
        "Pragma":"no-cache"
    })
    try:
        with urllib.request.urlopen(req,timeout=25) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code

ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=30)
root="/domains/"+wp+"/public_html/wp-content"
name=".htaccess"
try:
    ftp.connect(ft.hostname,ft.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    ftp.cwd(root)
    # MLSD availability is mandatory; no guessing from a 550 SIZE error.
    listing=list(ftp.mlsd("."))
    if any(part.rsplit("/",1)[-1]==name for part,_ in listing):
        raise RuntimeError("Existing wp-content access control: refuse overwrite")
    try:
        ftp.voidcmd("TYPE I")
    except ftplib.all_errors:
        pass
    try:
        size=ftp.size("debug.log")
    except ftplib.all_errors:
        raise RuntimeError("Target WordPress debug.log identity unavailable")
    if not isinstance(size,int) or size<=0:
        raise RuntimeError("Target debug.log no longer exists/nonempty; re-audit")
    before=http_status("https://"+wp+"/wp-content/debug.log")
    if before in (403,404):
        print("PSE_LOG_GUARD=ALREADY_PROTECTED HTTP="+str(before))
        if args.mode=="check":
            with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
                f.write("pending=false\n")
        raise SystemExit(0)
    if before!=200:
        raise RuntimeError("Unexpected public debug path state http="+str(before))
    if http_status("https://"+wp+"/wp-login.php")!=200:
        raise RuntimeError("WordPress baseline health not OK")
    if args.mode=="check":
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            f.write("pending=true\n")
        print("PSE_LOG_GUARD_PREFLIGHT=PASS existing_htaccess=0 nonempty_log=1 public_http=200 WP_HEALTH=200")
    else:
        # This is a CREATE-ONLY one-file release; never overwrite an existing file.
        stage=".pse-rag-debug-guard-"+secrets.token_hex(8)+".tmp"
        expected_digest=hashlib.sha256(EXPECTED).hexdigest()
        installed=False
        def digest_remote(target):
            out=io.BytesIO()
            def receive(chunk):
                if out.tell()+len(chunk)>8192:
                    raise ValueError("Unexpected access control file length")
                out.write(chunk)
            ftp.retrbinary("RETR "+target,receive,blocksize=1024)
            return hashlib.sha256(out.getvalue()).hexdigest()
        try:
            ftp.storbinary("STOR "+stage,io.BytesIO(EXPECTED),blocksize=1024)
            if digest_remote(stage)!=expected_digest:
                raise RuntimeError("Staged .htaccess hash mismatch")
            # Re-check absence immediately before rename, without deleting anything.
            if any(part.rsplit("/",1)[-1]==name for part,_ in ftp.mlsd(".")):
                raise RuntimeError("Concurrent .htaccess creation; stop")
            ftp.rename(stage,name)
            installed=True
            if digest_remote(name)!=expected_digest:
                raise RuntimeError("Installed .htaccess hash mismatch")
            # GET metadata only: never download/reveal contents of the live log.
            protected=http_status("https://"+wp+"/wp-content/debug.log")
            healthy=http_status("https://"+wp+"/wp-login.php")
            if protected not in (403,404) or healthy!=200:
                raise RuntimeError("Log protection ineffective or WordPress health regression")
            print("PSE_LOG_GUARD_DEPLOY=PASS files=1 protected_http="+str(protected)+
                  " wp_login_http="+str(healthy)+" readback_sha256_verified=1")
        except Exception:
            if installed:
                try:
                    if digest_remote(name)==expected_digest:
                        ftp.delete(name)
                        print("PSE_LOG_GUARD_ROLLBACK=PASS removed_only_our_file=1")
                    else:
                        print("PSE_LOG_GUARD_ROLLBACK=REFUSED unexpected_remote_change=1")
                except ftplib.all_errors:
                    print("PSE_LOG_GUARD_ROLLBACK=UNVERIFIED ftp_error=1")
            raise
        finally:
            try: ftp.delete(stage)
            except ftplib.all_errors: pass
finally:
    try: ftp.quit()
    except ftplib.all_errors: ftp.close()
