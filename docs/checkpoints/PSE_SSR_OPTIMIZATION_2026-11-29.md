# PSE — WordPress / Astro SSR performance optimization (2026-11-29, Asia/Ho_Chi_Minh)

## Scope and constraints
- Project: pse.vn; Knowledge `ngocnhanvo/knowledge@main`, code mode `auto-build`, source transport `bypass`.
- Astro `ngocnhanvo/psevn-astro@master`, WordPress PHP `ngocnhanvo/psevn-php@master`, Actions `ngocnhanvo/psevn-actions@main`.
- Preserve SSR, taxonomy semantics, existing WordPress content/cache, API response shape and the single signed production pipeline.
- Baseline 2026-11-29: WordPress minimal Posts ~1.92–2.09s TTFB, WP taxonomy ~2.12–2.33s; news SSR category ~3.8–4.7s from GitHub-hosted runner. Only 2 prior samples/route: not p95.

## Source changes
- Astro commit [c491e5ba96c3dc33963637ac0854049dc63f3fb3](https://github.com/ngocnhanvo/psevn-astro/commit/c491e5ba96c3dc33963637ac0854049dc63f3fb3), file `src/pages/ssr/posts/[slug]/[page].astro`: start filtered Posts fetch immediately after selected category is resolved, concurrently with lightweight taxonomy registry. Preserve `tin-cong-ty` descendant exclusions, missing term 404, legacy `?cat=` 301 and unfiltered parallel code.
- WordPress PHP commit [2163f7fcf9211e87cd05de8c362c13cdddd5b8b7](https://github.com/ngocnhanvo/psevn-php/commit/2163f7fcf9211e87cd05de8c362c13cdddd5b8b7) in `wp-content/mu-plugins/pse-published-post-search.php`: opt-in public GET `?pse_perf=1` Server-Timing for WP boot, REST callback, pre-serve encode and total PHP + count SQL queries; no SAVEQUERIES and no response JSON changes. Offline test in source commit `c988faee629c1a3a460d9c7f09f05fc41a64f945`.
- Actions `scripts/pse-php-live-release.py`, `.github/workflows/pse-php-live-release.yml` add exact SHA-pinned single-file PHP release scope `rest-perf`.
- Actions `scripts/pse-ssr-performance-profile.mjs`, `.github/workflows/pse-ssr-performance-profile.yml` add read-only bounded 20 sequential samples per seven endpoints, network phase and WordPress Server-Timing parsing, cache metadata, p50/p95 to artifact.

## Verified execution
- PHP scoped release triggered with SHA marker, [run 46233932638](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46233932638): completed/success, standalone PHP timing test PASS, one plugin file FTPS SHA-256 readback PASS, no Astro build side effect.
- Existing WordPress Build Website [run 46234054552](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234054552): completed/success; dispatched existing production Astro workflow [run 46234102386](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234102386).
- Source-only full Astro tests [run 46234110884](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234110884): completed/success.
- At checkpoint first write, production Astro deploy job is **IN PROGRESS** at staging FTPS upload. Do not report production live PASS until job completion, matching `PSE_DEPLOY_COMMIT=c491e5ba96c3dc33963637ac0854049dc63f3fb3` and postdeploy smoke evidence.

## Next actions (not yet done)
1. Follow exact production run 46234102386, inspect deploy SHA/activation/rollback/QA; if failure, inspect job logs and repair precisely.
2. Once deploy ready, create `.pse-ssr-performance-profile-request` in Actions main to run existing read-only profile, then inspect its run/job/log/artifact and calculate p50/p95; allow partial/fail evidence rather than guessing. At least 20 per endpoint, no unbounded load.
3. Compare new measurements to baseline cautiously (runner/network/cache and time-varying load included). SQL execution timing requires server-level profiler; SQL query count is *not* duration.
4. Update this checkpoint with run IDs and clear DONE/PARTIAL. Save user-facing final response in `chatgpt/latest-response.md`.

## Measured final results (all run on 2026-11-29, GitHub hosted runner)

### Production and QA verified
- Astro prod deploy [#46234102386](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234102386) completed **SUCCESS**. Job log declares `PSE_DEPLOY_COMMIT=c491e5ba96c3dc33963637ac0854049dc63f3fb3`; signed PHP activation, FTPS, stage SHA and rollback pass.
- PSE Astro master isolation full source tests [#46234110884](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234110884) **SUCCESS**.
- SSR postdeploy QA [#46234264539](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234264539) **SUCCESS**; homepage/search read-only QA [#46234264540](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234264540) **SUCCESS**.

### Server-Timing first production profile [#46234294114](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234294114): 140/140 HTTP 200
| Endpoint | TTFB p50 ms | TTFB p95 ms | PHP p50 ms | wp_boot p50 ms | wp_callback p50 ms |
|---|---:|---:|---:|---:|---:|
| WP minimal Posts | 2003 | 2977 | 1279 | 1209 | 21 |
| WP category registry | 2077 | 5827 | 1278 | 1272 | 7 |
| WP selected category | 2054 | 3591 | 1290 | 1245 | 41 |
| WP public Post search | 4065 | 5362 | 3202 | 3155 | 42 |
| WP related article | 2412 | 2891 | 1467 | 1202 | 257 |
| Astro category SSR | 4511 | 8257 | n/a | n/a | n/a |
| Astro search SSR | 4244 | 9227 | n/a | n/a | n/a |

- WordPress time before REST handler dominates, especially Post Search: ~3155 ms p50 before callback, while query callback only ~42 ms p50. The custom Post search URI was **not present** in `disable-plugins-for-api.php` allowlisted lightweight content routes. PHP bootstrap in other routes was ~1200 ms. This strongly implicated unrelated active plugins for search, not SQL LIKE alone.

### Follow-up targeted PHP optimization and verification
- PHP master source `755d6070a5482228f827414b3226a3acffa495a7`: added `/wp-json/pse/v1/post-search` to lightweight public content GET route array in `wp-content/mu-plugins/disable-plugins-for-api.php`, preserving full stack on unknown/admin routes, native Post REST writes/build-trigger contract. Added GET search test in `tests/pse-content-rest-pending-build-regression.php`.
- Exact one-file guarded FTPS release [#46235039344](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46235039344): **SUCCESS**, `PSE_CONTENT_REST_BUILD_LOG_REGRESSION=PASS`, scope `post-search-perf`, `PSE_PHP_FTPS_RELEASE=PASS installed=1 matched=0 rollback_backups_outside_webroot=PASS`, `NO_ASTRO_BUILD=PASS`.
- Targeted WP Post Search remeasure [#46235119876](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46235119876): **SUCCESS 20/20 HTTP 200**.
  - Before: TTFB p50 **4065 ms**, p95 **5362 ms**, PHP p50 **3202.26 ms**, bootstrap p50 **3155.39 ms**.
  - After: TTFB p50 **1894 ms**, p95 **2973 ms**, PHP p50 **1242.47 ms**, bootstrap p50 **1205.63 ms**, callback p50 **37.37 ms**.
  - Observed p50 TTFB reduction ~53%, p95 ~45%; PHP p50 ~61%. Each independent sample cohort n=20, not controlled identical-host-load experiments.
- Targeted Astro public search SSR remeasure [#46235253932](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46235253932): **SUCCESS 20/20 HTTP 200**.
  - Before: TTFB p50 **4244 ms**, p95 **9227 ms**.
  - After: TTFB p50 **1658 ms**, p95 **3134 ms** (observed ~61% and ~66% reductions respectively). No Astro rebuild required after PHP change.

## Remaining work and safe next optimization candidates
1. Category SSR still p50 ~4511 ms / p95 ~8257 ms on deployed Astro first profile. Initial filtered-list request overlap did **not** demonstrate a clear improvement over the old 2-sample baseline; do not claim otherwise. Next investigate truly parallel slug-identity/Posts/taxonomy retrieval using the pre-existing WP slug-filter contract, but require exact parity of IDs, order, total and descendant handling before source changes. Avoid SSG and altering cache architecture. 
2. WP baseline ~1.2s PHP bootstrap across Posts/category endpoints; further guarded plugin profiling (or host PHP-FPM/MySQL slow logs) is needed to separate loader, SQL, external plugins and worker queues. Query count is not query execution time; TTFB-PHP gap includes network/TLS/proxy/webserver.
3. Long-tail p95 misses user-desired <1s SSR, <500ms API; do not upgrade hosting on these measurements alone and do not claim performance goals reached.
4. No login, database mutations, content publishing, secret exposure, independent Astro pipelines, or changes to cache/SSR architecture in this performance task.

## Final execution state
- **DONE** for committed/deployed Astro overlap, PHP opt-in instrumentation, targeted public Post Search plugin fix, source regressions, production deploy, read-only before/after profiling and checkpoint.
- **PARTIAL** for wider website latency goal and deep MySQL/PHP-FPM/server worker investigation: not yet proven or optimized.
- Code mode: auto-build; source gateway: bypass.


## Continuation: native parallel category SSR (in progress)
- Baseline category SSR 20/20 HTTP 200 [#46237960873](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46237960873): p50 4114ms, p95 8911ms. Independent second pre-Astro cohort [#46238141136](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238141136): p50 4284ms/p95 8944ms.
- Existing legacy `cat=<slug>&include_children=true` parity [#46237706510](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46237706510) failed on equal-date annual-report ordering. Rejected this path; no production Astro used it.
- New opt-in `pse_category_slug` resolves to standard numeric `categories` at REST pre-dispatch, preserving native controller permissions, SQL/query semantics, payload and headers. Unknown slug fails 404, invalid/conflicting query fails 400; no writes.
- PHP resolver source `5464e5f4245203ac9cfe723bef0f38e6f560b76c`, exact one-file guarded FTPS [#46238072587](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238072587) SUCCESS. Offline RED #46237920537, GREEN #46237997670. Native live parity #46238141136 SUCCESS, 18 cases across six terms, ordered IDs/full payload hashes/totals/pages equal including annual date ties, empty search and page 2.
- Astro source implementation `0c767e2007216ce642cc902861ba153eb605c714`, final `bf914903dcccfe6f3dcd043d683a6b8ede554e27`. Posts, selected SEO and taxonomy registry start concurrently; parent-only tin-cong-ty stays numeric+descendant exclusions; legacy 301 emits no Posts; settled failures preserve unknown-category 404.
- Six real execution/request-builder regressions passed locally. Full source CI #46238241179 SUCCESS: 154 Vitest files, 725 tests + 6 standalone Node checks. Initial CI #46238138978 failed only because Vitest discovered the Node-test filename; renamed and reran successfully.
- Existing authenticated WordPress Build Website #46238372125 SUCCESS triggered ONLY existing signed production #46238440983. At this checkpoint build/packaging PASS, staging FTPS is IN PROGRESS. Must verify exact deployed SHA, activation, browser parity and after 20x latency before claiming success.
- PHP opt-in bootstrap phase diagnostics source `6aa04db1093149cda7aedc9c5f6fcba05161b022`: offline RED #46238294419, GREEN #46238404487; one-file guarded FTPS #46238455110 upload/checksum PASS, trailing ACF QA still running. No change to normal JSON or application queries.
- Next: follow #46238440983 -> verify signed activation/source -> trigger .pse-category-parallel-live-qa-request and category-only profiler -> inspect new minimal-Posts bootstrap phase profile -> investigate only the measured dominant phase. No CMS writes/cache architecture changes.


## Verified continuation result — 2026-11-29 14:52:06 Asia/Ho_Chi_Minh

This section supersedes the preceding IN PROGRESS notes. The wider latency objective remains PARTIAL.

### Released source and checks
- Astro master **bf914903dcccfe6f3dcd043d683a6b8ede554e27**, signed production [#46238440983](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238440983) **SUCCESS**; provenance/source and PHP activation verified. Existing WordPress trigger [#46238372125](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238372125) SUCCESS. No second production pipeline.
- Full Astro source [#46238241179](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238241179): 154 Vitest files / 725 tests + six real Node execution/request-builder regressions PASS.
- Opt-in native slug resolver and bootstrap phase instrumentation in PHP **6aa04db1093149cda7aedc9c5f6fcba05161b022**, exact one-file FTPS [#46238455110](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238455110) SUCCESS.
- Final PHP master **397c805d90a9d8773e922e8b14c1d7bc9f6ade37** adds a narrow Agent early return for anonymous GET /wp/v2/posts, /wp/v2/categories, related-posts-by-slug and public post-search. Full bootstrap retained on writes, method overrides, authenticated/editor reads, Agent/chat/history and unknown paths. Save/index/build hooks remain on writes.
- Initial Agent guard 8fd43aa did not demonstrate speed improvement. Source .htaccess sets HTTP_AUTHORIZATION even when empty; isset incorrectly retained full bootstrap. Added a failing empty-header regression [#46239153647](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239153647), fixed to check non-empty authentication, and verified all 15 contexts + chat retention/memory/security + native resolver + timing + build-write regressions [#46239216132](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239216132) SUCCESS.
- Final Agent FTPS [#46239300536](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239300536) SUCCESS: reviewed source SHA pinned; Agent.php installed/readback SHA-256 PASS; unchanged Context.php matched; rollback copy outside webroot; unauthenticated history remains HTTP 401. No Astro rebuild for these PHP-only changes.

### Final sequential benchmark
[#46239383594](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239383594) **SUCCESS, 80/80 HTTP 200**, twenty samples per endpoint, with no concurrent QA worker. Fresh curl connection per request; GitHub-hosted runner; timings include network, TLS, server/worker queues.

| Endpoint | TTFB p50 ms | TTFB p95 ms | PHP p50 ms | WP bootstrap p50 ms |
|---|---:|---:|---:|---:|
| WP minimal Posts | 1873 | 2976 | 1183.71 | 1162.52 |
| WP public Post search | 1848 | 2754 | 1192.68 | 1141.13 |
| Astro category SSR | 2887 | 7550 | — | — |
| Astro search SSR | 2130 | 3235 | — | — |

- Fresh pre-wave category baseline [#46237960873](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46237960873): p50 **4114 -> 2887 ms (-29.8%)**, p95 **8911 -> 7550 ms (-15.3%)**. Independent pre-Astro cohort #46238141136 was p50 4284/p95 8944ms. Earlier reported n=20 p50 4511ms is historical, not the fresh comparison.
- Independent category follow-up [#46239122102](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239122102) also 20/20 HTTP 200, p50 2830/p95 7769ms.
- Agent/bootstrap benefit is modest: minimal Posts PHP p50 **1235.15 -> 1183.71 ms**, ~51ms (~4%). Before phase profile [#46238585677](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238585677): plugin stage 214.36ms, init 386.30ms; final 194.82ms / 336.17ms. Pre-probe/core+earlier-MU time remains ~426ms; rest_api_init ~146ms. Phase medians do not necessarily sum to median total.
- Search REST is broadly similar to the prior optimized cohort (1894 -> 1848ms p50). Search SSR latest p50 **2130ms**, vs historical 1658ms, so **do not claim an additional search speedup or a proven latency non-regression**. No functional search failure; time/load/network are uncontrolled across independent cohorts.

### Failure evidence and final public acceptance
- First post-Astro benchmark [#46238633073](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238633073) FAIL: 19/20 HTTP 200, one HTTP 500, p50 4935/p95 12135ms among successes. First browser QA [#46238631539](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46238631539) had nine views PASS then company mobile HTTP 500. Automatic 464-photo QA overlapped then; overlap is observed, **not a proven cause** of the 500.
- Subsequent isolated benchmark #46239122102 and final eighty-request cohort had zero HTTP failures. This does not prove intermittent 500s are eliminated permanently.
- Final [browser acceptance #46239735155](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239735155) **SUCCESS**: ten desktop/mobile views (1440/390), native numeric query oracle for ordered public Post slugs, page 2, search, equal-date annual reports, parent-only company archive, correct H1/canonical/language, pagination query preservation and no horizontal overflow. Legacy 301 and unknown-category 404 PASS. CMS writes=0. Screenshots are layout evidence, not a complete lazy-image loading audit.
- Automatic postdeploy SSR #46238579499 and homepage/search #46238579437 SUCCESS; original 464-photo gallery QA #46238579438 eventually SUCCESS.

### Remaining concrete work
1. Category p95 **7.55s** and ~1.16s WordPress bootstrap remain. API <500ms and SSR p95 <1s targets are **not reached**; do not mark the wider goal DONE or claim hosting/SQL is definitively at fault.
2. Next instrument opt-in **Astro-side Server-Timing per registry / selected SEO / Posts request and local transformation** on the actual category route. Correlate the slow p95 samples; existing PHP-only metrics cannot attribute a slow Astro request to its individual upstream fetches. Preserve default output, SSR, SEO, cache and native numeric filtering.
3. Profile the actual full category Posts request with featured media and pse_perf=1, not only the minimal _fields fixture; compare handler/boot time and SQL timing aggregates before further changes.
4. Continue deeper core/early-MU/init/REST-hook profiling or host PHP-FPM/slow-query metrics if available. Query count is not SQL duration. Do not strip required ACF/Yoast or change cache/data/build architecture by assumption.


## Additional upstream/runtime verification — 2026-11-29 15:00:00 Asia/Ho_Chi_Minh

- Actual category upstream cohort [#46239999088](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239999088) **SUCCESS, 60/60 HTTP 200**, 20 per real request shape:
  | Endpoint | TTFB p50/p95 ms | PHP p50 ms | Bootstrap p50 ms | Callback p50 ms |
  |---|---:|---:|---:|---:|
  | Full category Posts, 12 records + featured media | 2205 / 3048 | 1458.58 | 1152.78 | 284.90 |
  | Lightweight category registry | 1687 / 1877 | 1148.22 | 1141.62 | 6.60 |
  | Selected category + Yoast SEO | 1726 / 2230 | 1190.77 | 1147.19 | 39.91 |
  Bootstrap dominates all three actual upstream paths. Full Posts callback has a separate ~285ms cost; do not confuse the minimal 22ms fixture with this actual listing.
- Safe opt-in runtime metadata added only to existing pse_perf=1 Server-Timing. PHP current master **51c8fbcc7794dae5ec551b06acefc83fcddcb437**, existing offline regression [#46240068326](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46240068326) SUCCESS. Exact one-file checksum FTPS + trailing read-only ACF QA [#46240255436](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46240255436) SUCCESS. Normal JSON and normal request headers unchanged; no Astro rebuild.
- Runtime verification [#46240333330](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46240333330): **20/20 HTTP 200; OPcache ENABLED, PHP SAPI fpm-fcgi, 1495 included files**. No missing-OPcache diagnosis and no PHP/hosting/cache configuration change. Cohort includes possible overlap with trailing ACF QA and is for runtime-state verification; retain the isolated 80-request cohort as final speed comparison.
- Bounded, metadata-only fatal-log check [#46240069199](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46240069199) completed: frontend error_log / error.log / node-error.log unavailable to configured FTP account (error_perm); WordPress debug.log available but the fatal entries seen in its bounded tail are from September, not the current 500. No current cause established from those logs. No credentials, SQL text or log bodies published.
- Current stable source: Astro **bf914903dcccfe6f3dcd043d683a6b8ede554e27** / PHP **51c8fbcc7794dae5ec551b06acefc83fcddcb437**.
- Next work remains opt-in per-fetch Astro timing to explain category p95, and finer early-MU/init/REST-hook or host PHP-FPM/SQL-duration profiling. OPcache is already on. Preserve functional contracts, do not promise the <500ms/<1s objectives are met, and do not label inaccessible Node/server logs as evidence of hosting failure.
