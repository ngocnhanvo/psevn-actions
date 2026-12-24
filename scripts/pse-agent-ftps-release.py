#!/usr/bin/env python3
"""PSE Agent-only FTPS preflight and guarded release. No Astro build, no CMS edits.

Release is opt-in with --deploy. Default --check-only makes no FTP mutations.
Only the six PHP files changed in the reviewed PSE Agent PR; never overwrite the other 48 live Agent files.
"""
from __future__ import annotations

import argparse
import ftplib
import hashlib
import difflib
import io
import os
import re
import secrets
import ssl
from pathlib import Path
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--deploy", action="store_true", help="Explicitly publish guarded Agent code")
mode.add_argument("--check-only", action="store_true", help="Read-only PSE FTPS identity/source audit")
parser.add_argument("--security-only", action="store_true", help="Release only security-hardened esc-agent.php")
parser.add_argument("--tenant-fix-only", action="store_true", help="Release only reviewed PSE CompanySkill and Agent tenant-isolation fixes")
parser.add_argument("--full-source-fix-only", action="store_true", help="Release only exact PSE tenant source cleanup files")
parser.add_argument("--contact-source-only", action="store_true", help="Release only published-PSE ContactSkill no inherited ACF")
parser.add_argument("--company-history-only", action="store_true", help="Release only verified PSE CompanySkill history ESC Table fix")
parser.add_argument("--llm-diagnostics-only", action="store_true", help="Publish only two reviewed LLM diagnostic PHP files")
parser.add_argument("--rag-only", action="store_true", help="Publish only PSE local RAG PHP files")
parser.add_argument("--managed-llm-only", action="store_true", help="Publish only PSE encrypted LLM admin manager files")
parser.add_argument("--tablepress-chunker-only", action="store_true", help="Publish only PSE KnowledgeChunker.php with FTPS rollback")
parser.add_argument("--tablepress-citations-only", action="store_true", help="Release only PSE TablePress citation resolver and KnowledgeSearchSkill")
parser.add_argument("--knowledge-audit-only", action="store_true", help="Publish only PSE admin read-only knowledge audit diagnostic")
parser.add_argument("--vi-locale-migration-only", action="store_true", help="Release only guarded PSE product_lang=vi one-time metadata migration")
parser.add_argument("--native-stream-only", action="store_true", help="Publish only PSE six-file native model streaming WordPress route")
parser.add_argument("--mandatory-llm2-only", action="store_true", help="Publish only PSE three-file mandatory response LLM code")
parser.add_argument("--admin-chat-audit-only", action="store_true", help="Publish five-file PSE admin chat model diagnostics and visibility")
parser.add_argument("--news-followup-only", action="store_true", help="Publish only six PSE article selection, verification and category files")
parser.add_argument("--admin-mcp-only", action="store_true", help="Install exact verified PSE admin and MCP trees; first-install or exact retry only")
parser.add_argument("--audit-admin-mcp-stage", action="store_true", help="Read only: inventory exact known PSE admin MCP private stage(s)")
parser.add_argument("--resume-admin-mcp-stage", help="Resume an independently audited exact private staging basename")
parser.add_argument("--resume-admin-mcp-exact-only", action="store_true", help="No stage uploads; require all audited remaining files byte-exact")
parser.add_argument("--public-settings-only", action="store_true", help="PSE scoped public prompt and branding release")
parser.add_argument("--spam-guard-only", action="store_true", help="PSE exact two-file pre-LLM spam guard release")
parser.add_argument("--response-gateway-only", action="store_true", help="PSE exact response gateway and provider budget release")
parser.add_argument("--conversation-menu-only", action="store_true", help="PSE exact ESC AI conversation submenu release")
args = parser.parse_args()
exact_scoped = args.public_settings_only or args.spam_guard_only or args.response_gateway_only or args.conversation_menu_only
assert not args.resume_admin_mcp_exact_only or args.resume_admin_mcp_stage
assert not (args.audit_admin_mcp_stage and args.resume_admin_mcp_stage)
assert not (args.audit_admin_mcp_stage or args.resume_admin_mcp_stage) or args.admin_mcp_only
assert not args.audit_admin_mcp_stage or args.check_only
assert not args.resume_admin_mcp_stage or (args.deploy and re.fullmatch('[a-f0-9]{16}-admin-mcp',args.resume_admin_mcp_stage))
public_old = {
    "wp-content/mu-plugins/esc-agent/src/Core/PsePublicPromptPolicy.php": None,
    "wp-content/mu-plugins/pse-public-chat-settings.php": None,
    "wp-content/mu-plugins/esc-agent/src/Core/Planner.php": "3cd60c02648d4cf3b752a066ce6ad6db4619857a",
    "wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php": "6a1df2a2f7d7bcee05faac4c532354e47a0ad456",
    "wp-content/mu-plugins/pse-ai-llm-manager.php": "b491c2d5ae35dbbe823d783a84c17d4d707dd02e",
    "wp-content/mu-plugins/esc-agent.php": "fc4c306b3e293f7884fd8b65aec072ee807f87c4",
}
public_new = {
    "wp-content/mu-plugins/esc-agent/src/Core/PsePublicPromptPolicy.php": "5bb8bf550c100ad5988eea921c86a0a4bdbc6288",
    "wp-content/mu-plugins/pse-public-chat-settings.php": "6f7a1f6419b7504af3c82983af5b89d87b39197a",
    "wp-content/mu-plugins/esc-agent/src/Core/Planner.php": "89ea2710eb2ca554c78f395d1aff0207fe8bacc6",
    "wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php": "50ff427463c989f07abe68648d9dd35c0de6ceca",
    "wp-content/mu-plugins/pse-ai-llm-manager.php": "ec72a56cdaa8c500367173248c3597223585d24c",
    "wp-content/mu-plugins/esc-agent.php": "ca059a99931c55913a528d697bb9c772fa3321b1",
}
if args.spam_guard_only:
    public_old = {
        "wp-content/mu-plugins/esc-agent/src/Core/PseSpamGuard.php": None,
        "wp-content/mu-plugins/esc-agent.php": "ca059a99931c55913a528d697bb9c772fa3321b1",
    }
    public_new = {
        "wp-content/mu-plugins/esc-agent/src/Core/PseSpamGuard.php": "c2e360c0afb50993963623e6ea223739aed15011",
        "wp-content/mu-plugins/esc-agent.php": "ab922fb5eca5fafe464f1f011782b1c98f95c7ed",
    }

