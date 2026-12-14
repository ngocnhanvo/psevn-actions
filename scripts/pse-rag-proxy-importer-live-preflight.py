#!/usr/bin/env python3
"""Read-only exact SHA check of the PSE document importer before proxy-source Cron.

Never logs credentials, source bytes, public URLs or FTP paths.
"""
import ftplib
import hashlib
import io
import json
import os
import re
import ssl
from pathlib import Path
from urllib.parse import urlsplit

request=json.loads(Path(".pse-rag-one-owner-rescan-request").read_text(encoding="utf-8"))
if request.get("scope")!="one_public_proxy_pdf_owner":
    print("RG2_001_PROXY_IMPORTER_PREFLIGHT=SKIPPED non_proxy_scope=1")
    raise SystemExit(0)
assert request.get("source_post_id") in (82410,82548,82777)
assert request.get("verified_inventory_run")==49320499791
assert request.get("no_full_rebuild") is True

env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    match=re.fullmatch(r"\\s*(?:export\\s+)?WC_URL\\s*=(.*)\\s*",line)
    if match:env["WC_URL"]=match[1].strip().strip("'\\\"")
wp=urlsplit(env.get("WC_URL",""))
assert (wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
        and wp.path in ("","/") and wp.port in (None,443)
        and not wp.username and not wp.password and not wp.query and not wp.fragment)
target=os.environ.get("FTP_SERVER","").strip()
ftp_url=urlsplit(target if "://" in target else "ftps://"+target)
assert (ftp_url.scheme in ("ftp","ftps") and ftp_url.hostname and ftp_url.port in (None,21)
        and ftp_url.path in ("","/") and not ftp_url.username and not ftp_url.password
        and not ftp_url.query and not ftp_url.fragment)
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")
remote="/domains/"+wp.hostname+"/public_html/wp-content/mu-plugins/pse-agent-rag-documents.php"
content=io.BytesIO()
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35) as ftp:
    ftp.connect(ftp_url.hostname,ftp_url.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    def append(chunk):
        assert content.tell()+len(chunk)<150000,"Unexpected live importer source size"
        content.write(chunk)
    ftp.retrbinary("RETR "+remote,append,blocksize=8192)
raw=content.getvalue().replace(b"\\r\\n",b"\\n")
blob=hashlib.sha1(b"blob "+str(len(raw)).encode("ascii")+bytes([0])+raw).hexdigest()
assert blob=="a02c16ac4a6ad95a3274473b792b2d882da377f2", (
    "Reviewed proxy-aware importer not deployed; reject source requeue")
print("RG2_001_PROXY_IMPORTER_PREFLIGHT=PASS exact_deployed_blob=1 ftps_readonly=1 no_cms_write=1")
