#!/usr/bin/env python3
"""Unit-test the exact existing PSE FTPS release extension using an in-memory fake.
No networking, real FTP, secrets, or production access."""
import ast, hashlib, io, os, re, tempfile, types, pathlib, ftplib, ssl, urllib.request, urllib.error
from unittest.mock import patch
from pathlib import Path

text=Path("scripts/pse-agent-ftps-release.py").read_text()
ast.parse(text)
node=next(n for n in ast.parse(text).body if isinstance(n,ast.FunctionDef) and n.name=="admin_mcp_release")
source_code=compile(ast.Module(body=[node],type_ignores=[]),"<release-helper>","exec")
ROOT="/domains/admin.pse.vn/public_html"
class Fake:
    def __init__(self):
        self.files={}
        self.dirs={"/","/domains","/domains/admin.pse.vn",ROOT,ROOT+"/wp-content",ROOT+"/wp-content/plugins",ROOT+"/wp-content/mu-plugins"}
        self.cwdname=ROOT
        self.writes=0
    def _abs(self,path):
        return path if path.startswith("/") else self.cwdname.rstrip("/")+"/"+path
    def cwd(self,path):
        path=self._abs(path)
        if path not in self.dirs:raise ftplib.error_perm("550 Missing")
        self.cwdname=path
    def pwd(self):return self.cwdname
    def mlsd(self):
        start=self.cwdname.rstrip("/")+"/"
        return [(p[len(start):],{"type":"dir"}) for p in self.dirs if p.startswith(start) and p!=start and "/" not in p[len(start):]]+[(p[len(start):],{"type":"file"}) for p in self.files if p.startswith(start) and "/" not in p[len(start):]]
    def mkd(self,path):
        path=self._abs(path);assert path not in self.files and path not in self.dirs
        self.dirs.add(path);self.writes+=1
    def storbinary(self,cmd,stream):
        self.files[self._abs(cmd[5:])]=stream.read();self.writes+=1
    def rename(self,old,new):
        old=self._abs(old);new=self._abs(new);assert new not in self.files and new not in self.dirs
        if old in self.files:self.files[new]=self.files.pop(old)
        else:
            assert old in self.dirs
            for d in list(self.dirs):
                if d==old or d.startswith(old+"/"):self.dirs.remove(d);self.dirs.add(new+d[len(old):])
            for f in list(self.files):
                if f.startswith(old+"/"):self.files[new+f[len(old):]]=self.files.pop(f)
        self.writes+=1
    def delete(self,name):del self.files[self._abs(name)];self.writes+=1
    def rmd(self,name):
        path=self._abs(name);assert not any(x.startswith(path+"/") for x in self.files) and not any(x.startswith(path+"/") for x in self.dirs)
        self.dirs.remove(path);self.writes+=1
    def digest(self,name):return hashlib.sha256(self.files[self._abs(name)]).hexdigest()

class Response:
    def __init__(self,status,headers=None):self.status=status;self.headers=headers or {}
    def __enter__(self):return self
    def __exit__(self,*a):pass
class Opener:
    def __init__(self,fail=False):self.fail=fail
    def open(self,req,timeout):
        path=req.full_url
        if self.fail:return Response(200)
        if path.endswith("mcp-adapter-default-server"):return Response(404)
        if path.endswith("mcp-oauth-server"):return Response(401,{"WWW-Authenticate":"Bearer realm=fixture"})
        return Response(403)