if args.response_gateway_only:
    public_old = {
        "wp-content/mu-plugins/esc-agent/src/Core/PseAgentCostGuard.php": None,
        "wp-content/mu-plugins/esc-agent/src/Core/PseResponseGateway.php": None,
        "wp-content/mu-plugins/esc-agent/src/Core/LlmHealthStore.php": "49dd5d8266b511ade81247bf1b9d98d01049f089",
        "wp-content/mu-plugins/esc-agent/src/Core/LlmRouter.php": "77b2bcb13d230ef241fe942d8614a4fc7cf0b254",
        "wp-content/mu-plugins/esc-agent/src/Core/TelemetryPlanner.php": "d784398ffa2e78fc883fd7e0a87f347b8ac53a96",
        "wp-content/mu-plugins/esc-agent/src/Core/PseSpamGuard.php": "c2e360c0afb50993963623e6ea223739aed15011",
        "wp-content/mu-plugins/esc-agent/src/Core/ConversationAudit.php": "b23be976c591dc5851af13db921449f035f06aff",
        "wp-content/mu-plugins/esc-agent.php": "ab922fb5eca5fafe464f1f011782b1c98f95c7ed",
    }
    public_new = {
        "wp-content/mu-plugins/esc-agent/src/Core/PseAgentCostGuard.php": "6fbf1832d240b8781ed441c96c024afecc15215a",
        "wp-content/mu-plugins/esc-agent/src/Core/PseResponseGateway.php": "60625cbc7276232eec17b4014f48e1c0ef3ec09a",
        "wp-content/mu-plugins/esc-agent/src/Core/LlmHealthStore.php": "4ce36c0b841789c7e743b76c9d2f4f784069078e",
        "wp-content/mu-plugins/esc-agent/src/Core/LlmRouter.php": "b973d3defbb725cba9db66dae3501d09dbf4910f",
        "wp-content/mu-plugins/esc-agent/src/Core/TelemetryPlanner.php": "db30cb3fcdec145bfb94e89cdea9109fd87395c7",
        "wp-content/mu-plugins/esc-agent/src/Core/PseSpamGuard.php": "6d38811b1c5ed67c0a2bcc4031802066e680032e",
        "wp-content/mu-plugins/esc-agent/src/Core/ConversationAudit.php": "1195b9e7d382bb1e90214aaf34b6217f6e7c5ed0",
        "wp-content/mu-plugins/esc-agent.php": "58a8d8c8dd24134bb32c9055bcf1611dd3864935",
    }

if args.conversation_menu_only:
    public_old = {"wp-content/mu-plugins/esc-agent.php": "58a8d8c8dd24134bb32c9055bcf1611dd3864935"}
    public_new = {"wp-content/mu-plugins/esc-agent.php": "2217cc18e9799bbb31231d3c082ff758e9e1c030"}

def public_blob(raw: bytes) -> str:
    canonical = raw.replace(b"\r\n", b"\n")
    return hashlib.sha1(b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical).hexdigest()
def public_state_ok(rel: Path, live: bytes | None, candidate: bytes) -> bool:
    key=rel.as_posix()
    return (public_blob(candidate)==public_new[key] and
            (public_old[key] is None if live is None else public_blob(live) in (public_old[key],public_new[key])))


source = Path("source-php")
# Immutable allowlist from PSE PHP PR #5. Other live Agent files MUST remain untouched.
files = [
    Path("wp-content/mu-plugins/esc-agent.php"),
    Path("wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php"),
    Path("wp-content/mu-plugins/esc-agent/src/Core/KnowledgeAwarePlanner.php"),
    Path("wp-content/mu-plugins/esc-agent/src/Core/Planner.php"),
    Path("wp-content/mu-plugins/esc-agent/src/Skills/KnowledgeSearchSkill.php"),
    Path("wp-content/mu-plugins/esc-agent/src/Skills/ProductSkill.php"),
]
# The exact two deployed PSE files audited in the private snapshot are
# significantly different because they contain Blue Sea-specific LLM prompts.
# The reviewed PSE release deliberately replaces these. Permit this drift ONLY
# when the remote bytes still equal the immutable audited Git blob fingerprint.
# Never relax the guard for arbitrary hosting edits or any other Agent file.
audited_live_blobs = {
    # Audit ONLY: expected hashes from last PSE v6 production code baseline.
    # The preflight prints actual canonical remote blob; do not authorize
    # release unless independently confirmed and exact candidate pinned.
    "wp-content/mu-plugins/pse-agent-rag.php":
        "73af662ddcf19d05e4753d41d865630fc5bec518",
    "wp-content/mu-plugins/pse-agent-rag-documents.php":
        "c8a5df1da151127ea10fa29b1bcba6e7776d77ca",
    "wp-content/mu-plugins/esc-agent/src/Core/Planner.php":
        "7ae7274782c07a75a3994aba90f5126f13dd9bd8",
    "wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php":
        "3d3ed5f45e6f3ba86f499564ab74ec9ce3bce0d4",
    "wp-content/mu-plugins/esc-agent/src/Core/ProductConstructionKnowledgeResolver.php":
        "9042f17c70487937e77df22db1bc7b93df974dd3",
    # Existing live counterparts from the last verified production PHP source
    # (fad9d410) differ substantially from newly reviewed PSE-only policies.
    "wp-content/mu-plugins/esc-agent/src/Skills/CompanySkill.php":
        "870da847795a5d0c1e59cf6426ba1d786f520af1",
    "wp-content/mu-plugins/esc-agent/src/Skills/PolicySkill.php":
        "2effe295a633c3b9825463ebf04d927c154442e6",
    "wp-content/mu-plugins/esc-agent/src/Skills/ContactSkill.php":
        "3f66a1b2507aa9a7c852c34fde4483535371cb4f",
}


assert all(re.fullmatch(r"[0-9a-f]{40}", digest) for digest in audited_live_blobs.values()), "Invalid pinned Git blob SHA1"


