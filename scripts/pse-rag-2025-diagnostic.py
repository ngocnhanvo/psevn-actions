#!/usr/bin/env python3
"""Read-only PSE 2025 Q3 finance source/index audit + one synthetic chat with cleanup.

No credentials, customer sessions or raw model messages are logged.
"""
import ftplib
import gzip
import io
import json
import os
import re
import ssl
import uuid
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError

def read_env(text):
    result={}
    for line in text.splitlines():
        line=line.strip().removeprefix("export ")
        if "=" not in line:continue
        k,v=line.split("=",1)
        if k in ("WC_URL","WOO_KEY","WOO_SECRET"):result[k]=v.strip().strip("'\"")
    return result

cfg=read_env(os.environ.get("ENV_FILE",""))
wp=urlsplit(cfg.get("WC_URL",""))
assert wp.scheme=="https" and wp.hostname in ("admin.pse.vn","admin-pse.webnvn.com") and wp.path in ("","/") and wp.port in (None,443)
assert cfg.get("WOO_KEY") and cfg.get("WOO_SECRET")
base=wp.geturl().rstrip("/")
ftp_url=os.environ["FTP_SERVER"]
fp=urlsplit(ftp_url if "://" in ftp_url else "ftps://"+ftp_url)
assert fp.scheme in ("ftp","ftps") and fp.hostname and fp.port in (None,21)
root="/domains/"+wp.hostname+"/.pse-rag-index"

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=30) as ftp:
    ftp.connect(fp.hostname,fp.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    def pull(name):
        data=io.BytesIO()
        ftp.retrbinary("RETR "+root+"/"+name,data.write,blocksize=65536)
        return data.getvalue()
    ready=json.loads(pull("ready.json"))
    index=json.loads(gzip.decompress(pull("search-vi.json.gz")))
    rows=index.get("chunks",{})
    def is_2025_financial(r):
        title=str(r.get("title","")).lower()
        url=str(r.get("url","")).lower()
        return ("2025" in title or "2025" in url) and any(x in title+" "+url for x in ("quý 3","quy 3","q3","9 tháng","9 thang","bctc"))
    matching=[r for r in rows.values() if is_2025_financial(r)]
    documents=[r for r in matching if r.get("type")=="document"]
    print("PSE_2025_INDEX_VERSION="+str(ready.get("document_index_version")))
    print("PSE_2025_Q3_MATCHING_CHUNKS="+str(len(matching)))
    print("PSE_2025_Q3_PDF_CHUNKS="+str(sum(1 for r in documents if str(r.get("url","")).lower().endswith(".pdf"))))
    for r in matching[:10]:
        print("PSE_2025_SOURCE type="+str(r.get("type"))+
            " title_financial="+str(any(x in str(r.get("title","")).lower() for x in ("q3","quý 3","quy 3","bctc")))+
            " filename="+str(r.get("url","")).rsplit("/",1)[-1][:100]+
            " has_numeric="+str(bool(re.search(r"\\d{1,3}(?:[.,]\\d{3}){2,}",str(r.get("text",""))))))
    print("PSE_2025_INDEX_SCAN=PASS")

session=str(uuid.uuid4())
headers={
  "Authorization":"Bearer "+cfg["WOO_SECRET"],
  "X-ESC-Woo-Key":cfg["WOO_KEY"],
  "Content-Type":"application/json",
  "Accept":"application/json",
  "User-Agent":"PSE-Q3-2025-ReadOnly-Diagnostic/1.0",
  "X-ESC-Debug":"regression",
  "X-ESC-Run-Id":"pse-2025-fiscal",
  "X-ESC-Test-Case":"nine-month-pretax",
  "X-ESC-Test-Turn":"1",
}
question="giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2025"
cleaned=False
try:
    post=Request(base+"/wp-json/esc-agent/v1/chat",data=json.dumps(
       {"sessionId":session,"message":question},ensure_ascii=False).encode("utf-8"),
       headers=headers,method="POST")
    with urlopen(post,timeout=100) as res:
        status=res.status
        body=json.loads(res.read(100000))
    print("PSE_2025_CHAT_HTTP="+str(status))
    print("PSE_2025_CHAT_STATUS="+str(body.get("status")))
    print("PSE_2025_CHAT_CODE="+str(body.get("code")))
    message=body.get("message") or ""
    print("PSE_2025_CHAT_LENGTH="+str(len(message)))
    print("PSE_2025_CHAT_UNVERIFIED="+str("chưa có thông tin xác thực" in message).lower())
    print("PSE_2025_CHAT_SYNTHESIS_UNAVAILABLE="+str("chưa thể tổng hợp dữ liệu" in message).lower())
    print("PSE_2025_CHAT_PLANNER_UNAVAILABLE="+str("đang gặp sự cố khi xử lý" in message).lower())
    print("PSE_2025_CHAT_HAS_PDF="+str(".pdf" in message.lower()))
    print("PSE_2025_CHAT_HAS_FINANCIAL_NUMBER="+str(bool(re.search(r"\\d{1,3}(?:[.,]\\d{3}){2,}",message))))
    logs=body.get("diagnostics") or {}
    events=logs.get("events") or []
    print("PSE_2025_DIAG_EVENTS="+",".join(str(e.get("event")) for e in events if isinstance(e,dict)))
    for e in events:
        if not isinstance(e,dict) or e.get("event") not in ("llm_response","planner_failed","synthesis_failed","plan_validated","llm_candidate_skipped"):continue
        print("PSE_2025_DIAG event="+str(e.get("event"))+
             " stage="+str(e.get("stage",""))+" reason="+str(e.get("reason",""))+
             " error_type="+str(e.get("error_type",""))+
             " result="+str(e.get("result","")))
finally:
    h={k:v for k,v in headers.items() if not k.startswith("X-ESC-Debug") and k not in ("X-ESC-Run-Id","X-ESC-Test-Case","X-ESC-Test-Turn")}
    clear=Request(base+"/wp-json/esc/v1/clear-chat-history?session_id="+session,data=b"{}",headers=h,method="POST")
    try:
        with urlopen(clear,timeout=30) as r:cleaned=r.status==200
    except HTTPError:cleaned=False
    print("PSE_2025_SYNTHETIC_SESSION_CLEANED="+str(cleaned).lower())
    if not cleaned:raise RuntimeError("Synthetic audit session cleanup incomplete")
print("PSE_2025_READONLY_DIAGNOSTIC=PASS")
