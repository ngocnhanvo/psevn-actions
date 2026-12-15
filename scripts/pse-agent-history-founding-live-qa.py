#!/usr/bin/env python3
"""Bounded current PSE founding-answer QA; synthetic sessions only, no raw replies in logs."""
import argparse
import json
import os
import re
import uuid
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError

parser=argparse.ArgumentParser()
parser.add_argument("--audit-only",action="store_true")
parser.add_argument("--only-founding-date",action="store_true")
parser.add_argument("--only-identity",action="store_true")
parser.add_argument("--only-history-summary",action="store_true")
parser.add_argument("--only-history-followup",action="store_true")
parser.add_argument("--only-personnel-cross-topic",action="store_true")
args=parser.parse_args()
config={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line:continue
    k,v=line.split("=",1)
    if k in ("WC_URL","WOO_KEY","WOO_SECRET"):config[k]=v.strip().strip("'\"")
wp=urlsplit(config.get("WC_URL",""))
assert (wp.scheme=="https" and wp.hostname in ("admin-pse.webnvn.com","admin.pse.vn") and wp.port in (None,443)
        and wp.path in ("","/") and not wp.username and not wp.password
        and not wp.query and not wp.fragment)
assert config.get("WOO_KEY") and config.get("WOO_SECRET")
base=wp.geturl().rstrip("/")
def request(path,method="GET",payload=None,debug=False):
    h={"User-Agent":"PSE-Agent-History-Evidence-QA/1.0","Accept":"application/json",
       "Authorization":"Bearer "+config["WOO_SECRET"],"X-ESC-Woo-Key":config["WOO_KEY"]}
    if debug:
        h.update({
            "X-Esc-Debug":"regression",
            "X-Esc-Run-Id":"pse-mandatory-llm2-live",
            "X-Esc-Test-Case":"topic-switch",
            "X-Esc-Test-Turn":"1",
        })
    data=None
    if payload is not None:
        data=json.dumps(payload,ensure_ascii=False).encode("utf8")
        h["Content-Type"]="application/json"
    req=Request(base+path,data=data,headers=h,method=method)
    try:
        with urlopen(req,timeout=65) as resp:return resp.status,resp.read(140000)
    except HTTPError as err:return err.code,err.read(3000)

if args.only_personnel_cross_topic:
    # Real WordPress REST: a single new synthetic session with an explicit
    # topic switch, not three isolated prompts and not mocked LLM responses.
    session=str(uuid.uuid4())
    problems=[]
    checks={}
    model_stages=[]
    try:
        def ask(message):
            status,body=request("/wp-json/esc-agent/v1/chat","POST",
                                {"sessionId":session,"message":message},debug=True)
            if status!=200:
                problems.append("http_"+str(status))
                return "",None
            result=json.loads(body.decode("utf8"))
            if result.get("status")!="success":
                problems.append("agent_status_"+str(result.get("code","unknown")))
            events=(result.get("diagnostics") or {}).get("events") or []
            stages={str(item.get("stage") or "") for item in events
                if isinstance(item,dict) and item.get("event")=="llm_request"}
            model_stages.append(stages)
            return str(result.get("message") or ""),result.get("data")
        history,_=ask("Hãy tóm tắt quá trình hình thành và phát triển của PSE")
        checks["history_source"]=("07/08/2008" in history and "01/02/2011" in history)
        age,_=ask("VẬY đã hoạt động bao lâu rồi")
        checks["age_source"]=("01/09/2008" in age and bool(re.search(r"\b18\s+năm\b",age)))
        role,source=ask("bây giờ ai là tổng giám đốc")
        checks["no_product_fallback"]=not bool(re.search(
            r"các nhóm sản phẩm|doanh nghiệp:\s*\*?\*?pse\.vn|danh mục sản phẩm",role,re.I))
        checks["published_director"]=("Trịnh Văn Chương" in role and "Giám đốc" in role)
        checks["role_not_inferred"]=("chưa xác minh được" in role.lower() and "Tổng giám đốc" in role)
        checks["personnel_source"]=("/ban-giam-doc" in role)
        # Public WP chat wrappers may omit internal result.type metadata;
        # the user-visible exact published citation is the acceptance oracle.
        source_type_present=(isinstance(source,dict) and source.get("type")=="verified_published_personnel_fact")
        chair,_=ask("hiện nay ai là chủ tịch hội đồng quản trị PSE?")
        checks["board_source"]=("Nguyễn Cao Khải" in chair and "/hoi-dong-quan-tri" in chair)
        checks["both_models_all_four_turns"]=(len(model_stages)==4 and
            all("planner" in stages and "synthesis" in stages for stages in model_stages))
        if not all(checks.values()):problems.append("grounding_or_model2_mismatch")
        print("PSE_PERSONNEL_CROSS_TOPIC_LIVE_QA="+json.dumps({
            **checks,"internal_source_type_optional":source_type_present,
            "turns":4,"no_raw_conversation_logging":True
        },ensure_ascii=False))
    except (ValueError,UnicodeError) as exc:
        problems.append("parse_"+type(exc).__name__)
    finally:
        try:
            cleared,_=request("/wp-json/esc/v1/clear-chat-history?session_id="+session,"POST",{})
            if cleared!=200:problems.append("cleanup_"+str(cleared))
        except Exception as exc:
            problems.append("cleanup_"+type(exc).__name__)
    print("PSE_PERSONNEL_CROSS_TOPIC_RESULT="+("PASS" if not problems else "FAIL")+
          " failures="+",".join(problems))
    if problems and not args.audit_only:raise SystemExit(1)
    raise SystemExit(0)

if args.only_history_followup:
    session=str(uuid.uuid4())
    issues=[]
    try:
        def ask(message):
            status,body=request("/wp-json/esc-agent/v1/chat","POST",
                                {"sessionId":session,"message":message})
            if status!=200:
                issues.append("http_"+str(status))
                return ""
            return str(json.loads(body.decode("utf8")).get("message") or "")
        # Actual same anonymous WordPress session. No mock response/provider.
        history=ask("Hãy tóm tắt quá trình hình thành và phát triển của PSE")
        year_dates=all(marker in history for marker in (
            "07/08/2008","01/09/2008","22/12/2010","12/01/2011","30/01/2011","01/02/2011"))
        clipped=bool(re.search(r"(?:được thành|Hóa c|Phân|Thành phố)\.\s*(?:\n|$)",history,re.I))
        if not year_dates or clipped:issues.append("history_truncated_or_incomplete")
        age=ask("vậy là đã hoạt động bao nhiêu lâu")
        age_years=bool(re.search(r"\b18\s+năm\b",age))
        age_source=("01/09/2008" in age)
        age_missing=bool(re.search(r"chưa\s+thể\s+xác\s+minh|khoảng\s+năm\s+tính\s+từ\s+năm",age,re.I))
        if not age_years or not age_source or age_missing:issues.append("age_followup_not_grounded")
        # Maintain same subject/date in a third elliptical turn.
        again=ask("thế hiện nay đã được mấy năm rồi?")
        third_years=bool(re.search(r"\b18\s+năm\b",again)) and "01/09/2008" in again
        if not third_years:issues.append("third_turn_context_lost")
        print("PSE_HISTORY_THREE_TURN_LIVE_QA="+json.dumps({
            "chronology_all_six":year_dates,"history_clipped":clipped,
            "followup_18_years":age_years,"followup_start_01_09_2008":age_source,
            "third_turn_context":third_years,"history_chars":len(history),
            "followup_chars":len(age),"third_chars":len(again),
            "raw_text_logged":False},ensure_ascii=False))
    except (ValueError,UnicodeError) as exc:
        issues.append("parse_"+type(exc).__name__)
    finally:
        try:
            cleared,_=request("/wp-json/esc/v1/clear-chat-history?session_id="+session,"POST",{})
            if cleared!=200:issues.append("cleanup_"+str(cleared))
        except Exception as exc:
            issues.append("cleanup_"+type(exc).__name__)
    print("PSE_HISTORY_THREE_TURN_RESULT="+("PASS" if not issues else "FAIL")+
          " failed="+",".join(issues))
    if issues and not args.audit_only:raise SystemExit(1)
    raise SystemExit(0)

questions=[
    ("duration","pse thành lập bao lâu rồi"),
    ("founding_date","PSE được thành lập ngày nào?"),
]
if args.only_founding_date:questions=[item for item in questions if item[0]=="founding_date"]
if args.only_identity:questions=[("identity","PSE là viết tắt của tên công ty nào?")]
if args.only_history_summary:questions=[("history_summary","Hãy tóm tắt quá trình hình thành và phát triển của PSE")]
failures=[]
for label,question in questions:
    session=str(uuid.uuid4())
    try:
        code,body=request("/wp-json/esc-agent/v1/chat","POST",{"sessionId":session,"message":question})
        if code!=200:
            print("PSE_HISTORY_"+label.upper()+"_HTTP="+str(code))
            failures.append(label+":http")
            continue
        data=json.loads(body.decode("utf8"))
        reply=data.get("message") or ""
        source=data.get("data")
        raw=json.dumps(source,ensure_ascii=False,default=str) if source is not None else ""
        s=reply.casefold()
        founded=("2008" in s)
        age=bool(re.search(r"\b18\s*năm\b",s))
        date=bool(re.search(r"07\s*[/.-]\s*08\s*[/.-]\s*2008|ngày\s*0?7\s+tháng\s*0?8\s+năm\s+2008",s))
        bad=bool(re.search(r"blue\s*sea|về chúng tôi|không\s+(?:nêu|có|thể xác minh)|chưa\s+(?:nêu|xác minh|có)|không\s+tìm\s+thấy",s))
        old=bool(re.search(r"blue\s*sea|xuongmunonbaohiem",s+" "+raw,re.I))
        steps=list(source.values()) if isinstance(source,dict) else []
        actions=[str(x.get("skill",""))+":"+str(x.get("action",""))
                 for x in steps[:4] if isinstance(x,dict)]
        payload={"http":code,"chars":len(reply),"skills":actions,
                 "source_has_2008":("2008" in raw),
                 "source_has_exact_founding_date":("07/08/2008" in raw),
                 "source_has_milestone":("Thành lập công ty" in raw),
                 "reply_has_other_years":bool(re.search(r"(?:2007|2011|2009)",reply)),"has_2008":founded,"has_18_years":age,
                 "has_day_07_08_2008":date,"missing_or_retired_source":bad,"legacy_tenant":old}
        print("PSE_HISTORY_"+label.upper()+"_QA="+json.dumps(payload,ensure_ascii=False))
        if label=="identity":
            normalized="".join(c for c in __import__("unicodedata").normalize("NFKD",reply.casefold()) if not __import__("unicodedata").combining(c)).replace("đ","d")
            grounded=("cong ty co phan phan bon va hoa chat dau khi dong nam bo" in normalized)
            no_domain_identity=("doanh nghiep: pse.vn" not in normalized)
            print("PSE_COMPANY_IDENTITY_QA="+json.dumps({"http":code,"grounded_legal_name":grounded,"no_site_title_as_company":no_domain_identity,"legacy":old,"actions":actions},ensure_ascii=False))
            if bad or old or not grounded or not no_domain_identity:failures.append(label+":wrong_answer")
        elif label=="history_summary":
            # This must be an actual backend synthesis, not a mocked browser reply.
            malformed=bool(re.search(r"(?:khoảng|gần|hơn|xấp xỉ)\s+năm\b(?!\s*\d)|(?:tính\s+từ|từ)\s+năm\s*(?:[.!?]|$)",reply,re.I))
            chronology=("2008" in reply and "2011" in reply)
            print("PSE_HISTORY_SUMMARY_GUARD_QA="+json.dumps({
                "chronology_2008_2011":chronology,"has_missing_quantities":malformed,
                "reply_nonempty":bool(reply.strip()),"legacy":old
            },ensure_ascii=False))
            if bad or old or malformed or not chronology:failures.append(label+":ungrounded_or_malformed")
        elif bad or old or not (founded or age) or (label=="founding_date" and not date):
            failures.append(label+":ungrounded")
    except (ValueError,UnicodeError) as exc:
        print("PSE_HISTORY_"+label.upper()+"_PARSE_ERROR="+type(exc).__name__)
        failures.append(label+":invalid_json")
    finally:
        status,_=request("/wp-json/esc/v1/clear-chat-history?session_id="+session,"POST",{})
        if status!=200:failures.append(label+":cleanup_"+str(status))
print("PSE_AGENT_HISTORY_LIVE_QA="+("PASS" if not failures else "FAIL")+
      " audit_only="+str(args.audit_only).lower()+" failed="+",".join(failures))
if failures and not args.audit_only:raise SystemExit(1)