def approved_audited_drift(rel: Path, live: bytes, candidate: bytes) -> bool:
    # Exact PSE administrator conversation upgrade: independent read-only FTPS
    # #49970552898 confirmed the live Git blob 94522d1... (pre-change PHP
    # master) and the reviewed new admin-only UI blob fc4c306.... Restrict the
    # <85% exception to this one file, these exact two blobs, and this existing
    # admin-chat guarded-release mode; do not change global drift protection.
    if args.admin_chat_audit_only and str(rel) == "wp-content/mu-plugins/esc-agent.php":
        def ui_blob(raw: bytes) -> str:
            data = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(data)).encode("ascii") + bytes([0]) + data
            ).hexdigest()
        return (
            ui_blob(live) == "94522d1f34805df77154132c25acd99c43879291"
            and ui_blob(candidate) == "fc4c306b3e293f7884fd8b65aec072ee807f87c4"
            and all(required in candidate for required in (
                b"wp_ajax_pse_agent_delete_conversations",
                b"pse-agent-conversation-detail",
                b"pse-agent-pagination",
                b"ConversationAudit::renderQuestionDiagnostics(",
            ))
        )
    # Exact PSE published-news prompt lineage: the live WordPress file is
    # identical to psevn-php@c501d8c (7fdec0...), confirmed by read-only
    # FTPS run #49676049739. Candidate 6a1df2... only adds the reviewed
    # mandatory-LLM2/source guards and the owner-requested numbered news CTA.
    # This exception is scoped to four-file news mode, one file, exact two
    # immutable Git blobs. Do not relax the 85% guard globally.
    if args.news_followup_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php":
        def git_blob(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
            ).hexdigest()
        return (
            git_blob(live) == "7fdec0a15c311ecca13465576b9e76fcfc440845"
            and git_blob(candidate) == "6a1df2a2f7d7bcee05faac4c532354e47a0ad456"
            and "BẮT BUỘC LLM PHẢN HỒI".encode("utf-8") in candidate
            and "Bạn muốn tôi tóm tắt bài số mấy?".encode("utf-8") in candidate
        )
    # ONE reviewed PSE LLM2 migration, never an arbitrary drift override.
    # Independent READ-ONLY production FTPS #49570184953 confirmed the
    # exact remote Agent.php Git blob 4ce69e8..., while PSE PHP master
    # d026398b with source-only CI #49568806481 has candidate 39aa90....
    # The global 85% rule remains unchanged for every other file/revision.
    if args.native_stream_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Core/Agent.php":
        def exact_blob(raw: bytes) -> str:
            data = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(data)).encode("ascii") + bytes([0]) + data
            ).hexdigest()
        return (
            exact_blob(live) == "4ce69e8c9fb5fb61b35d188a529cafcbb7909861"
            and exact_blob(candidate) == "39aa90fbb6eb1d0ac300396a286be00b1e6bcc15"
            and b"private function mandatorySecondModel(" in candidate
            and b"private function synthesizeVerifiedEvidence(" in candidate
            and b"'status'=>'error','code'=>'synthesis_failed'" in candidate
        )
    # PSE sticky-quota Router adds lazy selection and durable cooldown.
    # Only the exact old production source blob -> reviewed CI-passing source
    # blob may cross the 85% textual drift threshold (one-time release).
    # This is NOT a general override of the live drift/rollback guard.
    if args.managed_llm_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Core/LlmRouter.php":
        def router_blob(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
            ).hexdigest()
        return (
            router_blob(live) == "70496cff22b1586f5493b02825b415e30f4b39a0"
            and router_blob(candidate) == "77b2bcb13d230ef241fe942d8614a4fc7cf0b254"
            and b"public function nextCandidate(" in candidate
            and b"private function admitCandidate(" in candidate
        )
    # PSE TablePress RAG: the small shared reader expands from 89 to 104 lines.
    # FTPS read-only #49177994268 audited the exact old blob. Only this
    # exact baseline -> source-tested candidate may cross the 85% drift cap.
    if args.rag_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Data/TablePressData.php":
        def table_blob(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
            ).hexdigest()
        return (
            table_blob(live) == "5ec45eddbc4092fdc3e9ebf6de0b7bd334feed36"
            and table_blob(candidate) == "94c58b931be73018073d8fb4256726fa5bc6c2d0"
            and b"public static function getRows(" in candidate
            and b"private static function rowsFromData(" in candidate
        )
    # Exact baseline 73af662d independently read from production FTPS
    # (NO DEPLOY preflight #49177622858), candidate 9f942a86 from PHP master
    # with source-only CI #49177706565. No wildcard or general drift override.
    # Exact one-time audited upgrade of PSE's local RAG module: only the
    # verified production BM25 baseline may be replaced by this reviewed blob.
    # The 85% similarity rule remains unchanged for every other revision/file.
    if args.rag_only and str(rel) == "wp-content/mu-plugins/pse-agent-rag.php":
        def git_blob(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical).hexdigest()
        return (
            git_blob(live) == "73af662ddcf19d05e4753d41d865630fc5bec518"
            and git_blob(candidate) == "5b99206b72ae0a491c44a29efee5657fb6e539c9"
        )
    # PSE RAG v7: the PDF/Office document importer has expanded from 357
    # to 495 lines (0.812 similarity). Independent READ-ONLY FTPS audit
    # #49142230549 confirmed EXACT old remote source Git blob. Permit only
    # this single reviewed CI-passing new blob, no wildcard exceptions.
    if args.rag_only and str(rel) == "wp-content/mu-plugins/pse-agent-rag-documents.php":
        def doc_blob(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
            ).hexdigest()
        return (
            doc_blob(live) == "c8a5df1da151127ea10fa29b1bcba6e7776d77ca"
            and doc_blob(candidate) == "b11e1ad1686f88afb428b00a9b128aa2e96e8543"
            and b"public static function pdfTextQuality(" in candidate
            and b"private static function queueOcr(" in candidate
            and b"MAX_DOCUMENTS_PER_POST = 32" in candidate
            and b"hash_file('sha256'" in candidate
        )
    # One-time exact-baseline exception for PSE's administrator-only diagnostic,
    # deployed by run 49007496048; do not weaken general drift similarity guards.
    if args.knowledge_audit_only and str(rel) == "wp-content/mu-plugins/pse-agent-knowledge-audit.php":
        canonical = live.replace(b"\r\n", b"\n")
        git_blob = hashlib.sha1(
            b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
        ).hexdigest()
        if git_blob != "2030577804d7bdb0fe2dc78b815f82b0ba3b86cd":
            return False
        text = candidate.decode("utf-8", errors="strict")
        return (
            "current_user_can('manage_options')" in text
            and "add_submenu_page(null" in text
            and "get_option('tablepress_tables'" in text
            and "table_post" in text
            and "SELECT source_id" in text
            and all(s not in text for s in (
                "->insert(", "->update(", "->delete(", "->query(",
                "update_option(", "delete_option(", "rebuildAll(",
            ))
        )
    # Exact one-time lineage guard for PSE latest-news WordPress retrieval.
    # The old source is the previously deployed 150-line KnowledgeSearchSkill;
    # the new 216-line module is pinned to its reviewed Git blob. This exception
    # cannot authorize any other local/remote drift, file or future revision.
    if str(rel) == "wp-content/mu-plugins/esc-agent/src/Skills/KnowledgeSearchSkill.php":
        old_blob = "0f84223a757e27b2ec0b6da2a67425f98f8702fe"
        new_blob = "230257852b930a75de938cd417a07c0a2bcfea72"
        def blob_sha(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical).hexdigest()
        return blob_sha(live) == old_blob and blob_sha(candidate) == new_blob
    # Exact one-time PSE contact phone/shortcode hotfix. The current production
    # ContactSkill fingerprint was read in a no-write FTPS preflight. Permit only
    # that exact live baseline -> exact QA-reviewed Git blob transition.
    if args.contact_source_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Skills/ContactSkill.php":
        def contact_blob(raw: bytes) -> str:
            canonical = raw.replace(b"\r\n", b"\n")
            return hashlib.sha1(
                b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
            ).hexdigest()
        return (
            contact_blob(live) == "3f66a1b2507aa9a7c852c34fde4483535371cb4f"
            and contact_blob(candidate) == "062b2397bab9c781dce04a963cf4525362c3fe64"
            and b"'name' => 'lien-he'" in candidate
            and b"'post_type' => 'page'" in candidate
            and b"get_post_meta(" not in candidate
            and b"thong-tin-tieng-viet" not in candidate
        )

    expected = audited_live_blobs.get(str(rel))
    if expected is None:
        return False
    # The archived FTPS snapshot normalizes CRLF to LF before storing the
    # private Git blob. Compare that SAME canonical form; do not permit any
    # other text changes or waive the immutable baseline fingerprint.
    canonical = live.replace(b"\r\n", b"\n")
    git_blob = hashlib.sha1(
        b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
    ).hexdigest()
    if git_blob != expected:
        return False
    candidate_text = candidate.decode("utf-8").casefold()
    # The reviewed current PSE CompanySkill intentionally names the old
    # hostname ONLY inside its deny-regex. Reject that same string elsewhere.
    if "blue sea" in candidate_text:
        return False
    if "xuongmunonbaohiem" in candidate_text and not (
        str(rel).endswith("/CompanySkill.php") and "preg_match(" in candidate_text
    ):
        return False
    if str(rel).endswith("/ContactSkill.php"):
        return ("'name' => 'lien-he'" in candidate_text
                and "'post_type' => 'page'" in candidate_text
                and "get_post_meta(" not in candidate_text
                and "thong-tin-tieng-viet" not in candidate_text)
    if str(rel).endswith("/CompanySkill.php"):
        return ("qua-trinh-hinh-thanh-phat-trien" in candidate_text
                and "nganh-nghe-kinh-doanh" in candidate_text
                and "ve-chung-toi" not in candidate_text)
    if str(rel).endswith("/PolicySkill.php"):
        return ("quy-che-nha-phan-phoi" in candidate_text
                and "chinh-sach-doi-tra" not in candidate_text)
    if str(rel).endswith("/ProductConstructionKnowledgeResolver.php"):
        return "return null;" in candidate_text and "mu bao hiem" not in candidate_text
    if str(rel).endswith("/Planner.php"):
        return "không phụ thuộc trang đang mở" in candidate_text
    return "phạm vi chung pse" in candidate_text


