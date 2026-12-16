#!/usr/bin/env python3
"""Read-only PSE runtime .env source/origin parity; print no secret values."""
from __future__ import annotations
import ftplib, ssl, io, os, re, hashlib, json
from urllib.parse import urlsplit

def parse(text: str) -> dict[str,str]:
    values={}
    for line in text.splitlines():
        match=re.fullmatch(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*", line)
        if match:
            values[match.group(1)]=match.group(2).strip().strip("\"'")
    return values

def https_origin(s: str) -> str:
    u=urlsplit(s)
    if u.scheme!="https" or not u.hostname or u.port not in (None,443) or u.username or u.password or u.query or u.fragment or u.path not in ("","/"):
        raise ValueError("INVALID_ORIGIN")
    return u.hostname

def main() -> None:
    expected_raw=os.environ.get("ENV_FILE","")
    expected=parse(expected_raw)
    frontend=https_origin(expected["WC_URL_CLIENT"])
    backend=https_origin(expected["WC_URL"])
    if frontend!="pse.vn" or backend!="admin.pse.vn":
        raise ValueError("PSE_GITHUB_ENV_ORIGIN_NOT_EXPECTED")
    server=os.environ.get("FTP_SERVER","")
    url=urlsplit(server if "://" in server else "ftp://"+server)
    if not url.hostname or url.scheme not in ("ftp","ftps") or url.port not in (None,21) or url.username or url.password or url.path.strip("/") or url.query or url.fragment:
        raise ValueError("FTP_DESTINATION_UNTRUSTED")
    target="/domains/pse.vn/public_html"
    ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=30)
    try:
        ftp.connect(url.hostname,url.port or 21)
        ftp.auth()
        ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
        ftp.prot_p()
        ftp.cwd(target)
        if ftp.pwd().rstrip("/")!=target:
            raise ValueError("FTP_TARGET_NOT_VERIFIED")
        data=io.BytesIO()
        def write(chunk):
            if data.tell()+len(chunk)>65536: raise ValueError("ENV_SIZE_LIMIT")
            data.write(chunk)
        ftp.retrbinary("RETR .env",write)
        remote_bytes=data.getvalue()
        remote=parse(remote_bytes.decode("utf8"))
        matches={
           "wc_url_matches_expected":remote.get("WC_URL","").rstrip("/")==expected["WC_URL"].rstrip("/"),
           "wc_url_client_matches_expected":remote.get("WC_URL_CLIENT","").rstrip("/")==expected["WC_URL_CLIENT"].rstrip("/"),
           "full_env_sha_matches":hashlib.sha256(remote_bytes).digest()==hashlib.sha256((expected_raw.rstrip("\r\n")+"\n").encode()).digest(),
           "remote_keys_present":bool(remote.get("WC_URL") and remote.get("WC_URL_CLIENT")),
           "site_exact":frontend=="pse.vn"
        }
        print("PSE_CONFERENCE_RUNTIME_ENV_SOURCE_PARITY="+json.dumps(matches,separators=(",",":")))
        print("PSE_CONFERENCE_RUNTIME_ENV_READONLY=PASS")
    finally:
        try:ftp.quit()
        except Exception:ftp.close()
if __name__=="__main__":
    try:main()
    except Exception as e:
        print("PSE_CONFERENCE_RUNTIME_ENV_READONLY=FAIL "+type(e).__name__)
        raise SystemExit(1)
