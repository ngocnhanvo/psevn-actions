#!/usr/bin/env python3
"""Guarded PSE Home Mini PHP release over verified FTP TLS (NO ASTRO BUILD).

All new/updated source is staged and all old bytes are backed up OUTSIDE
WordPress public_html. Never sync the whole WordPress tree or expose secrets.
"""
from __future__ import annotations
import argparse
import difflib
import ftplib
import hashlib
import io
import os
from pathlib import Path
import re
import ssl
from urllib.parse import urlsplit

FILES = (
    'pse-home-mini-activate.php',
    'pse-unzip.php',
    'wp-content/mu-plugins/pse-buildhub-direct.php',
    'wp-content/mu-plugins/pse-home-mini.php',
    'wp-content/plugins/github-trigger/vcs-hook.php',
)
HEADER_SLOGAN_FILES = ('wp-content/mu-plugins/pse-mobile-header-slogan.php',)
ADMIN_UI_FILES = (
    'wp-content/mu-plugins/pse-home-mini.php',
    'wp-content/plugins/github-trigger/vcs-build-trigger.php',
)
REQUIRED_EXISTING = {'pse-unzip.php', 'wp-content/mu-plugins/pse-buildhub-direct.php',
                     'wp-content/plugins/github-trigger/vcs-hook.php'}
MARKERS = {
    'pse-unzip.php': ('pse_unzip_mark', 'esc_unzip_response'),
    'wp-content/mu-plugins/pse-buildhub-direct.php': ('pse_direct_poll', 'pse_direct_queue'),
    'wp-content/plugins/github-trigger/vcs-hook.php': ('vcs_write_universal_log', 'vcs_log_wp_core_save'),
}
MAX_BYTES = 3000000

def digest(raw): return hashlib.sha256(raw).hexdigest()

def require_url(env, key):
    lines = re.findall(r'^\s*(?:export\s+)?'+re.escape(key)+r'\s*=\s*(.*?)\s*$', env, re.M)
    if len(lines) != 1: raise RuntimeError('PSE release missing or duplicate '+key)
    url = urlsplit(lines[0].strip().strip('"\''))
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.path not in ('','/') or url.query or url.fragment:
        raise RuntimeError('Invalid '+key+' origin')
    return url.hostname

