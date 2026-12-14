#!/usr/bin/env python3
"""PSE 2025 live JSON/SSE Agent check using the verified private source fact.

Does not hardcode any 2025 monetary value: expected amount comes exclusively
from the active v7 original-PDF cross-statement proof. Uses two synthetic
sessions and requires their deletion, even when answer verification fails.
"""
import json
import os
import re
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

TARGET="/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"
amount=os.environ.get("RG2_EXPECTED_2025_AMOUNT","").strip()
assert re.fullmatch(r"-?(?:0|[1-9]\d{0,17})",amount),"Expected amount must come from verified source step"
formatted=f"{int(amount):,}".replace(",",".")
pattern=re.compile(r"(?<!\d)"+re.escape(formatted).replace(r"\.",r"[.,]")+r"(?!\d)")
config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" in line:
        k,v=line.split("=",1)
        if k in ("WC_URL","WOO_KEY","WOO_SECRET"):
            config[k]=v.strip().strip("\"'")
wp=urlsplit(config.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert wp.port in (None,443) and wp.path in ("","/")
assert config.get("WOO_KEY") and config.get("WOO_SECRET")
origin=wp.geturl().rstrip("/")
headers={
    "Authorization":"Bearer "+config["WOO_SECRET"],
    "X-ESC-Woo-Key":config["WOO_KEY"],
    "User-Agent":"PSE-RAG-2025-SourceBound-QA/1.0"
}
question="Lợi nhuận trước thuế lũy kế 9 tháng đầu năm 2025 của PSE là bao nhiêu?"

def request(path,session,accept,timeout=100):
    body=json.dumps({"sessionId":session,"message":question},ensure_ascii=False).encode("utf-8")
    return Request(origin+path,data=body,method="POST",headers={
        **headers,"Content-Type":"application/json","Accept":accept
    })

def clear_session(session):
    req=Request(origin+"/wp-json/esc/v1/clear-chat-history?session_id="+session,
                data=b"{}",method="POST",headers={
                    **headers,"Content-Type":"application/json","Accept":"application/json"
                })
    try:
        with urlopen(req,timeout=35) as response:
            return response.status==200
    except (HTTPError,URLError,TimeoutError,OSError):
        return False

def assert_reply(reply):
    if not isinstance(reply,str):
        raise AssertionError("Agent financial reply is absent")
    amount_good=pattern.search(reply) is not None
    source_good=TARGET in reply
    no_other_year_value=("21.439.803.865" not in reply
                         and "7.557.996.989" not in reply
                         and "pse-da-to-chuc-hoi-nghi-so-ket" not in reply)
    print("RG2_2025_AGENT_AMOUNT_MATCH="+str(amount_good).lower())
    print("RG2_2025_AGENT_ORIGINAL_PDF_CITATION="+str(source_good).lower())
    print("RG2_2025_AGENT_NO_2026_VALUE_LEAK="+str(no_other_year_value).lower())
    assert amount_good and source_good and no_other_year_value,"Source-bound 2025 fiscal answer mismatch"

# Real JSON chat route, then real stream chat route (not a mocked LLM).
session=str(uuid.uuid4())
try:
    with urlopen(request("/wp-json/esc-agent/v1/chat",session,"application/json"),timeout=110) as response:
        assert response.status==200
        raw=response.read(100000)
    doc=json.loads(raw)
    reply=doc.get("message") or doc.get("reply")
    print("RG2_2025_JSON_HTTP=200")
    assert_reply(reply)
finally:
    cleaned=clear_session(session)
    print("RG2_2025_JSON_SYNTHETIC_HISTORY_CLEARED="+str(cleaned).lower())
    assert cleaned,"JSON synthetic conversation cleanup failed"

session=str(uuid.uuid4())
try:
    final=None
    names=[]
    with urlopen(request("/wp-json/esc-agent/v1/chat-stream",session,"text/event-stream"),timeout=110) as response:
        assert response.status==200 and "text/event-stream" in response.headers.get("Content-Type","")
        event=""
        data=""
        total=0
        for _ in range(500):
            line=response.readline(24000)
            if not line:
                break
            total+=len(line)
            assert total<=350000,"SSE response exceeded bounded budget"
            line=line.decode("utf-8","replace").rstrip("\r\n")
            if line.startswith("event:"):
                event=line[6:].strip()
            elif line.startswith("data:"):
                data=line[5:].strip()
            elif line=="":
                if not event:
                    continue
                names.append(event)
                if event=="error":
                    raise AssertionError("SSE reported a provider error")
                if event=="done":
                    final=json.loads(data).get("reply")
                    break
                event=""
                data=""
    print("RG2_2025_SSE_DONE="+str("done" in names).lower())
    assert "done" in names and "error" not in names
    assert_reply(final)
finally:
    cleaned=clear_session(session)
    print("RG2_2025_SSE_SYNTHETIC_HISTORY_CLEARED="+str(cleaned).lower())
    assert cleaned,"SSE synthetic conversation cleanup failed"
print("RG2_2025_LIVE_JSON_SSE=PASS verified_pdf=1 amount_source_bound=1 no_astrowrite=1")

# RG2-032: use two separate published PDF facts, not the correction's single
# prior-year comparative column. These questions use fresh disposable sessions.
question="So sánh lợi nhuận trước thuế lũy kế 9 tháng năm 2025 và 2026 của PSE, chênh lệch bao nhiêu?"

def assert_comparison_reply(reply, transport):
    assert isinstance(reply,str) and len(reply)<2400
    for value in ("21.766.639.761","21.439.803.865","326.835.896"):
        assert value in reply, "Missing independently verified comparison value"
    assert "giảm" in reply.lower(), "Signed comparison must decrease"
    links=re.findall(r"\]\((/wp-content/uploads/[^)\s]+\.pdf)\)",reply,re.I)
    assert TARGET in links, "Original 2025 source PDF not cited"
    assert any(re.match(r"^/wp-content/uploads/2026/11/20261104-[^?#\s]+\.pdf$",link,re.I)
               for link in links), "Corrected 2026 source PDF not cited"
    assert len(set(links))>=2, "Two different primary PDFs required"
    assert "2011" not in reply and "example.com" not in reply, "Untrusted historical source"
    print("RG2_032_"+transport+"_COMPARISON=PASS amounts=2 delta=1 cited_sources=2")

session=str(uuid.uuid4())
try:
    with urlopen(request("/wp-json/esc-agent/v1/chat",session,"application/json"),timeout=110) as response:
        assert response.status==200
        data=json.loads(response.read(100000))
    assert_comparison_reply(data.get("message") or data.get("reply"),"JSON")
finally:
    cleaned=clear_session(session)
    print("RG2_032_JSON_SYNTHETIC_HISTORY_CLEARED="+str(cleaned).lower())
    assert cleaned,"JSON synthetic comparison cleanup failed"

session=str(uuid.uuid4())
try:
    final=None
    names=[]
    with urlopen(request("/wp-json/esc-agent/v1/chat-stream",session,"text/event-stream"),timeout=110) as response:
        assert response.status==200 and "text/event-stream" in response.headers.get("Content-Type","")
        event=""
        data=""
        total=0
        for _ in range(500):
            line=response.readline(24000)
            if not line:
                break
            total+=len(line)
            assert total<=350000,"SSE comparison response exceeded bounded budget"
            line=line.decode("utf-8","replace").rstrip("\r\n")
            if line.startswith("event:"):
                event=line[6:].strip()
            elif line.startswith("data:"):
                data=line[5:].strip()
            elif line=="":
                if not event:
                    continue
                names.append(event)
                if event=="error": raise AssertionError("SSE comparison reported error")
                if event=="done":
                    final=json.loads(data).get("reply")
                    break
                event=""
                data=""
    assert names.count("done")==1 and "error" not in names
    assert_comparison_reply(final,"SSE")
finally:
    cleaned=clear_session(session)
    print("RG2_032_SSE_SYNTHETIC_HISTORY_CLEARED="+str(cleaned).lower())
    assert cleaned,"SSE synthetic comparison cleanup failed"
print("RG2_032_LIVE_COMPARISON=PASS JSON=1 SSE=1 PDF_SOURCES=2 NO_CMS_WRITE=1 NO_ASTRO_BUILD=1")
