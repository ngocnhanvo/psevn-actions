# PSE WordPress/PHP-FPM and Astro SSR latency — 2026-12-04

Project: pse.vn. Frontend Astro: ngocnhanvo/psevn-astro@master. WordPress: ngocnhanvo/psevn-php@master. Actions: ngocnhanvo/psevn-actions@main.
Code mode auto-build; source gateway bypass. Preserve SEO taxonomy, SSR, content/database, production pipeline.

## Verified before this investigation
- PHP native category registry plugin-skip fastpath: source eb6a7721da05265bf81639bc9c97123f8ce72131; regression 874ab6c430b91229fc3c93e191d762efadd4e714; PHP head 7458aa5812cbe1332ca0ffc697f80717ba888bff before this session.
- Verified scoped production release: Actions #47291463716 PASS.
- 20x postrelease read-only measurements: #47291595436 PASS: category registry TTFB p50 2379ms (bootstrap 1663ms), selected SEO category 3316ms (boot 2545ms; callback 90ms), Astro category SSR 4846ms. Before category fastpath: #47288422055 baseline registry 7767ms, selected SEO 3581ms, Astro SSR 4366ms; baseline run overall failed due non-200 category samples, do not call baseline PASS.

## New production measurements
- Read-only 80x profiler #47295537476 SUCCESS, 20/20 HTTP 200 per endpoint. TTFB p50/p95: minimal WP posts 3376/3981ms, full WP posts with featured media 3991/6604ms, selected category SEO 3362/4344ms, Astro SSR 5511/6852ms.
- Full WP posts: PHP p50 3017ms; boot 2356ms; REST callback 661ms; 65 counted SQL queries; ~100085 response bytes; 1564 PHP included files. Minimal posts: PHP p50 2330ms; 11 SQL queries; 2438 bytes; 1498 files. Selected SEO: PHP p50 2496ms; boot 2395ms; callback 88ms; 8 queries; 1555 included files. SQL count does not indicate SQL execution duration.
- Timings are not a controlled A/B comparison; read-only profiler briefly overlapped an independently scheduled Joomla migration #47296000634, and hosting load/network may vary.
- Astro category page uses parallel categories registry, selected-category SEO and 12 Posts requests; isPreview image processing avoids Sharp/download. No Astro code edited.

## Evidence: PHP-FPM OPcache not loaded
- Added restricted diagnostic-only Server-Timing to PHP MU-plugin wp-content/mu-plugins/pse-published-post-search.php, commit a6204423f521956ecb5206d01bb889810e4d01f3; offline regression commit e6eaf49e80e29d49df930d31924e2fcb04e68e31 (PHP master HEAD).
- Deployment from existing one-file REST perf scope via .pse-php-live-release-request: Actions #47296533512. Job wordpress-php id 144917353919: SUCCESS. Tests/PHP lint PASS, FTPS TLS/identity/docroot PASS, sha256 verified PASS, no Astro build PASS.
- Overall workflow #47296533512: FAILURE because separate acf-routing-readonly-qa Playwright job 144917680645 timed out after 60 seconds opening /wp-admin/post.php?post=78287&action=edit, despite successful admin authentication. This is not an FTPS deployment failure; do not claim overall workflow PASS.
- Postdeploy read-only 20x #47296769731: SUCCESS; all 20 HTTP 200. Every sample: php_sapi=fpm-fcgi; php_opcache=unavailable; php_opcache_extension=absent; php_opcache_ini=unknown. Selected SEO TTFB p50/p95 4054/5778ms, bootstrap 2675ms, 1555 included files.
- Grounded conclusion: the PHP-FPM execution context serving admin.pse.vn lacks loaded Zend OPcache; repeated compilation of large WordPress+plugin stack is a plausible major contributor to slow bootstrap. Not proven to be the sole cause; plugin hooks, SQL work, shared CPU/disk, FPM queue still require host-side profiling. Do not say php.ini opcache.enable=0; it is unknown.

