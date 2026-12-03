#!/usr/bin/env python3
"""One-time owner-approved dispatch into the EXISTING PSE production workflow.

Used only when WP's status endpoint retains a stale lock after its GitHub run
has verifiably completed. This script does not build or deploy independently.
"""
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

REPO = "ngocnhanvo/psevn-actions"
WORKFLOW = ".github/workflows/pse-production-deploy.yml"
EXPECTED_FAILED_RUN = 47092218100
OWNER_MESSAGE = "build(pse): approved one-time WordPress exception for domain migration"


def github(method, path, payload=None):
    token = os.environ.get("SOURCE_REPO_PAT", "")
    if len(token) < 20:
        raise RuntimeError("SOURCE_REPO_PAT is required for guarded production dispatch")
    headers = {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "PSE-Owner-Domain-Migration",
    }
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload, separators=(",", ":")).encode("utf8")
    req = Request("https://api.github.com/repos/" + REPO + path,
                  data=body, headers=headers, method=method)
    with urlopen(req, timeout=30) as response:
        if method == "POST":
            if response.status != 204:
                raise RuntimeError("Production dispatch did not return HTTP 204")
            return None
        if response.status != 200:
            raise RuntimeError("Unable to verify previous PSE production runs")
        return json.load(response)


def main():
    if (os.environ.get("GITHUB_REPOSITORY") != REPO
            or os.environ.get("GITHUB_REF") != "refs/heads/main"
            or os.environ.get("GITHUB_EVENT_NAME") != "push"
            or os.environ.get("PSE_OWNER_REQUEST_COMMIT") != OWNER_MESSAGE):
        raise RuntimeError("PSE domain migration requires exact owner request on main")
    transition = json.loads(
        (Path(__file__).resolve().parents[1] / "config" /
         "pse-domain-transition.json").read_text(encoding="utf8")
    )
    if not isinstance(transition, dict) or set(transition) != {"from", "to"}:
        raise RuntimeError("Invalid approved domain transition")
    new_host = transition["to"]
    if not isinstance(new_host, str) or not isinstance(transition["from"], str):
        raise RuntimeError("Migration hosts must be strings")
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]*[a-z0-9]", new_host):
        raise RuntimeError("Invalid new frontend host")
    if transition["from"] == new_host:
        raise RuntimeError("Previous and new frontend hosts must differ")
    values = {}
    for line in os.environ.get("ENV_FILE", "").splitlines():
        match = re.match(r"^\\s*(?:export\\s+)?([A-Za-z_][A-Za-z0-9_]*)\\s*=\\s*(.*?)\\s*$", line)
        if match:
            values[match.group(1)] = match.group(2).strip().strip("\\\"'")
    wp = urlsplit(values.get("WC_URL", ""))
    front = urlsplit(values.get("WC_URL_CLIENT", ""))
    for origin in (wp, front):
        if not (origin.scheme == "https" and origin.hostname and not origin.username
                and not origin.password and origin.port in (None, 443)
                and origin.path in ("", "/") and not origin.query and not origin.fragment):
            raise RuntimeError("Invalid PSE HTTPS origin in ENV_FILE")
    if front.hostname != new_host or front.hostname == wp.hostname:
        raise RuntimeError("Approved new host disagrees with WordPress frontend")

    previous = github("GET", "/actions/runs/" + str(EXPECTED_FAILED_RUN))
    if (previous.get("id") != EXPECTED_FAILED_RUN
            or previous.get("path") != WORKFLOW
            or previous.get("status") != "completed"
            or previous.get("conclusion") != "failure"):
        raise RuntimeError("Previous PSE run is not the expected confirmed failure")

    runs = github("GET", "/actions/runs?per_page=30&event=repository_dispatch").get("workflow_runs", [])
    current = [r for r in runs if r.get("path") == WORKFLOW]
    if not current or current[0].get("id") != EXPECTED_FAILED_RUN:
        raise RuntimeError("A newer production run exists: refuse duplicate dispatch")
    if any(r.get("status") != "completed" for r in current):
        raise RuntimeError("Another PSE production deployment is still running")

    github("POST", "/dispatches", {
        "event_type": "wp_trigger_build",
        "client_payload": {
            "site_domain": new_host,
            "triggered_by": "owner-approved-domain-migration",
            "force_build": True,
        },
    })
    print("PSE_DOMAIN_MIGRATION_DISPATCH_ACCEPTED=YES; existing production workflow only")


if __name__ == "__main__":
    main()