assert len(files) == 6 and len(files) == len(set(files))
assert sum((args.security_only, args.tenant_fix_only, args.full_source_fix_only, args.contact_source_only, args.company_history_only, args.llm_diagnostics_only, args.rag_only, args.managed_llm_only, args.tablepress_chunker_only, args.tablepress_citations_only, args.knowledge_audit_only, args.native_stream_only, args.vi_locale_migration_only, args.mandatory_llm2_only, args.admin_chat_audit_only, args.news_followup_only, args.admin_mcp_only, args.public_settings_only, args.spam_guard_only, args.response_gateway_only, args.conversation_menu_only)) <= 1
if exact_scoped:
    files = [Path(p) for p in public_old]
elif args.news_followup_only:
    # Six-file public news choice: install WordPress source reader before the
    # Planner starts sending article_path. Reuse existing guarded FTPS release
    # with private backup, rollback, checksum and zero CMS/index writes.
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Skills/KnowledgeSearchSkill.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/KnowledgeAwarePlanner.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Context.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Skills/ProductSkill.php"),
    ]
elif args.admin_chat_audit_only:
    # Source of truth: existing WordPress Agent/chat DB with no Astro rebuild.
    # Load new class before Context/Logger and bootstrap last.
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Core/ConversationAudit.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Context.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/EscAgentLogger.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
        Path("wp-content/mu-plugins/esc-agent.php"),
    ]
elif args.mandatory_llm2_only:
    # Exactly the answer orchestration, safe RAG planner and stage-2 prompt.
    # No WordPress data/schema/index, unrelated plugins, or frontend builds.
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/KnowledgeAwarePlanner.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php"),
    ]
elif args.native_stream_only:
    # Dependency order: model decoders/transports/planner first, Agent next,
    # bootstrapping REST stream route last; no WordPress schema or CMS edits.
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProviderSseDecoder.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProviderSseTransport.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/TelemetryPlanner.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/KnowledgeAwarePlanner.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
        Path("wp-content/mu-plugins/esc-agent.php"),
    ]
elif args.knowledge_audit_only:
    files = [Path("wp-content/mu-plugins/pse-agent-knowledge-audit.php")]
elif args.vi_locale_migration_only:
    files = [Path("wp-content/mu-plugins/pse-rag-product-lang-vi-migration.php")]
elif args.tablepress_citations_only:
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Knowledge/KnowledgeCitationResolver.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Skills/KnowledgeSearchSkill.php"),
    ]
elif args.tablepress_chunker_only:
    files = [Path("wp-content/mu-plugins/esc-agent/src/Knowledge/KnowledgeChunker.php")]
elif args.rag_only:
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Data/TablePressData.php"),
        Path("wp-content/mu-plugins/pse-agent-rag.php"),
        Path("wp-content/mu-plugins/pse-agent-rag-documents.php"),
        Path("wp-content/mu-plugins/pse-agent-rag-finance.php"),
    ]
elif args.admin_mcp_only:
    # Dependencies are staged privately first; the native admin menu is activated last.
    files = [Path("wp-content/mu-plugins/" + p) for p in (
        "pse-ai-admin-runtime.php", "esc-ai-connector.php", "esc-ai-oauth.php", "esc-ai-admin-agent.php")]
elif args.managed_llm_only:
    # New MU plugins are installed before the LlmProviderConfig bridge.
    # This uses the SAME guarded FTPS / private rollback / hash readback contract.
    files = [
        Path("wp-content/mu-plugins/pse-ai-key-vault.php"),
        Path("wp-content/mu-plugins/pse-ai-llm-manager.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/LlmProviderConfig.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/TelemetryPlanner.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/LlmHealthStore.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/LlmRouter.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/OpenAICompatibleProviderClient.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProviderSseTransport.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/LlmTelemetry.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProviderSseDecoder.php"),
    ]
elif args.llm_diagnostics_only:
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/EscAgentLogger.php"),
    ]
elif args.company_history_only:
    files = [Path("wp-content/mu-plugins/esc-agent/src/Skills/CompanySkill.php")]
elif args.contact_source_only:
    files = [Path("wp-content/mu-plugins/esc-agent/src/Skills/ContactSkill.php")]
elif args.full_source_fix_only:
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Core/AgentSynthesisPrompt.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ContactIntentResolver.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/PricingIntentResolver.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProductConstructionKnowledgeResolver.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProductDiscoveryResolver.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/SkillRegistry.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Data/ProductMaterialExtractor.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Knowledge/ArticleKnowledgeRetriever.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Knowledge/KnowledgeIndex.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Knowledge/KnowledgeRetriever.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Skills/CompanySkill.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Skills/ContactSkill.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Skills/PaymentSkill.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Skills/PolicySkill.php"),
    ]
elif args.tenant_fix_only:
    files = [
        Path("wp-content/mu-plugins/esc-agent/src/Skills/CompanySkill.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/Agent.php"),
    ]
elif args.security_only:
    files = files[:1]
assert len(files) == len(set(files))
# Only these two newly introduced modules may be absent from production.
new_rag_files = {
    Path("wp-content/mu-plugins/pse-ai-key-vault.php"),
    Path("wp-content/mu-plugins/pse-ai-llm-manager.php"),
} if args.managed_llm_only else {
    Path("wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php"),
    Path("wp-content/mu-plugins/pse-agent-rag.php"),
    Path("wp-content/mu-plugins/pse-agent-rag-documents.php"),
    Path("wp-content/mu-plugins/pse-agent-rag-finance.php"),
} if args.rag_only else (
    {
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProviderSseDecoder.php"),
        Path("wp-content/mu-plugins/esc-agent/src/Core/ProviderSseTransport.php"),
    } if args.native_stream_only else
    {Path("wp-content/mu-plugins/esc-agent/src/Knowledge/KnowledgeCitationResolver.php")}
    if args.tablepress_citations_only else
    ({Path("wp-content/mu-plugins/pse-agent-knowledge-audit.php")}
     if args.knowledge_audit_only else set())
)
if args.admin_chat_audit_only:
    new_rag_files = {Path("wp-content/mu-plugins/esc-agent/src/Core/ConversationAudit.php")}
