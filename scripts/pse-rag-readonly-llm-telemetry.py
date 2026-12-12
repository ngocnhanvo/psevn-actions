#!/usr/bin/env python3
"""One-shot, privacy-preserving PSE WordPress live Agent health audit. No writes."""
import collections
import datetime as dt
import ftplib
import io
import json
import os
import re
import ssl
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        k,v=line.split("=",1)
        config[k.strip()]=v.strip().strip("\"'")
origin=urlsplit(config.get("WC_URL",""))
front=urlsplit(config.get("WC_URL_CLIENT",""))
if origin.scheme!="https" or origin.hostname not in ("admin.pse.vn","admin-pse.webnvn.com") or origin.path not in ("","/") or origin.username or origin.password or origin.query or origin.fragment:
    raise SystemExit("PSE_LLM_AUDIT=INVALID_WP_ORIGIN")
if front.scheme!="https" or front.hostname!="pse.vn":
    raise SystemExit("PSE_LLM_AUDIT=INVALID_FRONT_ORIGIN")
raw=os.environ.get("FTP_SERVER","")
server=urlsplit(raw if "://" in raw else "ftps://"+raw)
if server.scheme not in ("ftps","ftp") or not server.hostname or server.port not in (None,21) or server.path not in ("","/") or server.username or server.password:
    raise SystemExit("PSE_LLM_AUDIT=INVALID_FTPS")
if not os.environ.get("FTP_USERNAME") or not os.environ.get("FTP_PASSWORD"):
    raise SystemExit("PSE_LLM_AUDIT=MISSING_CREDENTIALS")
base="/domains/"+origin.hostname+"/public_html/wp-content/esc-agent-debug/live"
now=dt.datetime.now(dt.timezone.utc)
cutoff=now-dt.timedelta(hours=3)
days={now.astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).strftime("%Y-%m-%d"),
      now.strftime("%Y-%m-%d"),
      (now-dt.timedelta(days=1)).strftime("%Y-%m-%d")}
allowed={"request_start","request_end","llm_request","llm_response","llm_failover",
         "llm_retry","llm_candidate_skipped","llm_provider_cooldown",
         "planner_failed","synthesis_failed","plan_validated","plan_rejected"}
counts=collections.Counter()
errors=collections.Counter()
request_starts=set()
request_ends=set()
read_files=0
ftp=ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=18)
try:
    ftp.connect(server.hostname,server.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    roots=[]
    for day in sorted(days,reverse=True):
        try:
            ftp.cwd(base+"/"+day)
            roots.append(day)
        except ftplib.error_perm:
            pass
    if not roots:
        print("PSE_LLM_AUDIT_LOG_ROOT=UNAVAILABLE (no live logger files accessible at fallback WP path)")
        raise SystemExit(0)
    for day in roots:
        ftp.cwd(base+"/"+day)
        try:
            entries=list(ftp.mlsd())
        except ftplib.all_errors:
            entries=[(os.path.basename(f),{}) for f in ftp.nlst()]
        names=[(name,meta) for name,meta in entries
               if re.fullmatch(r"req_[0-9a-f]{24}\.jsonl",name) and meta.get("type","file")=="file"]
        names.sort(key=lambda x:x[1].get("modify",""),reverse=True)
        for name,meta in names[:100]:
            size=int(meta.get("size","0") or 0)
            if size>65536:continue
            blob=io.BytesIO()
            try:
                ftp.retrbinary("RETR "+name,blob.write,blocksize=8192)
            except ftplib.all_errors:
                continue
            if blob.tell()>65536:continue
            read_files+=1
            for line in blob.getvalue().splitlines():
                try:
                    e=json.loads(line)
                    if not isinstance(e,dict):continue
                    ts=dt.datetime.fromisoformat(str(e.get("ts","")).replace("Z","+00:00"))
                    if ts.tzinfo is None:
                        ts=ts.replace(tzinfo=dt.timezone.utc)
                    if ts.astimezone(dt.timezone.utc)<cutoff:continue
                    kind=e.get("event")
                    if kind not in allowed:continue
                    counts[kind]+=1
                    rid=e.get("request_id")
                    if isinstance(rid,str) and len(rid)<80:
                        if kind=="request_start":request_starts.add(rid)
                        if kind=="request_end":request_ends.add(rid)
                    if kind in ("llm_response","llm_failover","llm_provider_cooldown","planner_failed","synthesis_failed","request_end"):
                        result=str(e.get("error_type") or e.get("result") or "")
                        if re.fullmatch(r"[a-z_]{1,40}",result):
                            errors[kind+":"+result]+=1
                except (ValueError,TypeError,UnicodeError):
                    continue
    print("PSE_LLM_AUDIT_FILES_SCANNED="+str(read_files))
    print("PSE_LLM_AUDIT_LAST_3H_EVENTS="+json.dumps(dict(sorted(counts.items())),sort_keys=True))
    print("PSE_LLM_AUDIT_LAST_3H_STATUSES="+json.dumps(dict(sorted(errors.items())),sort_keys=True))
    print("PSE_LLM_AUDIT_REQUEST_STARTS="+str(len(request_starts))+" ENDS="+str(len(request_ends))+
          " WITHOUT_END="+str(len(request_starts-request_ends)))
    print("PSE_LLM_AUDIT=READ_ONLY NO_MESSAGE_CONTENT NO_IDENTIFIERS NO_LLM_REQUESTS")
finally:
    try:ftp.quit()
    except ftplib.all_errors:ftp.close()
