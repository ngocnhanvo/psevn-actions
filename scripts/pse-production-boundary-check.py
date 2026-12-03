#!/usr/bin/env python3
"""Static, non-deploying checks for the PSE-only WordPress->Astro pipeline."""
from pathlib import Path

root=Path(".")
workflow=(root/".github/workflows/pse-production-deploy.yml").read_text()
php=(root/"source-php/pse-unzip.php").read_text()
ready=(root/"source-php/pse-unzip-v2.ready").read_text().strip()
seo=(root/"source-astro/scripts/sync-seo-files.mjs").read_text()
client=(root/"scripts/pse-remote-unzip.py").read_text()
ftp=(root/"scripts/pse-ftps-upload.py").read_text()
revision=(root/"scripts/pse-published-sitemap-revision.py").read_text()

expected_workflow=[
    "workflow_dispatch:", "confirm_legacy_rollback:", "ROLLBACK_PSE",
    "github.repository == 'ngocnhanvo/psevn-actions'",
    "repository: ngocnhanvo/psevn-astro",
    "ref: master", "source/.cache", "cache: pnpm",
    "pnpm install --frozen-lockfile", "pnpm run build-git",
    "pse-remote-unzip.py verify", "pse-published-sitemap-revision.py",
    "pse-ftps-upload.py", "pse-remote-unzip.py unpack",
    "PSE_CLIENT_ORIGIN", "PSE_CLIENT_HOST",
    "PSE_DEPLOY_REQUEST_DOMAIN", "ASTRO_FTP_TARGET",
    "FTP_ASTRO_DIR",
    "pse-staging-build.json", ".template-sitemap-deploy-state.json",
]
for item in expected_workflow:
    assert item in workflow, "Missing inherited pipeline/tenant boundary: "+item
# Normal requests now use the authenticated outbound VPS worker. The old
# GitHub-hosted writer must be manual rollback only, never a second dispatcher.
assert "\n  repository_dispatch:" not in workflow, "Legacy normal writer must remain disabled"
assert "inputs.confirm_legacy_rollback == 'ROLLBACK_PSE'" in workflow
bridge=(root/"source-php/wp-content/mu-plugins/pse-buildhub-direct.php").read_text()
trigger=(root/"source-php/wp-content/plugins/github-trigger/vcs-build-trigger.php").read_text()
for token in ("sodium_crypto_sign_verify_detached", "pse_direct_claim_", "pse_direct_expire_request"):
    assert token in bridge, "Missing signed VPS queue guard: "+token
assert "pse_direct_is_ready()" in trigger and "pse_direct_build_finished" in trigger
assert "\n  issues:" not in workflow, "Issue-based deploy is forbidden"
assert workflow.count("workflow_dispatch:")==1, "Unexpected alternate manual route"
assert "ngocnhanvo/nghiencuukhoahoc-" not in workflow, "Wrong project repository"
for forbidden in ("PSE_ASTRO_UNZIP_SIGNING_KEY", "PSE_ASTRO_FTP_TARGET", "PSE_BUILD_ENABLED",
                  "PSE_ASTRO_DEPLOY_READY", "PSE_ASTRO_DEPLOY_TARGET"):
    assert forbidden not in workflow and forbidden not in php and forbidden not in client, (
        "Unnecessary newly introduced build key still present: " + forbidden)
assert "out.write('ASTRO_FTP_TARGET='+target" in workflow, "FTP target must derive from validated WC_URL_CLIENT"
# No website hostname belongs in reusable deployment source.
assert "webnvn.com" not in workflow, "Hardcoded hosting domain found in deploy workflow"

for token in ("VCS_GH_ACTIONS_TOKEN", "VCS_GH_REPO",
              "pse-staging-build.json","pse-astro.zip","X_ESC_DEPLOY_TIMESTAMP",
              "X_ESC_DEPLOY_SIGNATURE","hash_equals","ZipArchive","rollback",
              "WordPress deploy identity is not configured"):
    assert token.lower() in php.lower(), "Missing PSE signed deploy guard: "+token
assert all(token in php for token in ("defined('DB_NAME')", "defined('VCS_GH_OWNER')", "defined('VCS_GH_REPO')")), "Deploy identity must be explicitly configured in WordPress"
assert "DB_NAME === 'nghiencuukhoahoc_181026'" not in php, "Portable PHP cannot pin a cloned database name"
assert "VCS_GH_REPO !== 'psevn-actions'" not in php, "Portable PHP cannot pin a static Actions repository"
assert "webnvn.com" not in php, "A fixed website hostname remains in signed PHP deploy"
assert ready=="PSE_ASTRO_UNZIP_PROTOCOL=2"
for token in ("PSE_ASTRO_UNZIP_PROTOCOL=2","/pse-unzip.php","pse-staging-build.json",
              "SOURCE_REPO_PAT","sha256","SIGNED_UNZIP_SUCCESS"):
    assert token in client, "Signed activation port missing "+token
assert 'os.environ["SOURCE_REPO_PAT"]' in client, "Inherited PAT-based signature is required"
# The production workflow uses Python FTP_TLS, not the retained lftp utility.
# Check transport identity, certificate-chain verification, encrypted data
# channel, resume and final remote-size verification without weakening guards.
for token in ("ftplib.FTP_TLS(context=context", "ssl.create_default_context()",
              "context.minimum_version = ssl.TLSVersion.TLSv1_2", "ftp.prot_p()",
              "ftp.storbinary(", "rest=existing if existing else None",
              "remote_size(ftp, final_name)", "PSE_CLIENT_HOST", "pse-astro.zip"):
    assert token in ftp, "Missing authenticated Python FTPS safeguard: " + token
for forbidden in ("ssl.CERT_NONE", "check_hostname = False", "PROT C"):
    assert forbidden not in ftp, "Insecure Python FTPS setting: " + forbidden
assert "PSE_PUBLISHED_SITEMAP_REVISION" in revision, "Save-token optimization changed"
assert "FTP_TLS(context=ssl.create_default_context()" in revision, "Sitemap revision must use verified TLS"
assert "TEMPLATE_PUBLISHED_SITEMAP_REVISION" in revision, "Validated PSE FTP token must be forwarded to inherited Astro SEO key"
assert "TEMPLATE_PUBLISHED_SITEMAP_REVISION" in seo, "Shared Astro SEO Save-token is not connected"
assert ".template-sitemap-deploy-state.json" in seo, "Shared Astro SEO revision state path changed"
assert "process.env.WC_URL_CLIENT" in seo, "SEO frontend must be from site config"
assert "webnvn.com" not in seo, "Hardcoded website hostname remains in Astro SEO"
print("PSE_PRODUCTION_PIPELINE_STATIC=PASS")
print("PSE_RELEASE_GUARD=VPS_DIRECT_PLUS_EXPLICIT_LEGACY_ROLLBACK")
print("NO_BUILD_NO_FTP_NO_DISPATCH=PASS")

