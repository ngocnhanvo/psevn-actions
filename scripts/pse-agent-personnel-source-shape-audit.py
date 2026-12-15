#!/usr/bin/env python3
"""PSE personnel Page public REST shape audit: only structural flags, no raw content/credentials."""
import json, os, re
from urllib.parse import urlsplit, urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError,URLError
env={}
for line in os.environ.get("ENV_FILE","").splitlines():
    line=line.strip().removeprefix("export ").strip()
    if "=" not in line:continue
    key,val=line.split("=",1)
    if key=="WC_URL":env[key]=val.strip().strip("'\"")
base=urlsplit(env.get("WC_URL",""))
assert base.scheme=="https" and base.hostname in ("admin.pse.vn","admin-pse.webnvn.com")
assert base.port in (None,443) and base.path in ("","/") and not base.username and not base.password
def inspect_slug(slug):
    url=base.geturl().rstrip("/")+"/wp-json/wp/v2/pages?"+urlencode({"slug":slug,"per_page":3})
    req=Request(url,headers={"User-Agent":"PSE-Personnel-Source-Structure/1.0","Accept":"application/json"})
    try:
        with urlopen(req,timeout=30) as resp:
            code=resp.status
            body=resp.read(250000)
    except HTTPError as err:
        code=err.code
        body=err.read(3000)
    except (OSError,URLError):
        print("PSE_PERSONNEL_SOURCE_SHAPE="+json.dumps({"slug":slug,"http":"NETWORK_ERROR"}))
        return
    parsed=None
    try:parsed=json.loads(body.decode("utf-8"))
    except (ValueError,UnicodeError):pass
    pages=parsed if isinstance(parsed,list) else []
    page=pages[0] if pages else {}
    raw=str((page.get("content") or {}).get("rendered") or "") if isinstance(page,dict) else ""
    title=str((page.get("title") or {}).get("rendered") or "") if isinstance(page,dict) else ""
    table_layout=[]
    for table in re.findall(r"<table\b[^>]*>(.*?)</table\s*>",raw,re.I|re.S)[:4]:
        row_layout=[]
        for table_row in re.findall(r"<tr\b[^>]*>(.*?)</tr\s*>",table,re.I|re.S)[:18]:
            cells=re.findall(r"<(?:td|th)\b[^>]*>(.*?)</(?:td|th)\s*>",table_row,re.I|re.S)
            textcells=[re.sub(r"<[^>]*>"," ",cell) for cell in cells]
            rowtext=" ".join(textcells)
            row_layout.append({
                "cells":len(cells),
                "role_header":bool(re.search(r"chức\s*vụ|chức\s*danh",rowtext,re.I)),
                "director_role":bool(re.search(r"giám\s*đốc",rowtext,re.I)),
                "chair_role":bool(re.search(r"chủ\s*tịch",rowtext,re.I)),
                "person_name":any(name in rowtext for name in ("Trịnh Văn Chương","Nguyễn Cao Khải","Phạm Hoài Hương")),
                "cell_shapes":[{
                    "has_header":bool(re.search(r"chức\s*vụ",textcell,re.I)),
                    "has_person":any(name in textcell for name in ("Trịnh Văn Chương","Nguyễn Cao Khải","Phạm Hoài Hương")),
                    "has_role":bool(re.search(r"giám\s*đốc|chủ\s*tịch|trưởng\s*ban\s*kiểm\s*soát",textcell,re.I)),
                    "breaks":len(re.findall(r"<br\b",cell,re.I)),
                    "paragraphs":len(re.findall(r"<p\b",cell,re.I)),
                    "tags":re.findall(r"<([a-z][a-z0-9]*)\b",cell,re.I)[:12],
                } for cell,textcell in zip(cells,textcells)],

            })
        table_layout.append(row_layout)

    print("PSE_PERSONNEL_SOURCE_SHAPE="+json.dumps({
        "slug":slug,"http":code,"page_count":len(pages),
        "published":page.get("status")=="publish",
        "title_nonempty":bool(title.strip()),
        "rendered_bytes":len(raw.encode("utf-8")),
        "shortcode_count":len(re.findall(r"\[table\b",raw,re.I)),
        "html_table_count":len(re.findall(r"<table\b",raw,re.I)),
        "html_tr_count":len(re.findall(r"<tr\b",raw,re.I)),
        "html_div_count":len(re.findall(r"<div\b",raw,re.I)),
        "has_role_label":bool(re.search(r"chức\s*vụ|Chức\s*Vụ",raw,re.I)),
        "has_director_name":("Trịnh Văn Chương" in raw),
        "has_board_name":("Nguyễn Cao Khải" in raw),
        "has_supervisor_name":("Phạm Hoài Hương" in raw),
        "table_layout":table_layout,
        "private_text_logged":False,
    },ensure_ascii=False))
for slug in ("ban-giam-doc","hoi-dong-quan-tri","ban-kiem-soat"):
    inspect_slug(slug)
