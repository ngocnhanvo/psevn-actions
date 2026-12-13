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
post_release=dt.datetime(2026,12,13,10,38,0,tzinfo=dt.timezone.utc)
post_routes=collections.Counter()
post_errors=collections.Counter()
provider_models=collections.Counter()
allowed_models={
    ('cloudflare','@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
    ('groq','openai/gpt-oss-120b'),('groq','openai/gpt-oss-20b'),
    ('gemini','gemini-3.1-flash-lite'),('gemini','gemini-3.5-flash-lite'),
}
days={now.astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).strftime("%Y-%m-%d"),
      now.strftime("%Y-%m-%d"),
      (now-dt.timedelta(days=1)).strftime("%Y-%m-%d")}
allowed={"request_start","request_end","llm_request","llm_response","llm_failover",
         "llm_retry","llm_candidate_skipped","llm_provider_cooldown",
         "planner_failed","synthesis_failed","plan_validated","plan_rejected", "skill_result"}
counts=collections.Counter()
# Correlate bounded events in memory, but never print request IDs or message text.
traces={}
qa_start=dt.datetime(2026,12,12,21,22,tzinfo=dt.timezone.utc)
qa_end=dt.datetime(2026,12,12,21,27,tzinfo=dt.timezone.utc)
errors=collections.Counter()
stage_latency=collections.defaultdict(list)
skill_latency=collections.defaultdict(list)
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
                    duration=e.get("latency_ms") if kind=="llm_response" else e.get("duration_ms")
                    if isinstance(duration,int) and 0<=duration<=120000:
                        if kind=="llm_response" and str(e.get("stage")) in ("planner","synthesis"):
                            stage_latency[str(e["stage"])].append(duration)
                        elif kind=="skill_result":
                            skill=str(e.get("skill",""))
                            if skill in ("knowledge","knowledgeSearch","company","contact","product","productDetail","promotion","policy","payment"):
                                skill_latency[skill].append(duration)
                    if kind in ('llm_request','llm_response','llm_candidate_skipped'):
                        provider=str(e.get('provider',''))
                        model=str(e.get('model',''))
                        if (provider,model) in allowed_models:
                            stage=str(e.get('stage',''))
                            reason=str(e.get('error_type') or e.get('result') or 'unknown')
                            if kind=='llm_request': reason='attempted'
                            if kind=='llm_candidate_skipped': reason='skipped'
                            if stage in ('planner','synthesis') and re.fullmatch(r'[a-z_]{1,50}',reason):
                                provider_models[(stage,provider,model,reason)]+=1
                    if ts.astimezone(dt.timezone.utc)>=post_release:
                        if kind=="llm_request":
                            resource=str(e.get("resource_id",""))
                            stage=str(e.get("stage",""))
                            source="managed" if re.fullmatch(r"pse-[a-f0-9]{20}",resource) else "unmanaged"
                            if stage in ("planner","synthesis"):
                                post_routes[stage+":"+source]+=1
                        if kind=="llm_response":
                            reason=str(e.get("error_type") or "success")
                            if re.fullmatch(r"[a-z_]{1,50}",reason):post_errors[reason]+=1
                    rid=e.get("request_id")
                    if isinstance(rid,str) and re.fullmatch(r"req_[a-f0-9]{24}",rid):
                        trace=traces.setdefault(rid,{"start":None,"end":None,"result":None,
                           "duration_ms":None,"errors":collections.Counter(),
                           "failovers":0,"retries":0,"llm_requests":0})
                        if kind=="request_start":trace["start"]=ts.astimezone(dt.timezone.utc)
                        if kind=="request_end":
                            trace["end"]=ts.astimezone(dt.timezone.utc)
                            if e.get("result") in ("success","error"):trace["result"]=e["result"]
                            if isinstance(e.get("duration_ms"),int) and 0<=e["duration_ms"]<=600000:
                                trace["duration_ms"]=e["duration_ms"]
                        if kind=="llm_request":trace["llm_requests"]+=1
                        if kind=="llm_failover":trace["failovers"]+=1
                        if kind=="llm_retry":trace["retries"]+=1
                        if kind=="llm_response" and e.get("error_type") in ("quota_exceeded","rate_limit","timeout","http_5xx"):
                            trace["errors"][e["error_type"]]+=1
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
    def latency_summary(data):
        if not data:return None
        ordered=sorted(data)
        n=len(ordered)
        return {"n":n,"p50_ms":ordered[(n-1)//2],"p90_ms":ordered[(9*(n-1))//10],"max_ms":ordered[-1]}
    print("PSE_AGENT_AUDIT_STAGE_LATENCY="+json.dumps({
      name:latency_summary(values) for name,values in sorted(stage_latency.items())},sort_keys=True))
    print("PSE_AGENT_AUDIT_SKILL_LATENCY="+json.dumps({
      name:latency_summary(values) for name,values in sorted(skill_latency.items())},sort_keys=True))
    print("PSE_LLM_AUDIT_FILES_SCANNED="+str(read_files))
    print("PSE_LLM_AUDIT_LAST_3H_EVENTS="+json.dumps(dict(sorted(counts.items())),sort_keys=True))
    print("PSE_LLM_AUDIT_LAST_3H_STATUSES="+json.dumps(dict(sorted(errors.items())),sort_keys=True))
    print("PSE_LLM_AUDIT_PROVIDER_MODELS="+json.dumps([
      {'stage':a,'provider':b,'model':c,'result':d,'count':n}
      for (a,b,c,d),n in sorted(provider_models.items())],sort_keys=True))
    print("PSE_LLM_AUDIT_POST_RELEASE_MODEL_SOURCE="+json.dumps(dict(sorted(post_routes.items())),sort_keys=True))
    print("PSE_LLM_AUDIT_POST_RELEASE_ERROR_TYPES="+json.dumps(dict(sorted(post_errors.items())),sort_keys=True))
    if sum(value for key,value in post_routes.items() if key.endswith(":unmanaged")):
        raise AssertionError("Post-release call outside managed PSE LLM registry")
    print("PSE_LLM_AUDIT_REQUEST_STARTS="+str(len(request_starts))+" ENDS="+str(len(request_ends))+
          " WITHOUT_END="+str(len(request_starts-request_ends)))
    completed=[t for t in traces.values() if t["duration_ms"] is not None]
    sorted_ms=sorted(t["duration_ms"] for t in completed)
    if sorted_ms:
        n=len(sorted_ms)
        summary={"n":n,"p50":sorted_ms[(n-1)//2],"p90":sorted_ms[(9*(n-1))//10],
                 "max":sorted_ms[-1],"over_35s":sum(x>35000 for x in sorted_ms),
                 "over_75s":sum(x>75000 for x in sorted_ms)}
        print("PSE_LLM_AUDIT_LATENCY_MS="+json.dumps(summary,sort_keys=True))
    active_qa=[t for t in traces.values() if (t["start"] and qa_start<=t["start"]<=qa_end)]
    if active_qa:
        durations=[t["duration_ms"] for t in active_qa if t["duration_ms"] is not None]
        qerrors=collections.Counter()
        for t in active_qa:qerrors.update(t["errors"])
        print("PSE_LLM_AUDIT_QA_WINDOW_UTC="+json.dumps({
            "from":"2026-12-12T21:22Z","to":"2026-12-12T21:27Z",
            "starts":len(active_qa),"end":len(durations),
            "max_duration_ms":max(durations) if durations else None,
            "over_35s":sum(x>35000 for x in durations),
            "over_75s":sum(x>75000 for x in durations),
            "failovers":sum(t["failovers"] for t in active_qa),
            "retries":sum(t["retries"] for t in active_qa),
            "provider_errors":dict(qerrors)},sort_keys=True))
    print("PSE_LLM_AUDIT=READ_ONLY NO_MESSAGE_CONTENT NO_IDENTIFIERS NO_LLM_REQUESTS")
finally:
    try:ftp.quit()
    except ftplib.all_errors:ftp.close()
