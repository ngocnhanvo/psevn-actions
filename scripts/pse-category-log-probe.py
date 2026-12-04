#!/usr/bin/env python3
"""Read-only product-category-logs API sampling before/after a scoped PHP release."""
import json
import os
from pathlib import Path
import statistics
import sys
import time
import urllib.request
from urllib.parse import urlsplit

phase = sys.argv[1] if len(sys.argv) == 2 else ""
if phase not in ("before", "after"):
    raise SystemExit("Expected before|after")
origins = [line.strip().removeprefix("export ").split("=",1)[1].strip().strip("'\"")
    for line in os.environ.get("ENV_FILE","").splitlines()
    if line.strip().removeprefix("export ").startswith("WC_URL=")]
if len(origins)!=1:
    raise SystemExit("PSE_CATEGORY_PROBE_INVALID_ORIGIN")
u=urlsplit(origins[0])
if (u.scheme!="https" or u.hostname!="admin.pse.vn" or u.port not in (None,443)
        or u.path not in ("","/") or u.query or u.fragment or u.username or u.password):
    raise SystemExit("PSE_CATEGORY_PROBE_INVALID_ORIGIN")
url="https://admin.pse.vn/wp-json/astro/v1/get-product-category-logs"
samples=[]
for i in range(3):
    req=urllib.request.Request(url,headers={
        "Accept":"application/json","Cache-Control":"no-cache",
        "User-Agent":"PSE-Category-Log-Probe/1.0"})
    start=time.perf_counter()
    with urllib.request.urlopen(req,timeout=18) as resp:
        if resp.status!=200:
            raise RuntimeError("PSE_CATEGORY_PROBE_HTTP_ERROR")
        body=json.load(resp)
        if not isinstance(body,list):
            raise RuntimeError("PSE_CATEGORY_PROBE_INVALID_SCHEMA")
    seconds=round(time.perf_counter()-start,3)
    samples.append(seconds)
    print(f"PSE_CAT_LOG_PROBE phase={phase} sample={i+1} duration_s={seconds} records={len(body)}")
median=round(statistics.median(samples),3)
print(f"PSE_CAT_LOG_PROBE phase={phase} p50_s={median}")
previous=Path("pse-category-log-probe-before.json")
if phase=="before":
    previous.write_text(json.dumps({"p50_s":median})+"\n",encoding="utf-8")
elif previous.is_file():
    before=json.loads(previous.read_text(encoding="utf-8"))["p50_s"]
    print(f"PSE_CAT_LOG_PROBE before_p50_s={before} after_p50_s={median}"
          f" delta_s={round(median-before,3)} variance_possible=true")
print("PSE_CAT_LOG_PROBE=PASS")
