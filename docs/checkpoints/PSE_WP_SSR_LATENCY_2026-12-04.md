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
