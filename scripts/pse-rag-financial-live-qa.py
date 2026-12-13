#!/usr/bin/env python3
"""One synthetic exact fiscal-period PSE Agent question, with authenticated cleanup.

Never logs chat bodies, credentials, personal sessions, or raw WordPress responses.
Uses a fresh UUID, writes only transient chat history, then deletes that UUID.
No changes to posts, products, LLM configuration, index, or Astro.
"""
from __future__ import annotations
import json, os, re, uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line: continue
    k,v=line.split("=",1)
    if k in ("WC_URL","WOO_KEY","WOO_SECRET"): config[k]=v.strip().strip("\"'")
wp=urlsplit(config.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com") and wp.port in (None,443) and wp.path in ("","/")
assert config.get("WOO_KEY") and config.get("WOO_SECRET")
base=wp.geturl().rstrip("/")
session=str(uuid.uuid4())

def request(path, method="GET", body=None, timeout=85, diagnostic=False):
    headers={"User-Agent":"PSE-Agent-Fiscal-Synthetic-QA/1.0","Accept":"application/json",
             "Authorization":"Bearer "+config["WOO_SECRET"],
             "X-ESC-Woo-Key":config["WOO_KEY"]}
    if diagnostic:
        headers.update({"X-ESC-Debug":"regression",
                        "X-ESC-Run-Id":"pse-2026-fiscal",
                        "X-ESC-Test-Case":"nine-month-pretax",
                        "X-ESC-Test-Turn":"1"})
    data=None
    if body is not None:
        data=json.dumps(body,ensure_ascii=False).encode("utf-8")
        headers["Content-Type"]="application/json"
    req=Request(base+path,data=data,headers=headers,method=method)
    try:
        with urlopen(req,timeout=timeout) as response:
            return response.status,response.read(100000)
    except HTTPError as exc: return exc.code,exc.read(4096)

failure=None
cleaned=False
try:
    question="giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2026"
    status,raw=request("/wp-json/esc-agent/v1/chat","POST",
                       {"sessionId":session,"message":question},diagnostic=True)
    print("PSE_FISCAL_CHAT_HTTP="+str(status))
    if status!=200: raise AssertionError("Unexpected chat response status")
    try: body=json.loads(raw.decode("utf-8"))
    except (ValueError,UnicodeError): raise AssertionError("Invalid chat JSON")
    reply=body.get("message") or body.get("reply") or ""
    if not isinstance(reply,str): raise AssertionError("Missing message string")
    diags=body.get("diagnostics") if isinstance(body.get("diagnostics"),dict) else {}
    events=diags.get("events") if isinstance(diags.get("events"),list) else []
    print("PSE_FISCAL_DIAG_EVENTS="+",".join(str(x.get("event","")) for x in events if isinstance(x,dict)))
    print("PSE_FISCAL_DIAG_LAST_RESULT="+str(next((x.get("result") for x in reversed(events) if isinstance(x,dict) and x.get("event") in ("llm_response","planner_failed","plan_validated")),None)))
    print("PSE_FISCAL_RESULT_STATUS="+str(body.get("status")))
    print("PSE_FISCAL_RESULT_CODE="+str(body.get("code")))
    safe_data=body.get("data")
    print("PSE_FISCAL_RESULT_DATA_TYPE="+str(safe_data.get("type") if isinstance(safe_data,dict) else type(safe_data).__name__))
    has_old=("2011" in reply or "pse-da-to-chuc-hoi-nghi-so-ket" in reply)
    has_exact=bool(re.search(r"21[.,]439[.,]803[.,]865",reply))
    source_good=bool(re.search(r"20261104|20261105|dinh.chinh.thong.tin.da.cong.bo",reply,re.I))
    print("PSE_FISCAL_NO_2011="+str(not has_old).lower())
    print("PSE_FISCAL_EXACT_9M_PROFIT="+str(has_exact).lower())
    print("PSE_FISCAL_CORRECTED_CITATION="+str(source_good).lower())
    print("PSE_FISCAL_RESPONSE_CHARS="+str(len(reply)))
    if has_old: raise AssertionError("Historical 2011 evidence leaked into financial answer")
    if not has_exact: raise AssertionError("Correct 9M pre-tax figure absent")
    if not source_good: raise AssertionError("Original correction citation absent")
finally:
    try:
        status,_=request("/wp-json/esc/v1/clear-chat-history?session_id="+session,
                         "POST",body={},timeout=25)
        cleaned=(status==200)
    except (HTTPError,URLError,TimeoutError,OSError):
        cleaned=False
    print("PSE_FISCAL_SYNTHETIC_HISTORY_CLEARED="+str(cleaned).lower())
    if not cleaned: raise AssertionError("Synthetic chat cleanup failed")
print("PSE_FISCAL_LIVE_QA=PASS data_and_citation NO_ASTRO_BUILD=TRUE")
