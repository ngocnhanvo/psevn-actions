#!/usr/bin/env python3
"""Read-only PSE active SSR entry source fingerprint. Do not print secrets or code."""
import ftplib,ssl,os,re,io,json,hashlib
from urllib.parse import urlsplit
raw=os.environ["FTP_SERVER"]
u=urlsplit(raw if "://" in raw else "ftp://"+raw)
if not(u.hostname and u.scheme in ("ftp","ftps") and u.port in (None,21) and not u.username and not u.password and u.path in ("","/") and not u.query and not u.fragment):raise SystemExit("BAD_HOST")
root="/domains/pse.vn/public_html"
ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=30)
try:
 ftp.connect(u.hostname,u.port or 21);ftp.auth();ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);ftp.prot_p();ftp.cwd(root)
 if ftp.pwd().rstrip("/")!=root:raise ValueError("BAD_FTP_ROOT")
 info={}
 for name in ("server/entry.mjs","tmp/restart.txt","pm2-reload.txt"):
  try:
   ftp.voidcmd("TYPE I");size=ftp.size(name)
   modified=ftp.sendcmd("MDTM "+name)
   info[name]={"size":size,"modified":modified[4:] if modified.startswith("213 ") else "NA"}
  except ftplib.all_errors as e: info[name]={"exists":"unknown"}
 b=bytearray()
 ftp.retrbinary("RETR server/entry.mjs",lambda c:b.extend(c) if len(b)+len(c)<=3_000_000 else None)
 source=bytes(b)
 info["entry_checks"]={
  "post_detail_route":b"related-posts-by-slug" in source,
  "published_wordpress_host":b"admin.pse.vn" in source,
  "retired_wordpress_host":b"admin-pse.webnvn.com" in source,
  "five_old_compressed_webp_literal":b"pse-hoi-nghi-tong-ket-2026-toan-canh.webp" in source,
  "five_new_jpeg_literal":b"pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg" in source,
  "has_runtime_env_bootstrap":b"__PSE_PRIVATE_RUNTIME_ENV_V1__" in source,
  "entry_sha256_12":hashlib.sha256(source).hexdigest()[:12]
 }
 # Only classify file modification timestamps, do not read restart file payload
 print("PSE_ACTIVE_SSR_ENTRY_EVIDENCE="+json.dumps(info,separators=(",",":")))
finally:
 try:ftp.quit()
 except Exception:ftp.close()
