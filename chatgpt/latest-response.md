# CURRENT PSE RAG v2 production rollout — PARTIAL / P0 BLOCKED — 2026-12-13

User **authorized production implementation** of the document-first, facts-structured RAG v2 solo harness (55 MUST tests). Do not claim deployed or finished. The existing PSE RAG v6 production stays unchanged.

Canonical current state: https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/checkpoints/RAG_V2_CURRENT.md
Canonical plan: https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/RAG_V2_SOLO_PLAN.md
55 mandatory tests: https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/RAG_V2_TEST_MATRIX.md

Actions read-only evidence:
- [#49136425342](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49136425342) SUCCESS: private BM25 v6 index 140 document records, 500 Vietnamese chunks (233 doc, 221 post, 45 page, 1 product); zero indexed Q3 2025 records. It verifies current index manifest, not all public WP sources.
- [#49136120151](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49136120151) SUCCESS: original official Q3 2025 source PDF physically exists under WordPress uploads at 14,111,445 bytes, yet **0 index chunks**.
- [#49137070916](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49137070916) FAILED because PSE WP admin login route timeout 60s; no admin source provenance retrieved. Earlier general WP posts REST [#49135475243](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49135475243) also timed out after private index audit succeeded.
- [#49137406021](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49137406021) diagnostic SUCCESS: admin.pse.vn and pse.vn HTTP probes from runner TIMEOUT at 9s; alternate admin-pse.webnvn.com/wp-login.php returned 404 (not a valid fallback WP login). This is **GitHub runner egress evidence only**; don't claim site is down to visitors. FTPS available. A planned additional PDF extraction script was blocked by tool safety and NOT committed.
- Historic 2025 conversation [#49133056840](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49133056840) proved reception Planner succeeded, so that false negative was NOT caused by synthesis quota; 2026 verified answer still live at last independent QA [#49132495122](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132495122).

**NEXT_TASK (WIP=1): P0.2/P0.3 find permitted read-only WordPress source metadata path or restore PSE origin HTTP connectivity, and trace the exact 2025 post `product_lang`/linked-PDF status/extractor; then source inventory reconciliation, P1–P7, GitHub CI, guarded FTP, live REST/SSE/Chrome. Do not deploy unverified PHP/Astro code while production HTTP QA unavailable.** All v2 test IDs still TODO; no app source changes or release.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất

---

# PSE RAG v2 SOLO harness — planning completed 2026-12-13; NOT IMPLEMENTED

User asked to **plan** a generic, root-cause Document-first + Structured Facts + Evidence Verification upgrade, using a solo AI harness resistant to context compression. The official existing PSE Agent harness at `ngocnhanvo/psevn-astro@master/docs/pse-agent-harness/` was extended with:

- [RAG_V2_SOLO_PLAN.md](https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/RAG_V2_SOLO_PLAN.md) — WIP=1, P0–P7 gates, no multi-agent structure, shared PHP/Actions, no added hosting services or embeddings.
- [RAG_V2_TEST_MATRIX.md](https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/RAG_V2_TEST_MATRIX.md) — 55 unique ordered MUST IDs `RG2-001..055`, all TODO, cross-file readback checked.
- [checkpoints/RAG_V2_CURRENT.md](https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/checkpoints/RAG_V2_CURRENT.md) — single `NEXT_TASK=P0.1`, phases NOT_STARTED, exact baseline source SHAs and evidence; restore next action here, do not rely on previous chat text.
- The harness `README.md`, `FEATURE_MATRIX.md` and `checkpoints/CURRENT.md` now explicitly link the v2 plan and reserve `PUB-024` as TODO, without changing historical PUB statuses.

**NO RAG v2 production code changes, no PHP deployment, no Astro build, no CMS document edits, no new OCR service.** Only plan/harness documents committed to Astro master. On later explicit execution instruction, first follow the canonical files and reconcile HEAD, then work sequentially beginning at **P0.1**, updating the test matrix/checkpoint at every verified phase. Earlier incident diagnosis below remains valid, but must not be mistaken for v2 acceptance.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — harness planning complete; RAG v2 implementation NOT_STARTED.

---

# Update: 2025 Q3 pre-tax 9M question — diagnosed 2026-12-13 (23:15 ICT)

User reported Agent answered 2026 accurately but for 2025 said "Dữ liệu website hiện tại chưa có thông tin xác thực để trả lời câu hỏi này." User asked whether quota was exhausted.

## Verified diagnosis (read-only)
- Production 2025 exact-question diagnostic run: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49133056840 SUCCESS.
- Agent returned HTTP 200, success, ~75-character "not verified" direct response.
- Authenticated model telemetry: one reception candidate skipped due **cooldown**, next Planner LLM `llm_response result=success`, then `plan_validated`. **No synthesis attempt on this 2025 turn**, so **do not attribute this response to synthesis quota exhaustion**. Some model was in cooldown, but the question was processed by another reception model.
- Private Vietnamese RAG index v6 contains **one relevant Q3 2025 post chunk, zero Q3 2025 PDF chunks**. Thus answer erroneously says no validated data even though primary source exists. No CMS changes were made; synthetic diagnostic session cleanup PASS.
- **Official PSE original 2025 Q3 financial statement DOES contain the exact 9M before-tax profit**: **21.766.639.761 VND**. Official PDF: https://www.pse.vn/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf. Its income statement code 50 (cumulative current year) and cash-flow statement code 1 (01/01–30/09/2025) agree. Independently verified in PDF via web text extraction; OCR website screenshot tool returned inaccessible, but primary PDF text verified. Also appears as comparative prior-year 9M in corrected 2026 Q3 report.
- Published official 2025 announcement https://www.pse.vn/20251016-cbtt-bao-cao-tai-chinh-quy-3-2025-va-giai-trinh-chenh-lech-lnst-so-voi-cung-ky.

## Pending if user requests 2025/generalized fix
1. Inspect why this exact public PDF (2026/10 legacy filename but 2025 report) has **zero indexed PDF chunks**: link/path extraction, WordPress article's links, PDF text layer, language/product_lang, and uploader/canonical host; verify before changing source. The index date/filename alone is not the reporting year.
2. Generic proper-period evidence search for all years rather than special-cased 2026 OCR fallback. Direct-response Planner for financial fact should not assert "no verified data" when published financial source exists. Keep locale and source access rules.
3. Fix source only if explicitly tasked, run PHP regression and source QA, guarded scoped FTPS deploy, then live 2025 REST/SSE exact-source citation QA and synthetic cleanup. Do not claim done until evidence passes.
4. Do not reconfigure the user's three LLM priorities or call unauthorized model providers.

**This turn: diagnosis complete, 2025 production code NOT modified.**

---

# ChatGPT latest response — PSE Agent fiscal RAG fix DONE
Date: 2026-12-13 (Asia/Ho_Chi_Minh)

## Completed user incident
User asked the PSE chatbox: "giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2026". Original Agent incorrectly used an irrelevant 2011 conference article. This is now fixed and confirmed in production with both REST and streamed SSE responses.

**Verified official answer**: lợi nhuận trước thuế **lũy kế 9 tháng năm 2026 = 21.439.803.865 đồng** (approximately 21.44 tỷ); riêng quý 3/2026 = 7.557.996.989 đồng. Obtained from corrected PSE financial statement Q3 2026 PDF (publication/correction dated 05/11/2026). Numeric values independently verified both in income statement and cash flow statement. A prior third-party rounded number of 21,439,803 thousand VND was not used as authoritative data.

## Root causes and final fixes
1. Historical 2011 material was ranked ahead of the requested fiscal year/quarter. RAG now enforces exact fiscal year and Q3/9M evidence gate.
2. Public PDF attachments were not indexed because imported Media Library entries existed but had no `post_parent`. Indexed verified public local PDF links independently of attachment relationship, preventing duplicate sources and private-path reading. Index version **6** performs automatic backfill.
3. Public Q3 report PDFs extract broken Vietnamese glyphs through `pdftotext`. A runner-only OCR of the original *corrected* PDF created an immutable SHA256-bound private text sidecar at `.pse-rag-index/ocr/` outside webroot. No OCR dependencies or services installed on WordPress hosting.
4. Managed LLM reception Planner succeeded, but all configured synthesis LLMs were exhausted and emitted `synthesis_failed`. On that exact failure the Agent now returns a **narrow source-only fiscal answer** from corrected PDF when income-statement code-50 current 9M value and the cash-flow current 9M value agree. No unconfigured Gemini/Groq fallback; other questions still fail safely when data are not verified.
5. OCR letter loss is tolerated in source validation by checking column structure and independent matching numbers, not requiring exact textual spelling. Wrong year/quarter, disagreeing figures, unpublished source, absent PDF and other data remain ineligible.

## Repositories and evidence
- PSE PHP master: `ngocnhanvo/psevn-php@e66a30e3777891230c7ab800e6b1ecd149c4f760`.
- Verified OCR sidecar installed via GitHub Actions: [#49127954219](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49127954219) SUCCESS.
- Private production BM25 index v6 with corrected 9M/Q3 figures: [#49129525167](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49129525167) SUCCESS.
- Full PHP and Astro locale source QA, including broken-OCR/mismatch negative cases: [#49132097592](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132097592) SUCCESS.
- Latest four-file scoped PHP FTPS release (no Astro build): [#49132166992](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132166992) SUCCESS, including protected history safety.
- **Final live verification, JSON REST + chatbox SSE**: [#49132495122](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132495122) SUCCESS. REST exact amount and corrected PDF citation PASS; SSE HTTP 200, event done, exact amount and corrected citation PASS. Both report no 2011 reference and synthetic chat-history cleanup success.

No WordPress posts were changed and no background/paid service was introduced. Client's 3-model configuration remains unchanged. The source-only answer is a carefully scoped fallback only when LLM synthesis is unavailable, not a general replacement for LLM.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — source CI, FTPS production release, real REST and real SSE verified.
