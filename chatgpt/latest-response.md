# ChatGPT latest response — PSE financial 9M 2026 RAG incident
Date 2026-12-13 (Asia/Ho_Chi_Minh)

## User case and result
Question: "giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2026". PSE Agent mistakenly answered from an irrelevant 2011 half-year article. The root cause is no fiscal year and reporting-quarter evidence gate in both broad WP Knowledge Skill and local BM25, plus legacy Joomla PDF links without Media Library attachment IDs are not indexed.

I corrected and released two PHP source modules to prevent mismatched-year evidence and index bounded physically local legacy PDF links. All code changes are at `ngocnhanvo/psevn-php@master` SHA `b070ad14d8a9ccdfb5ddbe25c3d205bc2c8eecf8`. Tests are in `esc-agent/tests/pse-rag-regression.php`, including original question, a 2011 decoy, a Q3 2026 PDF without WP Media row, unpublish/locale and version 3 backfill.

- Source CI run #49126170717 **SUCCESS**. PHP lint, synthetic PDF and Q3/year regression and Astro locale passed.
- Scoped FTPS release run #49126231133 **SUCCESS**. Deployed only 4-file RAG allowlist with remote verification and unauthenticated history 401/403; no Astro build.
- Production read-only Q3 financial PDF index QA run #49126421870 was **in progress** as of UTC 15:17 (22:17 ICT); do NOT call this QA PASS yet. Production index version 3, auto WordPress cron rebuild; postdeploy QA checks Q3 2026 PDF present.
- Checkpoint `docs/checkpoints/PSE_RAG_FINANCIAL_9M_2026_2026-12-13.md`.
- Third-party CafeF Q1/Q2/Q3 2026 PSE pre-tax results (thousand VND): 5,399,891 + 8,481,915 + 7,557,997 = **21,439,803 thousand VND** (~21.44 billion). This was derived from https://cafef.vn/du-lieu/pse/thong-tin-chung.chn, and is NOT verified from PSE's corrected official PDF. Official relevant posts Q3 2026 dated 2026-10-19 and correction dated 2026-11-05. The agent must not claim unverified financial figures as authoritative.

## Next action
Check #49126421870 completion and logs. If missing PDF Q3, inspect whether PSE public migrated static PDF exists in WordPress local uploads or requires safe background ingestion / text extraction; only return figures with verified data or transparent abstention. Test live chat exact question if feasible; otherwise label as unverified. Keep operations PHP scoped; no bypass Astro build policy.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
