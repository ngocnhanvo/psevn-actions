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

- Real production independent QA #49027860760 — **PARTIAL** (overall failure): shareholder archive and Agent's exact 6 URL/ordering PASS; latest PSE news dated links/no product price PASS; desktop chat first answer `công ty làm về gì` timed out waiting for rendered bot text at 35s despite HTTP 200 SSE.
- One guarded rerun #49028109935 — **FAIL** at the latest-news step: independent shareholder six-link parity again PASS, but the news response did not render within the 75s wait. Earlier production news pass is recorded in #49027860760. Since failures hit two different conversational turns without an error trace, do not attribute them to BM25 or assert provider outage; analyze model/SSE server latency before further live claims.
- The code/path-specific tests above are PASS and the 3/3 hash-verified PHP release is DONE. **Full chatbox browser regression is not yet PASS**, status LIVE_PARTIAL.
- No further repeated model/LLM calls in this audit; next independent action: inspect server-side request telemetry/SSE error/end-status for both timed-out turns without exposing user text/secrets, then reproduce only after root-cause evidence. Keep live news/shareholder chronological guards.


## Privacy-safe postrelease Agent telemetry

- Existing live WordPress Agent's protected JSONL log was inspected via read-only FTPS with no new LLM calls or raw messages, in https://github.com/ngocnhanvo/psevn-actions/actions/runs/49028485382 — **SUCCESS**.
- Last ~3h, 59 log files: 47 distinct request starts and 47 request ends; 44 request_end success, 3 error. Across 97 LLM response events, 75 were success, 8 quota_exceeded and 7 rate_limit. Also recorded 36 LLM failover events, 20 retries, 17 provider cooldown events (8 quota, 9 rate limit).
- This provides **independent evidence of real provider quota/rate limiting and failover pressure** that can contribute to erratic completion times. It is aggregated, **not** a per-request trace linking either timed-out browser question to a precise provider error; no claim that BM25 caused the timeout.
- No additional billable service, model provider or heavy hosting process has been installed. Avoid retrying real LLM browser conversations merely to make a flaky general suite green while rate-limit pressure persists.
- **Next useful validation**: compare limited server-side request traces with the two browser run windows if available; monitor quota/failover and run one complete browser regression when the existing provider budget/limits allow. Do not change paid plan, provider or service architecture without user approval.

## Cost and limitations

- Existing BM25 compressed file `search-vi.json.gz` had ~267 VI chunks / 124 docs on audited live hosting; PHP-FPM 256M/30s. Bounded local searches are low overhead but should be monitored at load.
- No new API charge; analytical augmentation may add a small amount of token context in existing LLM synthesis. This is not semantic search nor a neural reranker.
- ESC domain-specific VNNIC/promotion/cart logic deliberately not copied to PSE.
