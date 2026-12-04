#!/usr/bin/env python3
"""Read-only performance and JSON-schema probe of paged WordPress product logs."""
import json
import os
from pathlib import Path
import statistics
import sys
import time
import urllib.request
from urllib.parse import urlsplit
phase=sys.argv[1] if len(sys.argv)==2 else ""
if phase not in ("before","after"):
    raise SystemExit("usage: pse-product-log-probe.py before|after")
origins=[]
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ")
    if line.startswith("WC_URL="):
        origins.append(line.split("=",1)[1].strip().strip(chr(39)+chr(34)))
if len(origins)!=1:
    raise SystemExit("PSE_PRODUCT_LOG_PROBE_INVALID_ORIGIN")
u=urlsplit(origins[0])
if (u.scheme!="https" or u.hostname!="admin.pse.vn" or u.port not in (None,443)
        or u.path not in ("","/") or u.query or u.fragment or u.username or u.password):
    raise SystemExit("PSE_PRODUCT_LOG_PROBE_INVALID_ORIGIN")
url="https://admin.pse.vn/wp-json/astro/v1/get-product-logs?limit=25"
samples=[]
counts=[]
for i in range(3):
    request=urllib.request.Request(url,headers={
        "Accept":"application/json","Cache-Control":"no-cache",
        "User-Agent":"PSE-Product-Log-Probe/1.0"})
    start=time.perf_counter()
    with urllib.request.urlopen(request,timeout=18) as response:
        if response.status!=200:
            raise RuntimeError("PSE_PRODUCT_LOG_PROBE_HTTP_ERROR")
        body=json.load(response)
        if (not isinstance(body,dict) or not isinstance(body.get("logs"),list)
            or not isinstance(body.get("total"),int) or body["total"]<0
            or not isinstance(body.get("snapshot"),str) or len(body["snapshot"])!=64
            or (body.get("next_cursor") is not None and not isinstance(body["next_cursor"],str))):
            raise RuntimeError("PSE_PRODUCT_LOG_PROBE_INVALID_PAGINATION")
    duration=round(time.perf_counter()-start,3)
    samples.append(duration)
    counts.append(len(body["logs"]))
    print(f"PSE_PRODUCT_LOG_PROBE phase={phase} sample={i+1} duration_s={duration} total={body['total']} records={len(body['logs'])}")
median=round(statistics.median(samples),3)
print(f"PSE_PRODUCT_LOG_PROBE phase={phase} p50_s={median} counts={counts}")
stored=Path("pse-product-log-probe-before.json")
if phase=="before":
    stored.write_text(json.dumps({"p50_s":median,"counts":counts})+"\n",encoding="utf-8")
elif stored.exists():
    old=json.loads(stored.read_text(encoding="utf-8"))
    print(f"PSE_PRODUCT_LOG_PROBE before_p50_s={old['p50_s']} after_p50_s={median} delta_s={round(median-old['p50_s'],3)} counts_before={old['counts']} counts_after={counts} caution=network_variance")
print("PSE_PRODUCT_LOG_PROBE=PASS")