if args.vi_locale_migration_only:
    new_rag_files = {Path("wp-content/mu-plugins/pse-rag-product-lang-vi-migration.php")}
if exact_scoped:
    new_rag_files = {Path(p) for p,v in public_old.items() if v is None}
    assert all(public_blob((source / rel).read_bytes()) == public_new[rel.as_posix()] for rel in files), "Unpinned public candidate"
assert all((source / p).is_file() and (source / p).stat().st_size > 0 for p in files)


raw_host = os.environ.get("FTP_SERVER", "").strip()
if "://" not in raw_host:
    raw_host = "ftp://" + raw_host
ftp_url = urlsplit(raw_host)
assert ftp_url.scheme in ("ftp", "ftps") and ftp_url.hostname and ftp_url.port in (None, 21)
assert not any((ftp_url.username, ftp_url.password, ftp_url.path.strip("/"), ftp_url.query, ftp_url.fragment))
assert os.environ.get("FTP_USERNAME") and os.environ.get("FTP_PASSWORD")

wp_origins = []
for line in os.environ.get("ENV_FILE", "").splitlines():
    line = line.strip()
    if line.startswith("export "):
        line = line[7:].strip()
    if line.startswith("WC_URL="):
        wp_origins.append(line.split("=", 1)[1].strip().strip("\"'"))
assert len(wp_origins) == 1, "Expected exactly one WordPress origin"
wp = urlsplit(wp_origins[0])
assert (wp.scheme == "https" and wp.hostname in ("admin-pse.webnvn.com", "admin.pse.vn")
        and wp.port in (None, 443) and wp.path in ("", "/")
        and not wp.query and not wp.fragment and not wp.username and not wp.password), "Unexpected PSE production target"
root = f"/domains/{wp.hostname}/public_html"

ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=25)
release_id = secrets.token_hex(8)
changed = []

def enter(directory: str) -> None:
    ftp.cwd(directory)
    assert ftp.pwd().rstrip("/") == directory.rstrip("/"), "Remote directory identity mismatch"

def exists(name: str) -> bool:
    ftp.voidcmd("TYPE I")
    try:
        ftp.size(name)
        return True
    except ftplib.error_perm as exc:
        if str(exc).startswith("550"):
            return False
        raise

def digest(name: str) -> str:
    buffer = io.BytesIO()
    ftp.retrbinary("RETR " + name, buffer.write)
    return hashlib.sha256(buffer.getvalue()).hexdigest()

def remove_if_exists(name: str) -> None:
    if exists(name):
        ftp.delete(name)

def remote_bytes(name: str) -> bytes:
    buffer = io.BytesIO()
    ftp.retrbinary("RETR " + name, buffer.write)
    return buffer.getvalue()

