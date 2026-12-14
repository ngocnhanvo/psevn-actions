#!/usr/bin/env python3
"""RG2-045: bounded anonymous public surface verification; NO CMS/LLM writes.

Does not print customer messages, response bodies, origin internals, credentials,
or query secrets. All probes use deliberately invalid/no authorization.
"""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

PSE="https://pse.vn"
WP="https://admin.pse.vn"
MALFORMED='{"message":"probe","locale":"../../not-valid"}'
LEAK=re.compile(
    r"(?i)(?:Traceback\s*\(|Fatal error|Warning:\s|Uncaught\s+"
    r"|(?:/home|/var/www|/srv/www)/[a-z0-9_/-]{8,}"
    r"|wp-config\.php|GEMINI_API_KEY|OPENAI_API_KEY|SQLSTATE"
    r"|Bearer\s+[a-z0-9_.-]{24,}|sk-(?=[A-Za-z0-9_-]{32,})(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{32,}"
    r"|stack\s*trace|\.pse-rag-index/(?:ready|search|facts|ocr)/)"
)

def probe(url, method="GET", data=None, headers=None):
    assert url.startswith((PSE+"/",WP+"/"))
    request=Request(url,method=method,data=data,headers={
        "User-Agent":"PSE-RAG-Public-Surface-Anonymous-Audit/1.0",
        "Accept":"application/json",
        **(headers or {}),
    })
    try:
        with urlopen(request, timeout=22) as response:
            status=response.status
            typ=response.headers.get("Content-Type","")
            cache=response.headers.get("Cache-Control","")
            body=response.read(12000)
    except HTTPError as error:
        status=error.code
        typ=error.headers.get("Content-Type","")
        cache=error.headers.get("Cache-Control","")
        body=error.read(12000)
    except (URLError,TimeoutError,OSError) as error:
        raise AssertionError("Public audit transport unavailable: "+type(error).__name__)
    # A public SPA can legitimately return a long 404/fallback HTML page.
    # Read only the first 12 KiB; protected JSON rejections are bounded separately.
    text=body.decode("utf-8","replace")
    leak=LEAK.search(text)
    if leak:
        # Classify and name the public surface, but NEVER log matched text.
        token=leak.group(0).lower()
        if token.startswith(("warning:","fatal error","uncaught","traceback","stack trace")):
            leak_class="runtime_error"
        elif "wp-config" in token:
            leak_class="config_file_reference"
        elif token.startswith(("/home/","/var/www","/srv/www")):
            leak_class="private_server_path"
        elif "pse-rag-index" in token:
            leak_class="private_index_path"
        elif token.startswith("sk-"):
            leak_class="sk_prefix_lookalike"
        elif token.startswith("bearer "):
            leak_class="bearer_token"
        elif "sqlstate" in token:
            leak_class="sql_error"
        elif "api_key" in token:
            leak_class="provider_key_identifier"
        else:
            leak_class="credential_or_sql_detail"
        surface=("public_astro" if url.startswith(PSE+"/") else "wordpress")
        resource=("private_index_probe" if "/.pse-rag-index/" in url
                  else "other_api")
        raise AssertionError("Potential public leak class="+leak_class+
                             " surface="+surface+" endpoint="+resource+
                             " status="+str(status)+
                             " mime="+typ.split(";",1)[0][:40])
    return status,typ,cache,text

# WordPress authenticated APIs must never return actual chat history, stream
# or trigger the model without a valid server-to-server Bearer credential.
guarded=(
    ("chat-history","GET","/wp-json/esc/v1/chat-history?session_id=00000000-0000-4000-8000-000000000001",None),
    ("clear-history","POST","/wp-json/esc/v1/clear-chat-history?session_id=00000000-0000-4000-8000-000000000001",b"{}"),
    ("chat","POST","/wp-json/esc-agent/v1/chat",b"{}"),
    ("chat-stream","POST","/wp-json/esc-agent/v1/chat-stream",b"{}"),
)
for label,method,path,data in guarded:
    status,typ,cache,body=probe(WP+path,method,data,
        {"Content-Type":"application/json"} if data is not None else None)
    assert status==401,(label,status)
    assert len(body)<4000,"Anonymous WordPress rejection must be small"
    print("RG2_045_WORDPRESS_ANON_"+label.upper().replace("-","_")+"=PASS http=401 leaked=0")

for label,origin in (("PUBLIC",PSE),("WORDPRESS",WP)):
    for artifact in ("ready.json","search-vi.json.gz"):
        status,typ,cache,body=probe(origin+"/.pse-rag-index/"+artifact)
        assert status in (401,403,404) or (
            status==200 and "text/html" in typ.lower()
            and '"document_index_version"' not in body and '"chunks"' not in body
        ),"Private immutable RAG index must not be exposed by public origin"
        print("RG2_045_PRIVATE_RAG_"+label+"_"+artifact.replace(".","_").replace("-","_")+
              "=PASS not_exposed=1")

# WordPress/PHP diagnostics must not be exposed to anonymous visitors.
# This probes only the login/public view; never performs authenticated writes.
status,typ,cache,body=probe(WP+"/wp-admin/tools.php?page=pse-rag")
assert "<h1>PSE RAG" not in body and "PDF đang cần OCR" not in body, (
    "Private RAG administrator diagnostics rendered to anonymous visitor")
print("RG2_045_PRIVATE_WP_DIAGNOSTICS=PASS anonymous_read=0")
for origin,label in ((WP,"WORDPRESS"),(PSE,"PUBLIC")):
    status,typ,cache,body=probe(origin+"/wp-content/debug.log")
    safe = status in (401,403,404) or (
        status==200 and "text/html" in typ.lower()
        and "PHP Fatal error" not in body
        and "PHP Warning" not in body
    )
    if not safe:
        # Never print response bodies. A 200 text/plain may be a real PHP
        # debug log, or a static hosting fallback: classify before declaring.
        mime=typ.split(";",1)[0].strip().lower()
        if not re.fullmatch(r"[a-z0-9.-]+/[a-z0-9.+-]+",mime):
            mime="unknown"
        raise AssertionError("Potential public diagnostic disclosure origin="+label+
                             " http="+str(status)+" mime="+mime+
                             " fatal_marker="+str("PHP Fatal error" in body).lower()+
                             " warning_marker="+str("PHP Warning" in body).lower())
    print("RG2_045_PUBLIC_DEBUG_LOG_"+label+"=PASS raw_log=0")

status,typ,cache,body=probe(PSE+"/api/agent/chat-stream","POST",
    MALFORMED.encode("utf-8"),{"Content-Type":"application/json"})
assert status==400 and "application/json" in typ.lower()
print("RG2_045_ASTRO_INVALID_LOCALE=PASS http=400 no_external_llm=1")
status,typ,cache,body=probe(PSE+"/api/agent/history")
assert status==200 and json.loads(body)==[],"Fresh anonymous browser cannot inherit other sessions"
assert "no-store" in cache.lower()
print("RG2_045_FRESH_HISTORY_ISOLATION=PASS http=200 turns=0 cache=no-store")
print("RG2_045_PUBLIC_SURFACE=PASS anonymous=1 private_index=0 protected_history=1 LLM_CALLS=0 CMS_WRITES=0")
