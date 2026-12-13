# PSE — Financial RAG incident Q3/9M 2026 — DONE (2026-12-13)

## Acceptance result
The exact user question `giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2026` now returns **21.439.803.865 đồng** and a **corrected official Q3 2026 PDF source** on production PSE Agent, even when the configured synthesis LLM queue is exhausted. The answer no longer cites the irrelevant 2011 six-month conference article. This was tested against both REST JSON and streamed SSE Chatbox routes with cleaned-up synthetic sessions.

Official metric context: PSE consolidated Q3/2026 statement, line 50 in the income statement; 9-month amount `21.439.803.865`, Q3 amount `7.557.996.989`, confirmed against 9-month cash-flow pre-tax profit. Both are VND. The corrected published source can be found through PSE's Q3 report correction dated 2026-11-05, with PDF `/wp-content/uploads/2026/11/20261104-CV-26-83-DNB-HDQT-Dinh_chinh_thong_tin_da_cong_bo_trong_BCTC_quy_3.2026.pdf`.

## Changes in source
Repository: `ngocnhanvo/psevn-php`, branch `master`, verified final SHA `e66a30e3777891230c7ab800e6b1ecd149c4f760`.

- `wp-content/mu-plugins/pse-agent-rag.php`: enforce specific fiscal year/quarter; prioritize matching numeric financial PDF evidence over article titles; guard against misleading old-period search; private verified OCR source and exact YTD cross-check; source-only fallback when a configured model stage is truly exhausted; version 6 auto backfill.
- `wp-content/mu-plugins/pse-agent-rag-documents.php`: index explicit public linked PDFs even with orphan Media Library entries; only physically verified local uploads; trusted hosts and canonical file paths, size limits, no duplicates, no private paths; accept SHA256-validated private OCR text sidecars.
- `wp-content/mu-plugins/esc-agent/src/Core/Agent.php`: use matching published factual evidence after either `planner_failed` or `synthesis_failed` (the observed live case), without requesting additional, unconfigured model providers. Maintain safe abstention otherwise.
- `wp-content/mu-plugins/esc-agent/tests/pse-rag-regression.php`: cross-year, 2011 decoy, migrated PDF, broken attachment metadata, OCR mismatch, OCR corrupted text, contradictory financial columns, unpublish and index-version regression.

## Production evidence
| Verification | Evidence | Outcome |
| --- | --- | --- |
| Original PDF and corrected PDF present on private hosting FTPS | #49127286538 | PASS |
| Independent OCR of corrected report financial lines | #49127692351 | PASS |
| SHA256-bound private corrected PDF OCR transcript installed | #49127954219 | PASS |
| RAG v6 reindex and exact financial PDF fields visible | #49129525167 | PASS |
| Final PHP regression CI + Astro locale tests | #49132097592 | PASS |
| Latest guarded FTPS four-file WordPress release | #49132166992 | SUCCESS |
| Live exact question, WordPress REST + SSE, both history cleanup | #49132495122 | **PASS** |

GitHub Action runs at `https://github.com/ngocnhanvo/psevn-actions/actions/runs/<RUN_ID>`.

## Correctness and scope
- No additional heavy service or OCR installation on WordPress hosting. Temporary OCR tools run only in GitHub Actions.
- No site articles were edited; no Astro build, no manual WordPress upload change.
- Public fact is only returned when two independent rows of the same corrected source corroborate current cumulative nine-month value. Other periods or contradictory/absent data intentionally return a safe, non-fabricated result.
- The configured three-model priority/fallback remains untouched. The exact fact fallback is only used after all **configured synthesis** models cannot produce an answer; this does not imply the LLM quota problem itself is solved.
- No outstanding implementation/verification steps for this incident.

**Final state: DONE.**