def admin_mcp_release() -> None:
    """First install only or exact idempotent retry; no overwrites of diverged trees."""
    import json
    import urllib.request
    import urllib.error
    deps = Path("validated-deps")
    names = (
        ("mcp-adapter", root + "/wp-content/plugins/mcp-adapter"),
        ("esc-ai-oauth", root + "/wp-content/mu-plugins/esc-ai-oauth"),
    )
    assert (deps / "mcp-adapter/mcp-adapter.php").is_file()
    assert (deps / "esc-ai-oauth/vendor/autoload.php").is_file()
    for filename in ("composer.json", "patch-chatgpt-cimd.py"):
        assert (deps / "esc-ai-oauth" / filename).read_bytes() == (source / "wp-content/mu-plugins/esc-ai-oauth" / filename).read_bytes()
    expected_trees = {}
    manifest = {}
    for local_name, destination in names:
        local = deps / local_name
        assert local.is_dir() and not local.is_symlink()
        entries = {}
        for path in local.rglob("*"):
            assert not path.is_symlink()
            if path.is_dir():
                continue
            assert path.is_file()
            rel = path.relative_to(local).as_posix()
            assert all(part not in ("", ".", "..") and "\\n" not in part and "\\r" not in part for part in rel.split("/"))
            entries[rel] = hashlib.sha256(path.read_bytes()).hexdigest()
            manifest[local_name + "/" + rel] = entries[rel]
        assert entries
        expected_trees[destination] = (local, entries)
    declared = {}
    for line in (deps / "SHA256SUMS").read_text().splitlines():
        sha, path = line.split("  ",1)
        assert re.fullmatch("[a-f0-9]{64}",sha) and path not in declared
        declared[path] = sha
    assert manifest == declared, "Native accepted artifact manifest mismatch"

    def children(directory: str) -> dict[str,str]:
        enter(directory)
        out = {}
        for name, facts in ftp.mlsd():
            kind = facts.get("type")
            if kind in ("cdir","pdir") or name in (".",".."):
                continue
            assert "/" not in name and "\\n" not in name and "\\r" not in name, "Unexpected FTP entry"
            assert kind in ("file","dir"), "Refusing unknown or linked FTP entry"
            out[name] = kind
        return out

    def remote_kind(path: str):
        parent, name = path.rsplit("/",1)
        return children(parent).get(name)

    def remote_tree(path: str, prefix: str = "") -> dict[str,str]:
        # Readback sessions only; the single existing guarded session owns every write.
        def inventory(folder, sub=""):
            found=[]
            for name,kind in children(folder).items():
                if kind=="file":
                    found.append(sub+name)
                else:
                    found.extend(inventory(folder+"/"+name,sub+name+"/"))
            return found
        rels=inventory(path)
        if args.resume_admin_mcp_stage and len(rels)>=32 and isinstance(ftp,ftplib.FTP_TLS):
            from concurrent.futures import ThreadPoolExecutor
            def verify_chunk(chunk):
                worker=ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=25)
                answer={}
                try:
                    worker.connect(ftp_url.hostname,ftp_url.port or 21)
                    worker.auth()
                    worker.login(os.environ["FTP_USERNAME"],os.environ["FTP_PASSWORD"])
                    worker.prot_p()
                    worker.cwd(root)
                    assert worker.pwd().rstrip("/")==root.rstrip("/")
                    worker.cwd(path)
                    assert worker.pwd().rstrip("/")==path.rstrip("/")
                    for rel in chunk:
                        h=hashlib.sha256()
                        worker.retrbinary("RETR "+path+"/"+rel,h.update)
                        answer[prefix+rel]=h.hexdigest()
                    return answer
                finally:
                    try:worker.quit()
                    except Exception:worker.close()
            try:
                chunks=[rels[i::3] for i in range(3)]
                with ThreadPoolExecutor(max_workers=3) as executor:
                    out={}
                    for value in executor.map(verify_chunk,chunks):out.update(value)
                assert len(out)==len(rels)
                print("PSE_ADMIN_MCP_PARALLEL_READBACK=PASS files="+str(len(out)),flush=True)
                return out
            except Exception:
                # Some shared hosting accounts limit concurrent sessions. No
                # writes occurred; retain the known sequential TLS path.
                print("PSE_ADMIN_MCP_PARALLEL_READBACK_FALLBACK=1",flush=True)
        out={}
        prior=None
        for rel in sorted(rels,key=lambda p:(Path(p).parent.as_posix(),p)):
            directory,name=(path+"/"+rel).rsplit("/",1)
            if directory!=prior:
                enter(directory);prior=directory
            out[prefix+rel]=digest(name)
        return out

    def clear_tree(path: str) -> None:
        for name, kind in children(path).items():
            child = path + "/" + name
            if kind == "dir":
                clear_tree(child)
            else:
                enter(path)
                ftp.delete(name)
        parent, name = path.rsplit("/",1)
        enter(parent)
        ftp.rmd(name)

    private_root = f"/domains/{wp.hostname}/.pse-agent-rollback"
    domain_root = f"/domains/{wp.hostname}"
    # The exact stage is the only place partial files may be repaired. Target
    # trees must be absent or completely identical to the native QA artifact.
    if args.audit_admin_mcp_stage:
        for dest, (local, expected) in expected_trees.items():
            kind = remote_kind(dest)
            actual = remote_tree(dest) if kind == "dir" else {}
            print("PSE_ADMIN_MCP_TARGET_TREE name=" + local.name + " kind=" + str(kind) + " matched=" + str(sum(actual.get(p)==sha for p,sha in expected.items())) + " missing=" + str(sum(p not in actual for p in expected)) + " mismatched=" + str(sum(p in actual and actual[p]!=sha for p,sha in expected.items())) + " extra=" + str(len(set(actual)-set(expected))))
        for rel in files:
            dest=root+"/"+rel.as_posix();kind=remote_kind(dest)
            matched=False
            if kind=="file":
                enter(dest.rsplit("/",1)[0]);matched=digest(rel.name)==hashlib.sha256((source/rel).read_bytes()).hexdigest()
            print("PSE_ADMIN_MCP_TARGET_MU name="+rel.name+" kind="+str(kind)+" exact="+str(matched).lower())
        if remote_kind(private_root) != "dir":
            print("PSE_ADMIN_MCP_STAGE_COUNT=0");return
        stages=[name for name,kind in children(private_root).items() if kind=="dir" and re.fullmatch("[a-f0-9]{16}-admin-mcp",name)]
        print("PSE_ADMIN_MCP_STAGE_COUNT="+str(len(stages)))
        for name in stages:
            stage_path=private_root+"/"+name
            actual=remote_tree(stage_path)
            expected={}
            for dest,(local,entries) in expected_trees.items():
                expected.update({local.name+"/"+path:sha for path,sha in entries.items()})
            for rel in files:expected[rel.name]=hashlib.sha256((source/rel).read_bytes()).hexdigest()
            print("PSE_ADMIN_MCP_STAGE name="+name+" matched="+str(sum(actual.get(p)==sha for p,sha in expected.items()))+" missing="+str(sum(p not in actual for p in expected))+" mismatched="+str(sum(p in actual and actual[p]!=sha for p,sha in expected.items()))+" extra="+str(len(set(actual)-set(expected))))
        return

    missing_trees = []
    missing_files = []
    for destination, (local, expected) in expected_trees.items():
        kind = remote_kind(destination)
        if kind is None:
            missing_trees.append(destination)
        elif kind != "dir" or remote_tree(destination) != expected:
            raise RuntimeError("Existing PSE MCP/OAuth dependency differs; refusing overwrite")
    for rel in files:
        dest = root + "/" + rel.as_posix()
        kind = remote_kind(dest)
        expected = hashlib.sha256((source / rel).read_bytes()).hexdigest()
        if kind is None:
            missing_files.append(rel)
        else:
            enter(dest.rsplit("/",1)[0])
            if kind != "file" or digest(rel.name) != expected:
                raise RuntimeError("Existing PSE admin MCP file differs; refusing overwrite")
    print("PSE_ADMIN_MCP_PREFLIGHT=PASS missing_trees=" + str(len(missing_trees)) + " missing_mu=" + str(len(missing_files)),flush=True)
    if not args.deploy:
        return
    if not missing_trees and not missing_files:
        print("PSE_ADMIN_MCP_RELEASE=PASS already_exact=PASS writes=0")
        return

    if remote_kind(private_root) is None:
        enter(domain_root)
        ftp.mkd(".pse-agent-rollback")
    enter(private_root)
    stage_name=args.resume_admin_mcp_stage or (release_id + "-admin-mcp")
    stage=private_root+"/"+stage_name
    if args.resume_admin_mcp_stage:
        assert remote_kind(stage)=="dir", "Audited private stage missing"
        # Validate complete stage inventory against the known artifact before repairing anything.
        allowed={local.name+"/"+path for local,entries in expected_trees.values() for path in entries}
        allowed.update(rel.name for rel in files)
        actual_stage=remote_tree(stage)
        assert set(actual_stage)<=allowed, "Unknown private stage entry; refusing mutation"
        expected_dirs=set()
        for path in allowed:
            expected_dirs.update(str(p) for p in Path(path).parents if str(p)!=".")
        def assert_stage_dirs(directory,prefix=""):
            for name,kind in children(directory).items():
                if kind=="dir":
                    sub=prefix+name
                    assert sub in expected_dirs, "Unknown private stage directory; refusing mutation"
                    assert_stage_dirs(directory+"/"+name,sub+"/")
        assert_stage_dirs(stage)
        if args.resume_admin_mcp_exact_only:
            remaining={}
            for dest in missing_trees:
                local,entries=expected_trees[dest]
                remaining.update({local.name+"/"+path:sha for path,sha in entries.items()})
            remaining.update({rel.name:hashlib.sha256((source/rel).read_bytes()).hexdigest() for rel in missing_files})
            assert actual_stage==remaining, "Previously audited complete stage has changed; refuse all writes"
            print("PSE_ADMIN_MCP_EXACT_REMAINING_STAGE=PASS files="+str(len(remaining))+" uploads=0",flush=True)
    else:
        assert remote_kind(stage) is None
        enter(private_root);ftp.mkd(stage_name)
        actual_stage={}
    activated_trees = []
    activated_files = []
    try:
        for dest in missing_trees:
            local, expected = expected_trees[dest]
            stage_dir = stage + "/" + local.name
            existing={path[len(local.name)+1:]:sha for path,sha in actual_stage.items() if path.startswith(local.name+"/")}
            if existing==expected:
                print("PSE_ADMIN_MCP_RESUME_VERIFIED_TREE="+local.name,flush=True)
                continue
            stage_kind=remote_kind(stage_dir)
            if stage_kind is None:
                enter(stage);ftp.mkd(local.name)
            else:
                assert args.resume_admin_mcp_stage and stage_kind=="dir"
            dirs = {Path(rel).parent.as_posix() for rel in expected}
            all_dirs = set()
            for path in dirs:
                for parent in [Path(path), *Path(path).parents]:
                    if parent.as_posix() != ".":
                        all_dirs.add(parent.as_posix())
            for path in sorted(all_dirs, key=lambda p: (p.count("/"),p)):
                parent, name = (stage_dir + "/" + path).rsplit("/",1)
                full=stage_dir+"/"+path
                kind=remote_kind(full)
                if kind is None:
                    enter(parent);ftp.mkd(name)
                else:
                    assert args.resume_admin_mcp_stage and kind=="dir"
            previous_parent = None
            for rel in sorted(expected, key=lambda p: (Path(p).parent.as_posix(),p)):
                if actual_stage.get(local.name+"/"+rel)==expected[rel]:
                    continue
                parent, name = (stage_dir + "/" + rel).rsplit("/",1)
                if parent != previous_parent:
                    enter(parent)
                    previous_parent = parent
                ftp.storbinary("STOR " + name, io.BytesIO((local / rel).read_bytes()))
            # Full directory manifest verifies every staged byte exactly once.
            assert remote_tree(stage_dir) == expected, "PSE dependency stage hash mismatch"
        for rel in missing_files:
            expected_sha=hashlib.sha256((source/rel).read_bytes()).hexdigest()
            if actual_stage.get(rel.name)==expected_sha:continue
            enter(stage)
            ftp.storbinary("STOR " + rel.name, io.BytesIO((source / rel).read_bytes()))
            assert digest(rel.name) == expected_sha
        # Recheck all destination states immediately before activation; never replace.
        for dest in missing_trees:
            assert remote_kind(dest) is None
        for rel in missing_files:
            assert remote_kind(root + "/" + rel.as_posix()) is None
        for dest in missing_trees:
            local, expected = expected_trees[dest]
            assert remote_kind(dest) is None
            ftp.rename(stage + "/" + local.name, dest)
            activated_trees.append(dest)
            assert remote_tree(dest) == expected
        for rel in missing_files:
            dest = root + "/" + rel.as_posix()
            assert remote_kind(dest) is None
            ftp.rename(stage + "/" + rel.name, dest)
            activated_files.append(rel)
            enter(dest.rsplit("/",1)[0])
            assert digest(rel.name) == hashlib.sha256((source / rel).read_bytes()).hexdigest()
        # Fail-closed public route smoke before accepting activation; no model invocation or content write.
        origin = "https://" + wp.hostname
        body = json.dumps({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"PSE production route smoke","version":"1"}}}).encode()
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl): return None
        opener=urllib.request.build_opener(NoRedirect())
        def status(path: str, payload=None):
            req = urllib.request.Request(origin + path,data=payload,headers={"Content-Type":"application/json","Accept":"application/json","User-Agent":"PSE-guarded-release/1"})
            try:
                with opener.open(req,timeout=30) as r:return r.status,r.headers
            except urllib.error.HTTPError as e:return e.code,e.headers
        assert status("/wp-json/esc-ai-agent/v1/bootstrap")[0] in (401,403)
        assert status("/wp-json/mcp/esc-ai-content",body)[0] in (401,403)
        assert status("/wp-json/mcp/mcp-adapter-default-server",body)[0] == 404
        code,headers=status("/wp-json/mcp/mcp-oauth-server",body)
        assert code == 401 and "bearer" in headers.get("WWW-Authenticate","").lower()
        clear_tree(stage)
        print("PSE_ADMIN_MCP_RELEASE=PASS dependency_files=" + str(len(manifest)) + " mu_files=" + str(len(files)) + " scope_checks=PASS no_astro_build=PASS")
    except BaseException:
        rollback_ok = True
        for rel in reversed(activated_files):
            try:
                dest=root+"/"+rel.as_posix();enter(dest.rsplit("/",1)[0])
                assert digest(rel.name)==hashlib.sha256((source/rel).read_bytes()).hexdigest()
                ftp.delete(rel.name)
            except Exception:
                rollback_ok=False
        for dest in reversed(activated_trees):
            try:
                assert remote_tree(dest)==expected_trees[dest][1]
                clear_tree(dest)
            except Exception:
                rollback_ok=False
        try:
            clear_tree(stage)
        except Exception:
            rollback_ok=False
        print("PSE_ADMIN_MCP_ROLLBACK=" + ("PASS" if rollback_ok else "MANUAL_REVIEW_REQUIRED"))
        raise


