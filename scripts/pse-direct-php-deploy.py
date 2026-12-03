#!/usr/bin/env python3
"""Publish only the two reviewed PSE build bridge files via verified FTP TLS."""
import ftplib
import hashlib
import io
import os
from pathlib import Path
import ssl
from urllib.parse import urlsplit

raw = os.environ['ENV_FILE']
values = {}
for line in raw.splitlines():
    key, sep, value = line.partition('=')
    if sep and key.strip() in ('WC_URL', 'WC_URL_CLIENT'):
        values[key.strip()] = value.strip().strip('"\'').rstrip('/')
client = urlsplit(values.get('WC_URL_CLIENT', ''))
backend = urlsplit(values.get('WC_URL', ''))
if (client.scheme != 'https' or client.hostname != 'pse.vn' or backend.scheme != 'https'
        or not backend.hostname or client.hostname == backend.hostname or backend.path
        or backend.username or backend.password or backend.query or backend.fragment):
    raise RuntimeError('PSE backend/frontend deployment identity mismatch')
server = os.environ['FTP_SERVER']
ftpurl = urlsplit(server if '://' in server else 'ftps://' + server)
root = '/domains/' + backend.hostname + '/public_html/'
paths = ['wp-content/mu-plugins/pse-buildhub-direct.php', 'wp-content/plugins/github-trigger/vcs-build-trigger.php']
ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=30)
try:
    ftp.connect(ftpurl.hostname, ftpurl.port or 21)
    ftp.auth()
    ftp.login(os.environ['FTP_USERNAME'], os.environ['FTP_PASSWORD'])
    ftp.prot_p()
    ftp.cwd(root)
    if ftp.pwd().rstrip('/') != root.rstrip('/'):
        raise RuntimeError('PSE WordPress FTP target mismatch')
    for rel in paths:
        raw = (Path('php-source') / rel).read_bytes()
        expected = hashlib.sha256(raw).hexdigest()
        # Keep a private in-memory backup for rollback of a failed upload.
        old = io.BytesIO()
        existed = True
        try:
            ftp.retrbinary('RETR ' + rel, old.write)
        except ftplib.error_perm as error:
            if not str(error).startswith('550'):
                raise
            existed = False
        if existed and hashlib.sha256(old.getvalue()).hexdigest() == expected:
            print('PSE_PHP_FTPS=UNCHANGED path=' + rel)
            continue
        temp = rel + '.pse-upload-tmp'
        try:
            ftp.storbinary('STOR ' + temp, io.BytesIO(raw))
            actual = io.BytesIO()
            ftp.retrbinary('RETR ' + temp, actual.write)
            if hashlib.sha256(actual.getvalue()).hexdigest() != expected:
                raise RuntimeError('PSE temporary PHP upload checksum mismatch')
            ftp.rename(temp, rel)
            actual = io.BytesIO()
            ftp.retrbinary('RETR ' + rel, actual.write)
            if hashlib.sha256(actual.getvalue()).hexdigest() != expected:
                raise RuntimeError('PSE deployed PHP checksum mismatch')
        except Exception:
            if existed:
                ftp.storbinary('STOR ' + rel, io.BytesIO(old.getvalue()))
            raise
        print('PSE_PHP_FTPS=PASS path=' + rel + ' sha256=' + expected)
finally:
    try:
        ftp.quit()
    except Exception:
        ftp.close()
