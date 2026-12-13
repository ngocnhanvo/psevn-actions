#!/usr/bin/env python3
"""One synthetic PSE founding-age chat. No private replies or credentials in logs."""
import json
import os
import re
import uuid
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError

values = {}
for line in os.environ.get("ENV_FILE", "").splitlines():
    line = line.strip().removeprefix("export ").strip()
    if "=" not in line:
        continue
    key, val = line.split("=", 1)
    if key in ("WC_URL", "WOO_KEY", "WOO_SECRET"):
        values[key] = val.strip().strip("'\"")
base = urlsplit(values.get("WC_URL", ""))
assert base.scheme == "https" and base.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
assert base.port in (None, 443) and base.path in ("", "/")
assert not base.username and not base.password and not base.query and not base.fragment
assert values.get("WOO_SECRET") and values.get("WOO_KEY")
origin = base.geturl().rstrip("/")
sid = str(uuid.uuid4())

def call(path, method="POST", data=None):
    headers = {
        "User-Agent": "PSE-Company-Age-Synthetic-QA",
        "Accept": "application/json",
        "Authorization": "Bearer " + values["WOO_SECRET"],
        "X-ESC-Woo-Key": values["WOO_KEY"]
    }
    raw = None
    if data is not None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = Request(origin + path, method=method, headers=headers, data=raw)
    try:
        with urlopen(req, timeout=65) as response:
            return response.status, response.read(150000)
    except HTTPError as error:
        return error.code, error.read(2000)

failed = []
try:
    status, body = call("/wp-json/esc-agent/v1/chat", data={
        "message": "PSE thành lập được bao nhiêu năm rồi?",
        "sessionId": sid
    })
    print("PSE_COMPANY_AGE_HTTP=" + str(status))
    if status != 200:
        failed.append("http_" + str(status))
    else:
        row = json.loads(body.decode("utf-8"))
        reply = str(row.get("message") or row.get("reply") or "")
        steps = row.get("data") or {}
        stages = [str(x.get("skill")) + ":" + str(x.get("action"))
                  for x in steps.values() if isinstance(x, dict)] if isinstance(steps, dict) else []
        flags = {
            "has_year_2008": "2008" in reply,
            "has_18_years": re.search(r"18\s+năm", reply) is not None,
            "generic_synthesis_error": "chưa thể tổng hợp" in reply.lower(),
            "legacy_tenant": re.search(r"blue[\\s-]?sea|mũ bảo hiểm|nón bảo hiểm", reply, re.I) is not None,
            "skill_names": stages
        }
        print("PSE_COMPANY_AGE_FLAGS=" + json.dumps(flags, ensure_ascii=False))
        if not flags["has_year_2008"] or not flags["has_18_years"] or flags["generic_synthesis_error"] or flags["legacy_tenant"]:
            failed.append("company_age_answer")
finally:
    clean_status, _ = call("/wp-json/esc/v1/clear-chat-history?session_id=" + sid, data={})
    print("PSE_COMPANY_AGE_CLEANUP_HTTP=" + str(clean_status))
    if clean_status != 200:
        failed.append("cleanup")

if failed:
    print("PSE_COMPANY_AGE_LIVE_QA=FAIL reasons=" + ",".join(failed))
    raise SystemExit(1)
print("PSE_COMPANY_AGE_LIVE_QA=PASS no_private_data_logged=PASS")