try:
    ftp.connect(ftp_url.hostname, ftp_url.port or 21)
    ftp.auth()
    ftp.login(os.environ["FTP_USERNAME"], os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    enter(root)
    assert exists("wp-load.php"), "PSE WordPress root not recognized"
    enter(root + "/wp-content/mu-plugins")
    assert exists("esc-agent.php"), "Existing PSE Agent not found; abort before creating anything"
    enter(root + "/wp-content/mu-plugins/esc-agent/src")
    enter(root)
    print("PSE_AGENT_FTPS tls=PASS identity=PASS source_files=" + str(len(files)))

    if args.admin_mcp_only:
        admin_mcp_release()
        raise SystemExit(0)

    if exact_scoped:
        # Read-only exact predecessor proof. No sensitive content printed.
        for rel in files:
            enter(root + "/" + str(rel.parent))
            live=remote_bytes(rel.name) if exists(rel.name) else None
            candidate=(source / rel).read_bytes()
            accepted=public_state_ok(rel, live, candidate)
            print("PSE_PUBLIC_PREDECESSOR file="+str(rel)+" live="+(public_blob(live) if live is not None else "ABSENT")+" accepted="+str(accepted))
            if args.deploy and not accepted:
                raise RuntimeError("Unreviewed public settings predecessor")
    # Check all candidate paths before any mutation; fail closed on live drift.
    if args.deploy:
        for rel in files:
            enter(root + "/" + str(rel.parent))
            if exact_scoped:
                live=remote_bytes(rel.name) if exists(rel.name) else None
                assert public_state_ok(rel, live, (source / rel).read_bytes()), "Public predecessor changed"
                continue
            if not exists(rel.name):
                if rel in new_rag_files:
                    continue
                raise RuntimeError("Reviewed Agent file missing remotely")
            before = remote_bytes(rel.name).replace(b"\r\n", b"\n").splitlines()
            candidate = (source / rel).read_bytes().replace(b"\r\n", b"\n").splitlines()
            similarity = difflib.SequenceMatcher(None, before, candidate, autojunk=False).ratio()
            if similarity < 0.85 and not approved_audited_drift(rel, remote_bytes(rel.name), (source / rel).read_bytes()):
                raise RuntimeError("Unreviewed Agent drift; abort before all FTP writes")
        # Backups must not become downloadable .backup files inside public_html.
        # A backup stored in mu-plugins/ itself as PHP would auto-load, so keep it
        # outside the webroot, under the verified PSE account's domain directory.
        private_root = f"/domains/{wp.hostname}/.pse-agent-rollback"
        try:
            enter(private_root)
        except ftplib.error_perm:
            ftp.mkd(private_root)
            enter(private_root)
        enter(root)
    else:
        private_root = None

    matched = 0
    missing = 0
    for rel in files:
        directory = root + "/" + str(rel.parent)
        enter(directory)
        name = rel.name
        expected = hashlib.sha256((source / rel).read_bytes()).hexdigest()
        found = exists(name)
        if exact_scoped and args.deploy:
            assert public_state_ok(rel,remote_bytes(name) if found else None,(source/rel).read_bytes()), "Public exact predecessor changed mid-release"
        if not found:
            missing += 1
            print("PSE_AGENT_FTPS_DIFF missing=" + str(rel))
            if args.deploy and rel not in new_rag_files:
                raise RuntimeError("Reviewed Agent file missing remotely")
        else:
            remote = remote_bytes(name)
            if hashlib.sha256(remote).hexdigest() == expected:
                matched += 1
                continue
            ours = (source / rel).read_bytes()
            remote_lines = remote.replace(b"\r\n", b"\n").splitlines()
            source_lines = ours.replace(b"\r\n", b"\n").splitlines()
            ratio = difflib.SequenceMatcher(None, remote_lines, source_lines, autojunk=False).ratio()
            if not args.deploy and args.rag_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Data/TablePressData.php":
                canonical = remote.replace(b"\r\n", b"\n")
                reviewed_blob = hashlib.sha1(
                    b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
                ).hexdigest()
                print("PSE_RAG_TABLEPRESS_LIVE_BLOB_SHA1=" + reviewed_blob)
            print("PSE_AGENT_FTPS_DIFF file=" + str(rel)
                  + " remote_lines=" + str(len(remote_lines))
                  + " reviewed_lines=" + str(len(source_lines))
                  + " similarity=" + format(ratio, ".6f"))
            if not args.deploy and args.news_followup_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Skills/KnowledgeSearchSkill.php":
                # Read-only canonical fingerprints to authorize a one-time
                # reviewed source transition only if the 85% guard blocks.
                def canonical_git_blob(raw: bytes) -> str:
                    b = raw.replace(b"\r\n", b"\n")
                    return hashlib.sha1(b"blob " + str(len(b)).encode("ascii") + bytes([0]) + b).hexdigest()
                print("PSE_NEWS_ARTICLE_READER_BLOB live=" + canonical_git_blob(remote)
                      + " reviewed=" + canonical_git_blob(ours))
            if not args.deploy and args.admin_chat_audit_only and str(rel) == "wp-content/mu-plugins/esc-agent.php":
                # Read-only fingerprint of the exact live and reviewed UI source.
                # Do not permit drift until separately reviewed and pinned.
                def admin_chat_blob(raw: bytes) -> str:
                    data = raw.replace(b"\r\n", b"\n")
                    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + bytes([0]) + data).hexdigest()
                print("PSE_ADMIN_CHAT_UI_BLOB remote=" + admin_chat_blob(remote)
                      + " candidate=" + admin_chat_blob(ours))
            if not args.deploy and args.admin_chat_audit_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Core/EscAgentLogger.php":
                canonical = remote.replace(b"\r\n", b"\n")
                observed = hashlib.sha1(
                    b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
                ).hexdigest()
                print("PSE_CHAT_AUDIT_LOGGER_REMOTE_BLOB=" + observed)
            if not args.deploy and args.native_stream_only and str(rel) == "wp-content/mu-plugins/esc-agent/src/Core/Agent.php":
                canonical = remote.replace(b"\r\n", b"\n")
                live_git_blob = hashlib.sha1(
                    b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
                ).hexdigest()
                print("PSE_AGENT_MANDATORY_LLM2_REMOTE_BASELINE_BLOB=" + live_git_blob)
            if not args.deploy and str(rel) in audited_live_blobs:
                expected = audited_live_blobs[str(rel)]
                canonical = remote.replace(b"\r\n", b"\n")
                actual = hashlib.sha1(
                    b"blob " + str(len(canonical)).encode("ascii") + bytes([0]) + canonical
                ).hexdigest()
                print("PSE_AGENT_AUDIT_STATUS file=" + str(rel)
                      + " live_blob_sha1=" + actual
                      + " expected_blob_sha1=" + expected
                      + " canonical_blob=" + str(actual == expected).lower()
                      + " candidate_approved=" + str(approved_audited_drift(rel, remote, ours)).lower())
            # Existing production may be customized. Refuse automated replacement
            # of a substantially divergent file, even if the PR itself is reviewed.
            # For the RAG scope, read-only preflight must enforce the same
            # exact pinned drift gate as --deploy; a successful connection
            # alone is not evidence that the candidate can safely be released.
            if ratio < 0.85 and (args.deploy or args.rag_only or args.news_followup_only) and not exact_scoped:
                approved = approved_audited_drift(rel, remote, ours)
                if args.rag_only and not args.deploy:
                    print("PSE_RAG_PREFLIGHT_DRIFT_ALLOWED file=" + str(rel)
                          + " approved=" + str(approved).lower())
                if not approved:
                    raise RuntimeError("Unreviewed live Agent drift: release stopped before overwriting this file")
        if not args.deploy:
            continue

        payload = (source / rel).read_bytes()
        tmp = f".pse-agent-{release_id}-{name}.tmp"
        bak = f"{private_root}/{release_id}-{name}.backup"
        assert not exists(tmp) and not exists(bak), "Temporary/backup name collision"
        entry = dict(directory=directory, name=name, tmp=tmp, bak=bak,
                     original=found, activated=False)
        changed.append(entry)
        ftp.storbinary("STOR " + tmp, io.BytesIO(payload))
        assert digest(tmp) == expected, "Temporary upload hash mismatch"
        if found:
            ftp.rename(name, bak)
        ftp.rename(tmp, name)
        entry["activated"] = True
        assert digest(name) == expected, "Installed Agent file hash mismatch"

    if args.deploy and exact_scoped:
        import json
        import urllib.request
        class NoPublicRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl): return None
        opener=urllib.request.build_opener(NoPublicRedirect())
        with opener.open(urllib.request.Request("https://"+wp.hostname+"/wp-json/esc-agent/v1/public-branding",headers={"Accept":"application/json","User-Agent":"PSE-guarded-public-release/1"}),timeout=30) as response:
            assert response.status==200
            data=json.loads(response.read(65536))
        assert isinstance(data,dict) and isinstance(data.get("avatar"),str)
        locales=[v for k,v in data.items() if k!="avatar"]
        assert locales and all(isinstance(v,dict) and set(v)=={"title","launcher","greeting","resetGreeting"} and all(isinstance(x,str) for x in v.values()) for v in locales), "Unexpected PSE public branding payload"
        print("PSE_PUBLIC_BRANDING_ROUTE=PASS public_fields_only=PASS no_llm=PASS")
    if args.deploy:
        print("PSE_AGENT_RELEASE installed=" + str(len(changed))
              + " matched=" + str(matched)
              + " preserved_rollback_backups=" + str(sum(1 for x in changed if x["original"])))
        print("PSE_AGENT_RELEASE result=PASS no_astro_build=PASS")
    else:
        print("PSE_AGENT_FTPS_PREFLIGHT=PASS matched=" + str(matched)
              + " mismatched_or_missing=" + str(len(files) - matched)
              + " missing=" + str(missing) + " writes=0")
except SystemExit as exc:
    if exc.code != 0:
        raise
except BaseException as exc:
    if args.deploy:
        print("PSE_AGENT_RELEASE FAILED; attempting bounded rollback")
        rollback = True
        for ent in reversed(changed):
            try:
                enter(ent["directory"])
                if ent["original"] and exists(ent["bak"]):
                    remove_if_exists(ent["name"])
                    ftp.rename(ent["bak"], ent["name"])
                elif ent["activated"]:
                    remove_if_exists(ent["name"])
                remove_if_exists(ent["tmp"])
            except Exception:
                rollback = False
        print("PSE_AGENT_RELEASE rollback=" + ("PASS" if rollback else "MANUAL_REVIEW_REQUIRED"))
    print("PSE_AGENT_FTPS error_class=" + type(exc).__name__)
    raise SystemExit(1)
finally:
    try:
        ftp.quit()
    except Exception:
        ftp.close()
