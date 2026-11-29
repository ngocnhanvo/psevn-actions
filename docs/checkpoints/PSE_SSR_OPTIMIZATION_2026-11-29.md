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