## Next actions / acceptance
1. Hosting operator verifies correct PHP-FPM pool for admin.pse.vn and installs/enables compatible Zend OPcache extension, confirms loaded and opcache.enable=1 in that pool, restarts/reloads FPM as appropriate with rollback. No WordPress/PHP source-level workaround can load an absent Zend extension for the FPM workers.
2. Re-run the existing bounded read-only profiler with unchanged parameters, preferably outside Joomla migration, compare p50/p95 and WP boot phase, maintain content/SEO parity.
3. If WP full Posts still expensive, use host-side FPM slowlog, PHP profiler and SQL slow query/EXPLAIN to separate plugin hooks, SQL cost and FPM queue. Consider carefully scoped code optimization only with evidence and regression tests; do not remove Yoast/ACF needed for SEO/posts, or change SSR/caching architecture without approval.
4. Re-run separately failed Playwright ACF editor QA if practical after hosting recovery, and distinguish job PASS from full workflow PASS.
Status: PARTIAL — missing Zend OPcache confirmed; user/operator host intervention pending; no actual SSR latency reduction yet.

Evidence links:
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/47295537476
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296533512
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296769731
- https://github.com/ngocnhanvo/psevn-php/commit/a6204423f521956ecb5206d01bb889810e4d01f3
- https://github.com/ngocnhanvo/psevn-php/commit/e6eaf49e80e29d49df930d31924e2fcb04e68e31

## Update — hosting enabled Zend OPcache, production re-verification (2026-12-04 15:35 Asia/Ho_Chi_Minh)

The previous finding "Zend OPcache absent" above is a **historical pre-hosting state**, now superseded by direct post-hosting verification. No PHP/Astro source changes or production deploy were made in this verification.

- **PASS** read-only profiler [run 47296769731 attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296769731/attempts/2), job 144922333892: 20/20 selected SEO category responses HTTP 200. Every WP sample from live `admin.pse.vn` reports `php_sapi=fpm-fcgi`, `php_opcache=enabled`, `php_opcache_extension=present`, `php_opcache_ini=on`. Before hosting: the same job attempt 1 had `unavailable/absent/unknown` for all 20 samples. Selected SEO p50 TTFB 4054ms before versus 2208ms after (-45.5%); WordPress bootstrap p50 2675ms before versus 881.49ms after (-67.1%). p95 TTFB 5778ms versus 3191ms.
- **PASS** extended unchanged read-only four-endpoint profiler [run 47295537476 attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47295537476/attempts/2), job 144923091154: 80/80 HTTP 200. All 60 WordPress responses report `enabled/present/on`. The other 20 Astro responses are not PHP diagnostic responses.
- Controlled sample-set comparison with this workflow's earlier successful attempt 1 (p50/p95 TTFB, milliseconds):

| Endpoint | Before p50 | After p50 | Before p95 | After p95 |
|---|---:|---:|---:|---:|
| WP minimal posts | 3376 | 2050 | 3981 | 2822 |
| WP full category posts (12 with featured media) | 3991 | 2385 | 6604 | 2927 |
| WP selected category SEO | 3362 | 1630 | 4344 | 1968 |
| Astro SSR /tin-tuc-su-kien/tin-tong-hop | 5511 | 3419 | 6852 | 4197 |

- WordPress full posts PHP bootstrap p50 2356.26ms → 907.42ms, PHP p50 3016.81ms → 1432.10ms, callback p50 660.92ms → 564.81ms. Full Posts remains the highest-overhead WP call in the measured routes.
- These are sequential GETs from a GitHub-hosted runner at different times, not randomized controlled A/B; network/hosting load varies. Measurements strongly support OPcache benefit, but not an exact causal performance multiplier. No functional SQL/per-post content parity was asserted solely from HTTP 200.
- **Status:** Hosting OPcache installation and live presence ENABLED/PASS; SSR p50 performance improved substantially, though 3419ms remains nontrivial. Optional next phase if further optimization is requested: sample remaining latency outside `wp_php`, full-post callback/SQL timings and Astro route path, respecting SSR/SEO. The earlier unrelated ACF Playwright job failure remains separately unresolved.

## Update — HDD-conscious SSR I/O optimization deployed (2026-12-04, production)

