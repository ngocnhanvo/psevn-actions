#!/usr/bin/env python3
"""Read only the last *deployed revision token* via PSE staging FTP-TLS.

A 200-byte deployment provenance JSON is queried, not sitemap.xml. This avoids
public HTTP rewrites/caches when deciding if WP Save happened since build.
"""
import ftplib
import io
import json
import os
import re
from urllib.parse import urlparse
from pathlib import Path

TARGET = "pse-staging-build.json"



def read_approved_transition():
    """Read the explicitly approved one-time host pair from project config."""
    path = Path(__file__).resolve().parents[1] / "config" / "pse-domain-transition.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise RuntimeError("PSE domain migration requires approved configuration") from error
    if not isinstance(data, dict) or set(data) != {"from", "to"}:
        raise RuntimeError("Invalid PSE domain migration configuration")
    old, new = data["from"], data["to"]
    host = r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?"
    if not (isinstance(old, str) and isinstance(new, str)
            and re.fullmatch(host, old) and re.fullmatch(host, new)
            and old != new and ".." not in old and ".." not in new):
        raise RuntimeError("Invalid PSE domain migration host pair")
    return old, new


def previous_revision(metadata, source_branch, client_host, migration_from="", migration_to=""):
    """Use only provenance for this destination; migrate one explicitly approved host pair.

    The caller has already verified the signed PHP endpoint, exact domain-derived
    FTP directory and current WordPress frontend origin. A legacy marker is not
    proof that the new deployment is current, so never reuse its sitemap token.
    """
    if not isinstance(metadata, dict):
        raise RuntimeError("PSE deployed marker is not an object")
    if source_branch not in ("github", "master"):
        raise RuntimeError("Unexpected PSE deploy branch")
    permitted = ("github", "master") if source_branch == "master" else ("github",)
    if metadata.get("branch") not in permitted:
        raise RuntimeError("PSE deployed marker source mismatch")
    previous = metadata.get("sitemap_revision") or "missing"
    if previous not in ("missing", "legacy") and \
            re.fullmatch(r"[a-f0-9-]{36}", str(previous)) is None:
        raise RuntimeError("Invalid existing sitemap token")

    if metadata.get("target") == client_host:
        return previous

    # A domain change can copy the old deployment marker to the new webroot.
    # This exception is scoped to the exact owner-authorized old/new host pair
    # configured in the production workflow; arbitrary foreign markers still fail.
    if not (migration_from and migration_to and migration_from != migration_to
            and metadata.get("target") == migration_from
            and client_host == migration_to
            and re.fullmatch(r"[a-f0-9]{40}", str(metadata.get("commit", "")))):
        raise RuntimeError("PSE deployed marker host mismatch")
    print("PSE_DOMAIN_MIGRATION_MARKER=LEGACY_ACCEPTED; sitemap revision will be refreshed")
    return "missing"


def main():
    for key in ("FTP_SERVER", "FTP_USERNAME", "FTP_PASSWORD"):
        if not os.environ.get(key):
            raise RuntimeError("Missing PSE staging FTPS credential: " + key)
    address = os.environ["FTP_SERVER"]
    parts = urlparse(address if "://" in address else "ftps://" + address)
    if not parts.hostname:
        raise RuntimeError("Invalid FTPS hostname")
    client_host = os.environ["PSE_CLIENT_HOST"]
    target_dir = os.environ["ASTRO_FTP_TARGET"].rstrip("/")
    if target_dir != "/domains/" + client_host + "/public_html":
        raise RuntimeError("PSE target must match approved WordPress frontend")
    import ssl
    ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=25)
    try:
        ftp.connect(parts.hostname, parts.port or 21, timeout=25)
        ftp.auth()
        ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
        ftp.prot_p()
        ftp.cwd(target_dir)
        if ftp.pwd().rstrip("/") != target_dir:
            raise RuntimeError("PSE FTP PWD differs from exact approved target")
        buffer = io.BytesIO()
        try:
            ftp.retrbinary("RETR " + TARGET, buffer.write)
        except ftplib.error_perm as error:
            if not str(error).startswith("550"):
                raise
            # First deployment may legitimately lack provenance.
            previous = "missing"
        else:
            if buffer.tell() > 4096:
                raise RuntimeError("Unexpectedly large public deployment metadata")
            metadata = json.loads(buffer.getvalue())
            migration_from, migration_to = ("", "")
            if isinstance(metadata, dict) and metadata.get("target") != client_host:
                migration_from, migration_to = read_approved_transition()
            previous = previous_revision(
                metadata,
                os.environ.get("PSE_DEPLOY_SOURCE_BRANCH", "github"),
                client_host,
                migration_from,
                migration_to,
            )
        # UUID contains no credentials; never export file contents or XML.
        with open(os.environ["GITHUB_ENV"], "a", encoding="utf8") as output:
            output.write("PSE_PUBLISHED_SITEMAP_REVISION=" + str(previous) + "\n")
            # This project inherits the shared Astro SEO engine, which reads
            # the standard TEMPLATE_ variable; publish the same validated
            # revision to both names (never expose the token as an XML URL).
            output.write("TEMPLATE_PUBLISHED_SITEMAP_REVISION=" + str(previous) + "\n")
        print("PASS: verified published PSE sitemap revision marker using FTPS only; " +
              ("already deployed" if previous != "missing" else "legacy/initial deployment"))
    finally:
        try:
            ftp.quit()
        except ftplib.all_errors:
            pass


if __name__ == "__main__":
    main()
