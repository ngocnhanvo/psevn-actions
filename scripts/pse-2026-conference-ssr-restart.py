#!/usr/bin/env python3
"""Owner-approved PSE SSR Passenger restart marker, AFTER verified production build.

Same hosting site, one existing tmp/restart.txt only; no Astro rebuild, no
app source edits, no WordPress mutations, no secrets printed. Prefer FTP MFMT;
fallback writes the IDENTICAL 41-byte marker and verifies SHA256 unchanged.
"""
from __future__ import annotations
import ftplib, ssl, os, re, io, hashlib, datetime, urllib.request, json
from urllib.parse import urlsplit
from urllib.error import HTTPError

REPO="ngocnhanvo/psevn-actions"
MSG="ops(pse): refresh existing SSR restart marker after JPEG release"
MARKER="RESTART=PSE_EXISTING_SSR;ARTICLE=84439;SOURCE_BUILD=49782415432;LIVE_BUILD_QA=49782672226"
if (os.getenv("GITHUB_REPOSITORY")!=REPO or os.getenv("GITHUB_REF")!="refs/heads/main"):
    raise SystemExit("UNAUTHORIZED_REPO")
event=json.load(open(os.environ["GITHUB_EVENT_PATH"],encoding="utf8"))
if event.get("head_commit",{}).get("message","").split("\n")[0]!=MSG:
    raise SystemExit("UNAUTHORIZED_EVENT")
if open(".pse-2026-conference-ssr-restart-request",encoding="utf8").read().strip()!=MARKER:
    raise SystemExit("UNAUTHORIZED_REQUEST_MARKER")
if not all(os.getenv(x) for x in ("FTP_SERVER","FTP_USERNAME","FTP_PASSWORD")):
    raise SystemExit("MISSING_FTPS_CREDENTIALS")
raw=os.environ["FTP_SERVER"]
u=urlsplit(raw if "://" in raw else "ftp://"+raw)
if not(u.scheme in ("ftp","ftps") and u.hostname and u.port in (None,21) and
       not u.username and not u.password and u.path in ("","/") and
       not u.query and not u.fragment):
    raise SystemExit("UNTRUSTED_FTPS_ORIGIN")

# Independent public WP evidence: the post already has new JPEG in live REST.
url="https://admin.pse.vn/wp-json/wp/v2/posts/84439?_fields=id,status,slug,featured_media,content"
with urllib.request.urlopen(urllib.request.Request(url,headers={"Cache-Control":"no-cache"}),
                            timeout=24,context=ssl.create_default_context()) as res:
    post=json.load(res)
if (post.get("id")!=84439 or post.get("status")!="publish" or
    post.get("featured_media")!=84447 or
    "toan-canh.jpeg" not in json.dumps(post.get("content",{}))):
    raise SystemExit("WP_CONTENT_JPEG_PRECONDITION_FAILED")

root="/domains/pse.vn/public_html"
f=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35)
try:
    f.connect(u.hostname,u.port or 21,timeout=35)
    f.auth();f.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);f.prot_p()
    f.cwd(root)
    if f.pwd().rstrip("/")!=root:raise ValueError("FRONTEND_ROOT_MISMATCH")
    def mdtm(name:str)->str:
        response=f.sendcmd("MDTM "+name)
        if not response.startswith("213 ") or not re.fullmatch(r"\d{14}",response[4:]):
            raise ValueError("FTPS_MDTM_INVALID")
        return response[4:]
    def read_bounded(name:str,limit:int)->bytes:
        result=io.BytesIO()
        def consume(block:bytes):
            if result.tell()+len(block)>limit:raise ValueError("BOUND_REACHED")
            result.write(block)
        f.retrbinary("RETR "+name,consume)
        return result.getvalue()
    entry_mtime=mdtm("server/entry.mjs")
    original_mtime=mdtm("tmp/restart.txt")
    # Trigger only for a verified NEW server entry and STALE restart marker.
    if entry_mtime<"20261216110800":
        raise ValueError("SERVER_ENTRY_IS_NOT_NEW_RELEASE")
    if original_mtime>=entry_mtime:
        print("PSE_SSR_RESTART=SKIPPED_ALREADY_FRESH entry_new=yes")
        raise SystemExit(0)
    f.voidcmd("TYPE I")
    bytes_before=read_bounded("tmp/restart.txt",4096)
    if not (1<=len(bytes_before)<=512):
        raise ValueError("PASSENGER_RESTART_MARKER_UNEXPECTED_SIZE")
    digest=hashlib.sha256(bytes_before).digest()
    print("PSE_SSR_RESTART_PREFLIGHT=PASS expected_post=84439;entry_is_new=true;restart_marker_stale=true")
    utc=datetime.datetime.now(datetime.timezone.utc)
    target=utc.strftime("%Y%m%d%H%M%S")
    if target<=entry_mtime:raise ValueError("RESTART_MTIME_NOT_NEWER_THAN_ENTRY")
    method=""
    try:
        reply=f.sendcmd("MFMT "+target+" tmp/restart.txt")
        if not reply.startswith(("213 ","250 ")):
            raise ftplib.error_perm("MFMT_NOT_SUPPORTED")
        method="MFMT"
    except ftplib.all_errors:
        # No content changes: safely re-upload the exact same very small marker.
        f.storbinary("STOR tmp/restart.txt",io.BytesIO(bytes_before),blocksize=8192)
        method="STOR_IDENTICAL_BYTES"
    mtime_after=mdtm("tmp/restart.txt")
    data_after=read_bounded("tmp/restart.txt",4096)
    if hashlib.sha256(data_after).digest()!=digest or len(data_after)!=len(bytes_before):
        raise ValueError("RESTART_MARKER_BYTES_CHANGED")
    if mtime_after<=original_mtime:
        raise ValueError("RESTART_MARKER_MTIME_NOT_UPDATED")
    print("PSE_SSR_RESTART_MARKER_PASS="+json.dumps({"method":method,
          "old_modified":original_mtime,"new_modified":mtime_after,
          "server_entry_modified":entry_mtime,"same_bytes":True,
          "modified_only_existing_restart_marker":True,"build_no_repeat":True}))
finally:
    try:f.quit()
    except Exception:f.close()
