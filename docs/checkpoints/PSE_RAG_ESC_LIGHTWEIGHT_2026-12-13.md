# PSE local RAG — ESC lightweight parity (2026-12-13)

## Scope / non-goals

Owner requested improved public PSE RAG based on the existing ESC local RAG, **without** semantic embeddings, neural rerankers, new APIs, long-running background services or extra paid hosting. Preserve WordPress published data, exact `product_lang` locale, news/shareholder publication-date ordering, company-only citations, and real-time product/price source boundaries.

## Source implemented

- Target: `ngocnhanvo/psevn-php@master` HEAD `bb23347a226625fad3de12c585671d05eec8d785`.
- `wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php`: bounded same-document neighboring-chunk evidence for analytical queries, preserving PSE BM25 50%-coverage threshold, locale and citation.
- `wp-content/mu-plugins/pse-agent-rag.php`: conversational follow-up, temporal query hints, planner keyword rescue; bounded unique source URLs and max four hits; analysis-only augmentation alongside useful non-knowledge Skill evidence; exact Knowledge facts and scoped source requests remain authoritative; live inventory/pricing/transactions + latest news/shareholder do not get replaced by topical BM25.
- `wp-content/mu-plugins/esc-agent/src/Core/Agent.php`: pass prior-turn `Context::getContextPrompt()` as 4th hook argument. No additional LLM call.
- `wp-content/mu-plugins/esc-agent/tests/pse-rag-regression.php`: tests contextual follow-up, planner rescue, adjacent chunks, analytical augmentation, chronological and source scope, locale, published/unpublished, no SQL/hallucinated URL.

## CI and release

- Source CI: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49027438125 — **SUCCESS**, both `php-rag` and `astro-locale`. Initial CI #49027360078 exposed faulty fixture with marker beyond adjacent chunk; fixture corrected, code guard unchanged.
- Guarded release initial #49027514521: rejected low source similarity (0.793 for new 487-line plugin vs old 350); rollback PASS.
- Existing `scripts/pse-agent-ftps-release.py` received one-time exact OLD and NEW Git blob SHA guard for this PSE RAG module only. Generic 85%-similarity/different-file protection remains unchanged.
- Release #49027640784: three files successfully uploaded with 3/3 remote SHA256 match, but **workflow FAIL** in a pre-existing final test that accepted only legacy WordPress host; this does not invalidate remote hash.
- Fixed security-test hostname allowlist to exactly the two confirmed PSE hostnames.
- Final production FTPS/readback/security https://github.com/ngocnhanvo/psevn-actions/actions/runs/49027824567 — **SUCCESS**, installed=0 on verification rerun, matched=3, unauthenticated history HTTP 401.
- No CMS post edits, no Astro production build, no dependency/runtime/service installation.

## Browser QA

- Real production independent desktop/mobile/news/shareholder QA run https://github.com/ngocnhanvo/psevn-actions/actions/runs/49027860760 — IN_PROGRESS at checkpoint creation.
- Await run completion and inspect log markers. If it fails, isolate failures before declaring full acceptance.
- Update PSE Astro `docs/pse-agent-harness/FEATURE_MATRIX.md` with PUB-022 and prepend `checkpoints/CURRENT.md` after browser outcome.

## Cost and limitations

- Existing BM25 compressed file `search-vi.json.gz` had ~267 VI chunks / 124 docs on audited live hosting; PHP-FPM 256M/30s. Bounded local searches are low overhead but should be monitored at load.
- No new API charge; analytical augmentation may add a small amount of token context in existing LLM synthesis. This is not semantic search nor a neural reranker.
- ESC domain-specific VNNIC/promotion/cart logic deliberately not copied to PSE.