### Source and scope
- Astro `ngocnhanvo/psevn-astro@master` final HEAD `ed472ee8c5533b18baf2de4c3a54524a96ac9326`. Reused `getCacheData(avas, basename, 'default', false)` for Post archive, Post detail and published-Post search routes; all other callers retain the default product snapshot loading behavior. No cache invalidation, SSR/SEO, PHP or DB changes.
- Before change, `getCacheData` always opened and JSON-parsed both `client/data/cms-common.json` and `client/data/cms-products.json` for public pages. These three news-only routes do not consume `data_products`, so skipping `cms-products.json` removes one unnecessary HDD file read and full JSON parse per SSR request. The common CMS snapshot and productCategory metadata remain unchanged. Actual byte size and disk seek savings were not directly measured.
- Source commits: `44554b7`, `b5bf590`, `867d23d`, `ffa6eee`, `8706071`, `aaaef6b`, `ed472ee`.
- Offline CI [#47300486866 attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47300486866/attempts/2) PASS 160/160 test files, source `ffa6eee`; final [#47301780312](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47301780312) PASS 160/160 test files with source `ed472ee`. Includes `cache_dist.news-io.test.ts` proving unreadable `cms-products.json` is ignored only for news route calls, while default product loading still throws on bad data.

### Release and live state
- Authenticated WordPress Build Website release request [#47300879453](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47300879453) PASS (first news archive scope); WordPress subsequently reported VPS build, deploy and production check SUCCESS, request ID `a6946c03-641d-4bbd-866d-7c7bee9bd94f`.
- Final scope [#47301955233](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47301955233) PASS for authenticated WordPress Build Website acceptance. Separate read-only WP-admin follow-up [#47104900206 attempt 3](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47104900206/attempts/3) confirms `PSE_WP_BUILD_STATUS_CHECK=success`, no active lock, final request `790b2b09-15e3-4ea2-8e3e-888fa0a22bd4` and message "VPS đã build, deploy và kiểm tra production thành công." GitHub-hosted legacy rollback deploy was NOT used.
- First postrelease read-only performance run [#47301317520](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47301317520) PASS 40/40: Astro SSR Tin tổng hợp p50/p95 2709/3585ms vs prior 3419/4197ms, WP full Posts 2483/3367ms vs prior 2385/2927ms. This suggests savings outside WP HTTP backend but is not a controlled causal A/B.
- Final source postrelease first read-only run [#47302369471 attempt 1](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47302369471) FAILED overall: 1 of 20 full WP Posts GETs timed out at 25s (curl exit 28, HTTP status 0); all 40 Astro SSR category/search requests returned HTTP 200. p50 category SSR 3068ms, search SSR 2164ms. Do not call this run PASS.
- Bounded exact rerun [#47302369471 attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47302369471/attempts/2) PASS 60/60 HTTP 200. WordPress full Posts p50/p95=3047/3750ms (PHP p50 1554ms, boot 979ms, callback 639ms), Astro category SSR p50/p95=2987/3788ms, Astro search SSR p50/p95=2562/3280ms. Historical pre-HDD-source-change category SSR baseline from OPcache-enabled [#47295537476 attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47295537476/attempts/2) was 3419/4197ms. Relative p50 change -12.6% in current run, but do not claim exact causality: WP full Posts p50 actually worsened over these separate runs and network/server load varies.
- Read-only API comparison [#47299451582](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47299451582) showed REST `_fields` projection reducing response ~100KB -> ~88KB but no meaningful reduction in PHP duration or 65 counted SQL queries. [#47299855794](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47299855794) found no SQL count/response-size reduction by removing `_embed` in the measured endpoint. Neither idea was deployed.

### Follow-up opportunities (not included in this scoped deploy)
- Profile sporadic WordPress 25-second timeout and PHP-FPM waiting/worker saturation, SQL actual timings, IOPS/iowait, MySQL slowlog, and disk queue on HDD during concurrent Joomla migration; 65 query **count** does not identify slow queries.
- Do not add filesystem page caches on HDD or turn off ACF/Yoast, change SEO/category selection or switch news SSR to SSG without separate evidence and architecture approval. Persistent RAM object-cache/Redis is an infrastructure option for hosting evaluation, not a deployed code change. Consider HDD -> SSD/NVMe if I/O pressure confirmed.
- The former separate ACF wp-admin Playwright 60s timeout from PHP release is unrelated and still not revalidated here.

Scoped change status: **DEPLOYED / SOURCE CI PASS / POSTRELEASE RERUN PASS**; one transient backend timeout remains an investigation lead, not a regression confidently attributable to Astro.
