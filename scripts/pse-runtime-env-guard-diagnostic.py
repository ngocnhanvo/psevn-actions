#!/usr/bin/env python3
"""Read-only PSE frontend .env HTTP-guard and FTP target diagnostics.

Do not fetch, print, download, hash or expose any actual .env bytes.
"""
import ftplib
import io
import os
import re
import secrets
import ssl
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

def env_values(raw):
    out = {}
    for line in raw.splitlines():
        m = re.match(r'^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$', line)
        if m:
            out[m[1]] = m[2].strip().strip('"\'')
    return out

def http_metadata(url):
    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    opener = build_opener(NoRedirect())
    req = Request(url, method="GET", headers={"Cache-Control":"no-store"})
    try:
        resp = opener.open(req, timeout=22)
    except HTTPError as err:
        resp = err
    except (URLError, OSError) as err:
        print("PSE_HTTP_ENV_GUARD_RESULT=NETWORK_ERROR_" + type(err).__name__)
        return
    try:
        target = resp.headers.get("Location") or ""
        redirect = urlsplit(target)
        print("PSE_HTTP_ENV_GUARD_STATUS=" + str(resp.code))
        print("PSE_HTTP_ENV_GUARD_REDIRECT="+str(bool(target)))
        if target:
            print("PSE_HTTP_ENV_GUARD_REDIRECT_SAME_HOST=" + str(redirect.hostname == urlsplit(url).hostname))
        print("PSE_HTTP_ENV_GUARD_OK=" + str(resp.code in (403, 404)))
    finally:
        resp.close()

def main():
    vals = env_values(os.environ["ENV_FILE"])
    for name in ("WC_URL", "WC_URL_CLIENT", "WOO_KEY", "WOO_SECRET"):
        print("PSE_ENV_REQUIRED_NAME_" + name + "=" + str(bool(vals.get(name))))
    frontend = urlsplit(vals["WC_URL_CLIENT"])
    backend = urlsplit(vals["WC_URL"])
    if (frontend.scheme != "https" or not frontend.hostname or frontend.hostname == backend.hostname
            or frontend.path not in ("", "/") or frontend.query or frontend.fragment or frontend.username
            or frontend.password or frontend.port not in (None, 443)):
        raise RuntimeError("PSE frontend origin in ENV_FILE is invalid")
    origin = frontend.hostname
    endpoint = "https://" + origin + "/.env?__pse_guard=" + secrets.token_hex(8)
    http_metadata(endpoint)
    server=os.environ["FTP_SERVER"]
    server=urlsplit(server if "://" in server else "ftps://"+server)
    if not server.hostname or server.path not in ("", "/") or server.port not in (None, 21):
        raise RuntimeError("PSE FTP server configuration invalid")
    ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=25)
    try:
        ftp.connect(server.hostname,server.port or 21)
        ftp.auth()
        ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
        ftp.prot_p()
        root="/domains/"+origin+"/public_html"
        ftp.cwd(root)
        if ftp.pwd().rstrip("/") != root:
            raise RuntimeError("PSE frontend FTP root mismatch")
        print("PSE_FTP_WEBROOT_VERIFIED=PASS")
        for name in (".env",".htaccess"):
            try:
                ftp.voidcmd("TYPE I")
                size=ftp.size(name)
                print("PSE_FTP_FILE_PRESENT_"+name.replace(".","").upper()+"="+str(size is not None))
            except ftplib.error_perm as exc:
                if str(exc).startswith("550"):
                    print("PSE_FTP_FILE_PRESENT_"+name.replace(".","").upper()+"=False")
                else:
                    raise
        try:
            payload=io.BytesIO()
            ftp.retrbinary("RETR .htaccess", payload.write)
            if payload.tell()>250000:
                raise RuntimeError("PSE htaccess unexpectedly oversized")
            body=payload.getvalue().decode("utf8","replace")
            print("PSE_HTACCESS_HAS_FILES_DENY="+str(bool(
                re.search(r'<Files(?:Match)?\b[^>]*\.env\b',body,re.I)
                and re.search(r'\b(?:Deny from all|Require all denied)\b',body,re.I)
            )))
            print("PSE_HTACCESS_HAS_REWRITE="+str("RewriteRule" in body))
        except ftplib.error_perm as err:
            if not str(err).startswith("550"):
                raise
            print("PSE_HTACCESS_UNAVAILABLE=True")
    finally:
        try: ftp.quit()
        except ftplib.all_errors: pass

if __name__ == "__main__":
    main()
