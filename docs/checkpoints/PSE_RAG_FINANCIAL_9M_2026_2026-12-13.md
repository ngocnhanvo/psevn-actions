# PSE Agent — financial 9M 2026 source correctness (2026-12-13)
## User incident
Customer asked `Lợi nhuận trước thuế lũy kế 9 tháng đầu năm 2026` and Agent incorrectly summarized PSE 2011 six-month conference article. The official published Q3 2026 statement exists in PSE shareholder / financial documents, with a November 2026 correction.

## Root causes
1. KnowledgeSearch / local BM25 had no hard fiscal-year+quarter evidence gate. Older articles could be considered useful Skill evidence and bypass local RAG.
2. WordPress RAG Documents only indexed attachments registered in the WP Media Library; imported Joomla static PDFs physically under uploads but without attachment rows were skipped.

## Changes in PSE PHP master
Current PHP SHA: `b070ad14d8a9ccdfb5ddbe25c3d205bc2c8eecf8`.
- `pse-agent-rag-documents.php`: trusted-host and strict local-path verified PDF/doc link ingestion without WP attachment IDs.
- `pse-agent-rag.php`: financialPeriod + matchesFinancialPeriod match single explicit year and quarter (9 months=>Q3), filter both knowledge Skills and published BM25 results; document_index_version=3 ensures one-time backfill.
- `esc-agent/tests/pse-rag-regression.php`: fixtures verify exact-period retrieval, drop 2011 article, fallback to PDF, unpublish behavior, auto-backfill.

## Evidence
- Source CI `https://github.com/ngocnhanvo/psevn-actions/actions/runs/49126170717` SUCCESS (PHP, Astro locale).
- RAG-only 4-file guarded FTPS release `https://github.com/ngocnhanvo/psevn-actions/actions/runs/49126231133` SUCCESS. No Astro build. Post-release history protection PASS.
- Production read-only index QA `https://github.com/ngocnhanvo/psevn-actions/actions/runs/49126421870` STARTED; must check final result and logs. QA requires version 3 and at least one indexed Q3 2026 PDF chunk, not just other old PDFs.
- Third-party CafeF reported PSE profit before tax Q1 2026=5,399,891 thousand VND, Q2=8,481,915 thousand VND, Q3=7,557,997 thousand VND; total 9M=21,439,803 thousand VND. This is cross-checked math but NOT verified from corrected original BCTC. Do not publish unqualified as PSE official figure.

## Next actions
1. Check index QA run #49126421870. If fail inspect job logs. If missing Q3 PDF, investigate actual WP versus Astro uploads / OCR and repair properly. Do not claim full completion if missing.
2. Test exact user question on live chatbox after updated document index, only if feasible without exposing secrets/quota or damaging production data. Expected: exact Q3/9M 2026 source or transparent abstention, never 2011.
3. Update `chatgpt/latest-response.md` with final outcome; record final project code/source/status contract.