with tempfile.TemporaryDirectory() as tmp:
    os.chdir(tmp)
    files=[Path("wp-content/mu-plugins/"+p) for p in ("pse-ai-admin-runtime.php","esc-ai-connector.php","esc-ai-oauth.php","esc-ai-admin-agent.php")]
    source=Path("source-php")
    for f in files:
        p=source/f;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(f.name.encode())
    payload={"mcp-adapter/mcp-adapter.php":b"plugin","mcp-adapter/sub/fixture.php":b"child","esc-ai-oauth/composer.json":b"composer","esc-ai-oauth/patch-chatgpt-cimd.py":b"patch","esc-ai-oauth/vendor/autoload.php":b"autoload"}
    payload.update({"mcp-adapter/sub/"+str(i)+".txt":str(i).encode() for i in range(40)})
    for name,body in payload.items():
        p=Path("validated-deps")/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(body)
        if name.startswith("esc-ai-oauth/") and "/vendor/" not in name:
            p=source/"wp-content/mu-plugins"/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(body)
    Path("validated-deps/SHA256SUMS").write_text("\n".join(hashlib.sha256(body).hexdigest()+"  "+name for name,body in payload.items())+"\n")
    def command(fake,deploy,fail=False,resume=None,audit=False,exact=False):
        ns={"Path":Path,"source":source,"files":files,"root":ROOT,"ftp":fake,"enter":fake.cwd,"digest":fake.digest,"args":types.SimpleNamespace(deploy=deploy,resume_admin_mcp_stage=resume,audit_admin_mcp_stage=audit,resume_admin_mcp_exact_only=exact),"wp":types.SimpleNamespace(hostname="admin.pse.vn"),"release_id":"fixture","io":io,"hashlib":hashlib,"re":re,"os":os,"ssl":ssl,"ftplib":ftplib,"ftp_url":types.SimpleNamespace(hostname="fixture",port=21)}
        exec(source_code,ns)
        with patch.object(urllib.request,"build_opener",return_value=Opener(fail)): ns["admin_mcp_release"]()
    f=Fake();command(f,False);assert f.writes==0
    command(f,True);assert all(ROOT+"/"+p.as_posix() in f.files for p in files)
    writes=f.writes;command(f,False);assert f.writes==writes
    f.files[ROOT+"/wp-content/mu-plugins/esc-ai-admin-agent.php"]=b"foreign content"
    writes=f.writes
    try:command(f,True);raise AssertionError("drift unexpectedly accepted")
    except RuntimeError:pass
    assert f.writes==writes
    g=Fake()
    try:command(g,True,fail=True);raise AssertionError("smoke failure unexpectedly accepted")
    except AssertionError:pass
    assert not g.files and not any(p.endswith("mcp-adapter") or p.endswith("esc-ai-oauth") for p in g.dirs)
    class Worker(Fake):
        shared=None
        opened=0
        def __init__(self,**kwargs):
            if Worker.shared is None:
                super().__init__()
                Worker.shared=self
            else:
                self.files=Worker.shared.files;self.dirs=Worker.shared.dirs;self.cwdname=ROOT;self.writes=0
            Worker.opened+=1
        def connect(self,*a):pass
        def auth(self):pass
        def login(self,*a):pass
        def prot_p(self):pass
        def quit(self):pass
        def close(self):pass
        def retrbinary(self,cmd,callback):callback(self.files[self._abs(cmd[5:])])
    h=Worker()
    private="/domains/admin.pse.vn/.pse-agent-rollback"
    stage=private+"/0123456789abcdef-admin-mcp"
    h.dirs.update([private,stage,stage+"/mcp-adapter"])
    h.files[stage+"/mcp-adapter/mcp-adapter.php"]=payload["mcp-adapter/mcp-adapter.php"]
    before=h.writes;command(h,False,audit=True);assert h.writes==before
    with patch.object(ftplib,"FTP_TLS",Worker),patch.dict(os.environ,{"FTP_USERNAME":"fixture-only","FTP_PASSWORD":"fixture-only"}):
        command(h,True,resume="0123456789abcdef-admin-mcp")
    assert Worker.opened>=4
    assert all(ROOT+"/"+p.as_posix() in h.files for p in files)
    assert stage not in h.dirs
    # Production audit found one exact installed tree; all remaining bytes are already staged.
    z=Fake()
    z.dirs.update([private,stage,stage+"/esc-ai-oauth",stage+"/esc-ai-oauth/vendor",ROOT+"/wp-content/plugins/mcp-adapter",ROOT+"/wp-content/plugins/mcp-adapter/sub"])
    for name,body in payload.items():
        dest=(ROOT+"/wp-content/plugins/" if name.startswith("mcp-adapter/") else stage+"/")+name
        z.files[dest]=body
    for rel in files:z.files[stage+"/"+rel.name]=(source/rel).read_bytes()
    with patch.object(z,"storbinary",side_effect=AssertionError("exact resume must never upload")):
        command(z,True,resume="0123456789abcdef-admin-mcp",exact=True)
    assert all(ROOT+"/"+p.as_posix() in z.files for p in files)
    print("PSE_ADMIN_MCP_FTPS_FIXTURE_PASS no production access")
