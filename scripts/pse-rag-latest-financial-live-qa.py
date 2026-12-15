#!/usr/bin/env python3
"""Single synthetic LIVE PSE report-recency check, independent WP category oracle.

No CMS, source, index or build mutations. One disposable conversation; delete and
verify cleanup in finally. Print only booleans/HTTP/status, never keys, prompts,
answers, session IDs or unpublished CMS contents.
"""
import json
import os
import re
import uuid
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

env = {}
for line in os.environ.get("ENV_FILE", "").splitlines():
    line = line.strip().removeprefix("export ").strip()
    if "=" not in line:
        continue
    key, val = line.split("=", 1)
    if key in ("WC_URL", "WOO_KEY", "WOO_SECRET"):
        env[key] = val.strip().strip("'\"")
origin = urlsplit(env.get("WC_URL", ""))
assert (origin.scheme == "https" and origin.hostname in ("admin.pse.vn", "admin-pse.webnvn.com")
        and origin.port in (None, 443) and origin.path in ("", "/")
        and not any((origin.username, origin.password, origin.query, origin.fragment)))
assert env.get("WOO_KEY") and env.get("WOO_SECRET")
base = origin.geturl().rstrip("/")

def call(path, method="GET", payload=None, auth=False):
    assert path.startswith("/wp-json/")
    headers = {"Accept": "application/json", "User-Agent": "PSE-RAG-Latest-Financial-Live-QA/1.0"}
    if auth:
        headers["Authorization"] = "Bearer " + env["WOO_SECRET"]
        headers["X-ESC-Woo-Key"] = env["WOO_KEY"]
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = Request(base + path, headers=headers, data=data, method=method)
    try:
        with urlopen(req, timeout=65) as response:
            return response.status, response.read(180000)
    except HTTPError as err:
        return err.code, err.read(2000)

def get_json(path):
    status, body = call(path)
    assert status == 200, "WordPress oracle unavailable"
    return json.loads(body.decode("utf-8"))

# Category identity and post status are sourced from WordPress REST, not Agent.
category = get_json("/wp-json/wp/v2/categories?slug=bao-cao-tai-chinh&_fields=id,slug,parent")
assert len(category) == 1 and category[0]["slug"] == "bao-cao-tai-chinh"
posts = get_json("/wp-json/wp/v2/posts?" + urlencode({
    "categories": str(category[0]["id"]), "per_page": "100",
    "orderby": "date", "order": "desc", "_fields": "id,date,link,title,status,slug"
}))
assert isinstance(posts, list) and posts
oracle = {}
for post in posts:
    title = str((post.get("title") or {}).get("rendered") or "")
    link = urlsplit(str(post.get("link") or ""))
    if link.scheme != "https" or link.hostname not in ("pse.vn", "www.pse.vn",
             "admin.pse.vn", "admin-pse.webnvn.com"):
        continue
    if re.search(r"2026\.10\.19.*(?:Báo cáo tài chính|BCTC).*Q3/2026", title, re.I):
        oracle["primary"] = link.path.rstrip("/")
    if re.search(r"2026\.11\.05.*[Đđ]ính chính.*BCTC.*(?:3/2026|Q3/2026)", title, re.I):
        oracle["correction"] = link.path.rstrip("/")
assert oracle.get("primary") and oracle.get("correction"), "PSE published 2026 Q3 and correction oracle unavailable"
print("PSE_LATEST_FINANCIAL_ORACLE=PASS published_q3=1 published_correction=1")

session = str(uuid.uuid4())
failure = None
try:
    http, body = call("/wp-json/esc-agent/v1/chat", "POST",
                      {"sessionId": session, "message": "Báo cáo tài chính mới nhất"}, True)
    assert http == 200, "PSE Agent chat not HTTP 200"
    response = json.loads(body.decode("utf-8"))
    reply = str(response.get("message") or "")
    dtype = (response.get("data") or {}).get("type") if isinstance(response.get("data"), dict) else ""
    conditions = {
        "primary_q3_2026": oracle["primary"] in reply,
        "correction_same_period": oracle["correction"] in reply,
        "original_date": "19/10/2026" in reply,
        "legacy_2020_blocked": not bool(re.search(r"2020\.04\.15|quý\s*1\s*năm\s*2020", reply, re.I)),
        # On reception-provider failure the same source-verified chronology
        # is returned with the fail-closed navigation classification.
        "source_bound": dtype == "verified_published_chronology" or (
            dtype == "published_source_references"
            and " mới nhất PSE (theo " in reply
            and oracle["primary"] in reply
            and oracle["correction"] in reply
        ),
        "no_unsourced_figures": not bool(re.search(r"\d[\d.,]{5,}\s*(?:đồng|vnd)", reply, re.I)),
        "no_legacy_tenant": not bool(re.search(r"blue[\s-]?sea|xuongmunonbaohiem", reply, re.I)),
    }
    print("PSE_LATEST_FINANCIAL_CLASSIFICATION=" + json.dumps({
        "type": str(dtype)[:70], "status": str(response.get("status") or "")[:20],
        "verified_chronology_marker": " mới nhất PSE (theo " in reply,
    }, sort_keys=True))
    print("PSE_LATEST_FINANCIAL_LIVE_FLAGS=" + json.dumps(conditions, sort_keys=True))
    assert all(conditions.values()), "LIVE PSE latest finance chronology mismatch"
    print("PSE_LATEST_FINANCIAL_LIVE=PASS report=Q3_2026 correction=1 2020_rejected=1")
except Exception as err:
    failure = type(err).__name__
    print("PSE_LATEST_FINANCIAL_LIVE=FAIL category=" + failure)
finally:
    status, _ = call("/wp-json/esc/v1/clear-chat-history?session_id=" + session,
                     "POST", {}, True)
    read_status, read_body = call("/wp-json/esc/v1/chat-history?session_id=" + session, auth=True)
    cleared = status == 200 and read_status == 200 and json.loads(read_body.decode("utf-8")) == []
    print("PSE_LATEST_FINANCIAL_CLEANUP=" + ("PASS" if cleared else "FAIL") +
          " synthetic_session_only=1")
    if not cleared:
        raise SystemExit("Synthetic chat cleanup failed")
if failure:
    raise SystemExit(1)