def connect():
    server_raw = os.environ.get('FTP_SERVER','')
    server = urlsplit(server_raw if '://' in server_raw else 'ftps://' + server_raw)
    if (server.scheme not in ('ftp','ftps') or not server.hostname
            or server.port not in (None,21) or server.username or server.password
            or server.path not in ('','/') or server.query or server.fragment):
        raise RuntimeError('Invalid verified PSE FTPS host configuration')
    tls=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=25)
    tls.connect(server.hostname,server.port or 21)
    tls.login(os.environ['FTP_USERNAME'],os.environ['FTP_PASSWORD'])
    tls.prot_p()
    tls.voidcmd('TYPE I')
    return tls

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--check-only',action='store_true')
    parser.add_argument('--deploy',action='store_true')
    parser.add_argument('--scope',choices=('home-mini','admin-ui','header-slogan'),default='home-mini')
    args=parser.parse_args()
    if args.check_only == args.deploy: raise RuntimeError('Select one action')
    sha=os.environ.get('PSE_PHP_SOURCE_SHA','')
    if not re.fullmatch('[0-9a-f]{40}',sha): raise RuntimeError('Invalid pinned PSE PHP SHA')
    backend=require_url(os.environ['ENV_FILE'],'WC_URL')
    frontend=require_url(os.environ['ENV_FILE'],'WC_URL_CLIENT')
    if backend!='admin.pse.vn' or frontend!='pse.vn':
        raise RuntimeError('PSE Home Mini release destination mismatch')
    root='/domains/'+backend
    public=root+'/public_html'
    private=root+'/.pse-home-mini-release'
    stage=private+'/stage-'+sha[:16]
    backup=private+'/backup-'+sha[:16]
    data={}
    for rel in (ADMIN_UI_FILES if args.scope=='admin-ui' else HEADER_SLOGAN_FILES if args.scope=='header-slogan' else FILES):
        path=Path('php-source')/rel
        if not path.is_file() or path.stat().st_size<100 or path.stat().st_size>MAX_BYTES:
            raise RuntimeError('Missing or oversized approved PHP source: '+rel)
        data[rel]=path.read_bytes()
    ftp=connect()
    items=[]
    try:
        ftp.cwd(public)
        if ftp.pwd().rstrip('/')!=public:
            raise RuntimeError('PSE PHP FTP target mismatch')
        def exists(path):
            try: return ftp.size(path) is not None
            except ftplib.error_perm as err:
                if str(err).startswith('550'): return False
                raise
        def read(path):
            body=io.BytesIO()
            def receive(chunk):
                if body.tell()+len(chunk)>MAX_BYTES:
                    raise RuntimeError('Oversized FTP readback')
                body.write(chunk)
            ftp.retrbinary('RETR '+path,receive)
            return body.getvalue()
        def write(path,raw):
            ftp.storbinary('STOR '+path,io.BytesIO(raw),blocksize=262144)
            if digest(read(path))!=digest(raw):
                raise RuntimeError('FTP staged SHA readback failed')
        for rel,raw in data.items():
            destination=public+'/'+rel
            old=read(destination) if exists(destination) else None
            if old is None and (rel in REQUIRED_EXISTING or args.scope=='admin-ui'):
                raise RuntimeError('Existing PSE deploy file missing: '+rel)
            if old is not None:
                for token in MARKERS.get(rel,()):
                    if token.encode() not in old:
                        raise RuntimeError('Unknown existing PHP controller identity: '+rel)
                if (rel in REQUIRED_EXISTING or args.scope=='admin-ui') and difflib.SequenceMatcher(
                    None,old.splitlines(),raw.splitlines(),autojunk=False).ratio()<0.82:
                    raise RuntimeError('Unexpected PHP controller source drift: '+rel)
            items.append({'name':rel,'old':old,'new':raw,
                          'dest':destination,'stage':stage+'/'+rel.replace('/','__'),
                          'backup':backup+'/'+rel.replace('/','__'),
                          'changed':old!=raw,'moved':False,'activated':False})
        print('PSE_HOME_MINI_PHP_PREFLIGHT=PASS changed='+str(sum(i['changed'] for i in items)),
              'sha='+sha,flush=True)
        if args.check_only: return
        # Stage and back up EVERYTHING before any public activation.
        for path in (private,stage,backup):
            try: ftp.mkd(path)
            except ftplib.error_perm as exc:
                if not str(exc).startswith('550'):
                    raise
                if path in (stage,backup):
                    raise RuntimeError('Refusing reused private staging directory: '+path)
                ftp.cwd(path)
        for item in items:
            if not item['changed']:continue
            write(item['stage'],item['new'])
            if item['old'] is not None: write(item['backup'],item['old'])
        try:
            for item in items:
                if not item['changed']:continue
                if item['old'] is not None:
                    # No unlink window: atomic move of original to private backup staging.
                    # Kept another exact byte-for-byte persistent private copy above.
                    old_moved=item['backup']+'.before'
                    ftp.rename(item['dest'],old_moved)
                    item['moved']=old_moved
                ftp.rename(item['stage'],item['dest'])
                item['activated']=True
                if digest(read(item['dest']))!=digest(item['new']):
                    raise RuntimeError('PSE PHP final SHA mismatch: '+item['name'])
            print('PSE_HOME_MINI_PHP_DEPLOY=PASS files='+str(sum(i['changed'] for i in items)),
                  'sha='+sha,flush=True)
        except Exception:
            rollback_ok=True
            for item in reversed(items):
                if not item['changed']:continue
                try:
                    if item['activated'] and exists(item['dest']):
                        ftp.delete(item['dest'])
                    if item['moved']:
                        ftp.rename(item['moved'],item['dest'])
                    if item['old'] is not None and digest(read(item['dest']))!=digest(item['old']):
                        rollback_ok=False
                except Exception:
                    rollback_ok=False
            print('PSE_HOME_MINI_PHP_ROLLBACK='+('PASS' if rollback_ok else 'MANUAL_REVIEW'),flush=True)
            raise
    finally:
        try:ftp.quit()
        except Exception:ftp.close()

if __name__=='__main__':
    main()
