#!/usr/bin/env python3
"""One synthetic PSE financial question over real WordPress SSE chat route.

Only prints PASS/FAIL, frame counts, boolean evidence checks and cleanup status.
No secrets, prompts, raw chat bodies, session IDs or customer records in output.
"""
from __future__ import annotations

import json
import os
import re
import uuid
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

conf={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line:continue
    k,v=line.split("=",1)
    if k in ("WC_URL","WOO_KEY","WOO_SECRET"):
        conf[k]=v.strip().strip("\"'")
wp=urlsplit(conf.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.port in (None,443) and wp.path in ("","/") and not wp.query and not wp.fragment
assert conf.get("WOO_KEY") and conf.get("WOO_SECRET")
base=wp.geturl().rstrip("/")
session=str(uuid.uuid4())
headers={
    "Authorization":"Bearer "+conf["WOO_SECRET"],
    "X-ESC-Woo-Key":conf["WOO_KEY"],
    "Accept":"text/event-stream",
    "Content-Type":"application/json",
    "User-Agent":"PSE-Financial-SSE-Synthetic-QA/1.0",
}
question="giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2026"
request=Request(base+"/wp-json/esc-agent/v1/chat-stream",method="POST",
                data=json.dumps({"message":question,"sessionId":session},ensure_ascii=False).encode("utf-8"),
                headers=headers)
reply=None
event_names=[]
failure=None
cleaned=False
try:
    with urlopen(request,timeout=105) as response:
        print("PSE_FINANCIAL_SSE_HTTP="+str(response.status))
        assert response.status==200
        assert "text/event-stream" in response.headers.get("Content-Type","")
        event=""
        data=""
        read_bytes=0
        for _ in range(500):
            raw=response.readline(24000)
            if not raw:break
            read_bytes+=len(raw)
            if read_bytes>350000: raise AssertionError("SSE output exceeds bounded limit")
            line=raw.decode("utf-8","replace").rstrip("\r\n")
            if line.startswith("event:"):
                event=line[6:].strip()
            elif line.startswith("data:"):
                data=line[5:].strip()
            elif line=="":
                if not event:
                    continue
                event_names.append(event)
                if event in ("done","error"):
                    try: obj=json.loads(data)
                    except ValueError:raise AssertionError("SSE final frame invalid")
                    if event=="error": raise AssertionError("SSE final frame is provider error")
                    reply=obj.get("reply")
                    break
                event=""
                data=""
    if not isinstance(reply,str):raise AssertionError("Missing SSE done frame")
    has_amount=bool(re.search(r"21[.,]439[.,]803[.,]865",reply))
    has_citation=bool(re.search(r"20261104|20261105|dinh.chinh.thong.tin.da.cong.bo",reply,re.I))
    no_2011=not bool(re.search(r"\b2011\b|pse-da-to-chuc-hoi-nghi-so-ket",reply,re.I))
    print("PSE_FINANCIAL_SSE_FRAMES="+str(len(event_names)))
    print("PSE_FINANCIAL_SSE_HAS_DONE="+str("done" in event_names).lower())
    print("PSE_FINANCIAL_SSE_EXACT_AMOUNT="+str(has_amount).lower())
    print("PSE_FINANCIAL_SSE_CORRECTED_SOURCE="+str(has_citation).lower())
    print("PSE_FINANCIAL_SSE_NO_2011="+str(no_2011).lower())
    if not all((has_amount,has_citation,no_2011)):
        raise AssertionError("SSE final answer does not match exact corrected fiscal evidence")
finally:
    clear=Request(base+"/wp-json/esc/v1/clear-chat-history?session_id="+session,
                  method="POST",data=b"{}",headers={**headers,"Accept":"application/json"})
    try:
        with urlopen(clear,timeout=30) as r:
            cleaned=r.status==200
    except HTTPError:
        cleaned=False
    print("PSE_FINANCIAL_SSE_HISTORY_CLEARED="+str(cleaned).lower())
    if not cleaned:
        raise AssertionError("SSE synthetic history not deleted")
print("PSE_FINANCIAL_SSE_LIVE_QA=PASS corrected_source_and_amount=TRUE")
