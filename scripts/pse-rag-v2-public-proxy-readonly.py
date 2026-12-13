#!/usr/bin/env python3
"""READ ONLY: prove public Astro Agent proxy -> authorized WordPress backend via issued cookie.

No chat sends, no LLM tokens, no CMS or public write, no credentials.
"""
import http.cookiejar
import json
import ssl
import urllib.error
import urllib.request
from urllib.parse import urlsplit

origin="https://pse.vn"
cj=http.cookiejar.CookieJar()
opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
url=origin+"/api/agent/history"
def get():
    req=urllib.request.Request(url,headers={
       "Accept":"application/json","User-Agent":"PSE-RAG-v2-ReadOnly-Agent-Proxy/1.0"})
    try:
        with opener.open(req,timeout=20) as res:
            result=res.status
            body=res.read(50000)
            return result, json.loads(body.decode("utf-8","replace"))
    except urllib.error.HTTPError as e:
        return e.code, None

first,contents=get()
assert first==200 and contents==[], "First anonymous history request must be empty"
cookies=[c for c in cj if c.name=="pse_agent_session" and c.domain=="pse.vn"]
assert len(cookies)==1 and cookies[0].secure, "Secure server-generated cookie missing"
print("RG2_PROXY_COOKIE_ISSUED=PASS")
second,data=get()
print("RG2_PROXY_WORDPRESS_HISTORY_HTTP="+str(second))
if second==200 and isinstance(data,list):
    print("RG2_PROXY_UPSTREAM_AVAILABLE=true")
    print("RG2_PROXY_READONLY=PASS NO_CHAT=1 NO_CMS_WRITE=1")
elif second==503:
    print("RG2_PROXY_UPSTREAM_AVAILABLE=false")
    print("RG2_PROXY_READONLY=BLOCKED_BY_WP_BACKEND")
    raise RuntimeError("Public Astro proxy could not reach WordPress history backend")
else:
    raise RuntimeError("Unexpected authenticated history proxy status")
