#!/usr/bin/env python3
"""Read-only hosting evidence for PSE post route and SSR entry. No secrets or raw HTML in logs."""
import ftplib,ssl,os,re,io,hashlib,json
from urllib.parse import urlsplit
from pathlib import PurePosixPath
slug="phu-my-dong-nam-bo-hoi-nghi-tong-ket-2026-trien-khai-2027"
raw=os.environ.get("FTP_SERVER","")
u=urlsplit(raw if "://" in raw else "ftp://"+raw)
if u.scheme not in ("ftp","ftps") or not u.hostname or u.port not in (None,21) or u.username or u.password or u.path.strip("/") or u.query or u.fragment:raise SystemExit("PSE_FTPS_HOST_UNTRUSTED")
ftp=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=35)
root="/domains/pse.vn/public_html"
report={"root":root,"path_exists":{},"content":{},"dirs":{},"env_read":False}
try:
 ftp.connect(u.hostname,u.port or 21)
 ftp.auth();ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"]);ftp.prot_p();ftp.cwd(root)
 if ftp.pwd().rstrip("/")!=root:raise ValueError("PSE_ROOT_MISMATCH")
 def exists(name):
  try:
   ftp.cwd(name);ftp.cwd(root);return "DIRECTORY"
  except ftplib.all_errors:
   ftp.cwd(root)
   try:
    ftp.voidcmd("TYPE I");size=ftp.size(name)
    return "FILE_SIZE_"+str(size) if size is not None else "UNKNOWN"
   except ftplib.all_errors:return "ABSENT_OR_UNREADABLE"
 def checked(name,max_len=125000):
  ftp.cwd(root);blob=bytearray()
  def collect(chunk):
   if len(blob)+len(chunk)>max_len:raise ValueError("SIZE_EXCEEDED")
   blob.extend(chunk)
  ftp.retrbinary("RETR "+name,collect)
  return bytes(blob)
 paths=[
  ".htaccess","server/entry.mjs","server/pages/ssr/posts/[slug]/detail.astro.mjs",
  "server/chunks/","server/","client/",
  slug,slug+"/index.html",slug+".html",
  "ssr","ssr/posts", "ssr/posts/"+slug,
  "ssr/posts/"+slug+"/detail","ssr/posts/"+slug+"/detail/index.html",
  "client/"+slug+"/index.html","client/"+slug+".html",
  "pm2-reload.txt","server.js","app.js","tmp/restart.txt"
 ]
 for name in paths:
  report["path_exists"][name]=exists(name)
 for name in [".htaccess",slug+"/index.html",slug+".html","client/"+slug+"/index.html","client/"+slug+".html"]:
  if report["path_exists"][name].startswith("FILE_SIZE"):
   try:
    data=checked(name,160000)
    text=data.decode("utf-8","replace")
    report["content"][name]={"byte_length":len(data),"jpeg_count":text.count("pse-hoi-nghi-tong-ket-2026-toan-canh.jpeg"),"webp_count":text.count("pse-hoi-nghi-tong-ket-2026-toan-canh.webp"),"has_passenger":"Passenger" in text,"has_ssr_proxy":"ProxyPass" in text}
   except Exception as e:report["content"][name]={"error_type":type(e).__name__}
 for folder in ["client","server","ssr"]:
  try:
   ftp.cwd(root+"/"+folder)
   names=ftp.nlst()
   report["dirs"][folder]=[str(PurePosixPath(x).name) for x in names][:70]
  except ftplib.all_errors:
   report["dirs"][folder]=[]
  finally:ftp.cwd(root)
 print("PSE_CONFERENCE_FTPS_ROUTE_AUDIT="+json.dumps(report,ensure_ascii=False))
except Exception as e:
 print("PSE_CONFERENCE_FTPS_ROUTE_AUDIT_FAIL="+type(e).__name__)
 raise
finally:
 try:ftp.quit()
 except Exception:ftp.close()
