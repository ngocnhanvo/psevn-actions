#!/usr/bin/env python3
"""PSE RG2-033 live JSON/SSE multi-turn financial source acceptance.

Every session is random, synthetic, and cleared in finally; no CMS, post,
index, LLM setting or site file is edited. Never print question/answer bodies.
"""
import json
import os
import re
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line:
        continue
    key,value=line.split("=",1)
    if key in ("WC_URL","WOO_KEY","WOO_SECRET"):
        config[key]=value.strip().strip("\"'")
wp=urlsplit(config.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.port in (None,443) and wp.path in ("","/") and not wp.query and not wp.fragment
assert config.get("WOO_KEY") and config.get("WOO_SECRET")
base=wp.geturl().rstrip("/")
headers={"Authorization":"Bearer "+config["WOO_SECRET"],"X-ESC-Woo-Key":config["WOO_KEY"],
         "Content-Type":"application/json","User-Agent":"PSE-Fiscal-Followup-Synthetic-QA/1.0"}
original="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
corrected=re.compile(r"/wp-content/uploads/2026/11/20261104-[^)\s]+\.pdf")

def req(session,message,path,accept):
    data=json.dumps({"sessionId":session,"message":message},ensure_ascii=False).encode("utf-8")
    return Request(base+path,data=data,method="POST",headers={**headers,"Accept":accept})

def reply_json(session,message):
    with urlopen(req(session,message,"/wp-json/esc-agent/v1/chat","application/json"),timeout=120) as response:
        assert response.status==200
        data=json.loads(response.read(120000))
    result=data.get("message") or data.get("reply")
    assert isinstance(result,str) and len(result)<=2400,"No bounded JSON final message"
    return result

def reply_sse(session,message):
    final=None
    events=[]
    total=0
    with urlopen(req(session,message,"/wp-json/esc-agent/v1/chat-stream","text/event-stream"),timeout=120) as response:
        assert response.status==200 and "text/event-stream" in response.headers.get("Content-Type","")
        event=""
        data=""
        for _ in range(700):
            line=response.readline(24000)
            if not line:
                break
            total+=len(line)
            assert total<=400000,"SSE byte budget exceeded"
            line=line.decode("utf-8","replace").rstrip("\r\n")
            if line.startswith("event:"):
                event=line[6:].strip()
            elif line.startswith("data:"):
                data=line[5:].strip()
            elif line=="":
                if event:
                    events.append(event)
                    if event=="error":
                        raise AssertionError("SSE error event")
                    if event=="done":
                        packet=json.loads(data)
                        final=packet.get("reply") or packet.get("message")
                        break
                event=""
                data=""
    assert events.count("done")==1 and "error" not in events,"No unique SSE final event"
    assert isinstance(final,str) and len(final)<=2400,"No bounded SSE final message"
    return final

def cleared(session):
    request=Request(base+"/wp-json/esc/v1/clear-chat-history?session_id="+session,
                    method="POST",data=b"{}",headers={**headers,"Accept":"application/json"})
    try:
        with urlopen(request,timeout=35) as response:
            return response.status==200
    except (HTTPError,URLError,TimeoutError,OSError):
        return False

def check_2025(answer, transport):
    assert "21.766.639.761" in answer
    assert original in answer
    assert "21.439.803.865" not in answer,"Wrong year leaked into prior-year follow-up"
    print("RG2_033_"+transport+"_YEAR_2025=PASS source=original")

def check_2026(answer, transport):
    assert "21.439.803.865" in answer
    assert corrected.search(answer),"Corrected primary PDF is absent"
    assert "21.766.639.761" not in answer,"Wrong-year amount leaked"
    print("RG2_033_"+transport+"_YEAR_2026=PASS source=corrected")

# REAL WordPress single-session JSON chain: 2026 -> 2025 -> quarter-only
session=str(uuid.uuid4())
try:
    check_2026(reply_json(session,"Lợi nhuận trước thuế lũy kế 9 tháng đầu năm 2026 của PSE là bao nhiêu?"),"JSON_INITIAL")
    check_2025(reply_json(session,"còn năm 2025?"),"JSON_FOLLOW")
    quarter=reply_json(session,"quý đó?")
    assert "riêng quý III" in quarter and "lũy kế 9 tháng" in quarter
    assert "21.766.639.761" not in quarter and "21.439.803.865" not in quarter
    print("RG2_033_JSON_QUARTER_NO_YTD_SPILL=PASS")
finally:
    clean=cleared(session)
    print("RG2_033_JSON_SYNTHETIC_HISTORY_CLEARED="+str(clean).lower())
    assert clean, "JSON synthetic history cleanup failed"

# REAL SSE chain: 2025 -> explicit year correction 2026.
session=str(uuid.uuid4())
try:
    check_2025(reply_sse(session,"Lợi nhuận trước thuế lũy kế 9 tháng đầu năm 2025 của PSE là bao nhiêu?"),"SSE_INITIAL")
    check_2026(reply_sse(session,"ý tui là năm 2026, không phải 2025"),"SSE_YEAR_CORRECTION")
finally:
    clean=cleared(session)
    print("RG2_033_SSE_SYNTHETIC_HISTORY_CLEARED="+str(clean).lower())
    assert clean, "SSE synthetic history cleanup failed"

print("RG2_033_LIVE_CONTEXTUAL_FINANCE=PASS JSON_TURNS=3 SSE_TURNS=2 HISTORY_CLEARED=2 NO_ASTRO_BUILD=1 NO_CMS_WRITE=1")
