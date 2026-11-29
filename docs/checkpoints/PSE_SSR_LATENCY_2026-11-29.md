# PSE — SSR latency investigation (2026-11-29, Asia/Ho_Chi_Minh)

## Scope and evidence
- Project PSE only: frontend `ngocnhanvo/psevn-astro@master`, WordPress `ngocnhanvo/psevn-php@master`, read-only Actions `ngocnhanvo/psevn-actions@main`.
- Rules: `ngocnhanvo/knowledge@main`; code mode `auto-build`, source gateway `bypass`.
- **NO frontend/backend code changes, NO WordPress writes, NO Astro build/deploy, NO database changes.** Two bounded production GET audits from GitHub-hosted runners.
- News & WordPress REST audit [#46209258003](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209258003) **SUCCESS**, run SHA `784f2595fb082744c9fe3437819405ce982614a6`.
- Expanded 10-endpoint comparison [#46209431804](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209431804) **SUCCESS** / 20 HTTP 200 responses. Script `scripts/pse-ssr-expanded-latency-audit.mjs`, workflow `.github/workflows/pse-ssr-expanded-latency-audit.yml`; artifacts `pse-ssr-expanded-latency-evidence`. Run SHA `6bd08996c891d643ae96fddabc9ce06044b3ae39`.
- Timing is observed network-to-first-response/header, including cross-host network and PHP/bootstrap/query/serialization where applicable; **not isolated MySQL execution**. No `Server-Timing`, `Age`, or useful HTML cache metadata exposed.

## New production results (2026-11-29)

| Route | First TTFB (ms) | Second TTFB (ms) | Status |
|---|---:|---:|---|
| Static homepage `/` | 1940 | 750 | 200,200 |
| SSR news archive `/tin-tuc-su-kien` | 13016 | 2720 | 200,200 |
| SSR news category `/tin-tuc-su-kien/tin-tong-hop` | 4154 | 5981 | 200,200 |
| SSR verified article `/trao-tang-200-phan-qua-tet-cho-nguoi-ngheo` | 8395 | 3153 | 200,200 |
| SSR products `/san-pham` | 791 | 783 | 200,200 |
| SSR product category `/san-pham/huu-co-phu-my` | 768 | 763 | 200,200 |
| SSR search `/tim-kiem?q=phu%20my` | 4520 | 5447 | 200,200 |
| WP search API `/wp-json/pse/v1/post-search` same query | 4381 | 4525 | 200,200 |
| WP selected category SEO | 4363 | 2407 | 200,200 |
| WP related article API | 2812 | 3376 | 200,200 |

Independent earlier same-day audit [#46209258003](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209258003):
- News all `3422/3377 ms`, category tin-tong-hop `5478 ms`;
- category thi-truong `4968/4540 ms`, bao-cao `5208/3922 ms`, co-dong `4362/5658 ms`;
- WP category registry `3228/2591 ms`, WP posts _embed `2515/3006 ms`, WP minimal posts `1974/1960 ms`.
- No false percent improvement vs October: previous October samples had category registry about `1225–1354 ms`, full posts `1311–1595 ms`, October headline detail ~`1818–1865 ms`. Intermittent spikes existed already.

## Verified source-level latency contributors
1. `psevn-astro/src/pages/ssr/posts/[slug]/[page].astro` loads disk caches then WordPress categories and selected SEO metadata, then posts (filtered archive serial stages). Unfiltered archive parallelizes categories and posts already; do **not** regress this.
2. `src/lib/wordpress/categories/index.ts` intentionally requests a lightweight all-categories registry without Yoast. Selected SEO requires separate slug API; retrieving full Yoast metadata for all categories previously was extremely slow. Do **not** naively replace this with a heavy all-category request.
3. `src/lib/wordpress/posts/index.ts` fetches native WP `_embed=true` for cards, and PHP custom related article API for detail. `psevn-php/wp-content/themes/vibe-code-theme/inc/post/endpoint_post.php` performs a current-post query, translation lookup, up to 3 `WP_Query` calls and internal REST conversion.
4. `src/lib/wordpress/cache_dist.ts` does synchronous `fs.readFileSync/JSON.parse` for `cms-common.json` + `cms-products.json` on SSR, and page JSON. Product SSR also filters/sorts products per request; measured product response ~0.76–0.79s so currently not primary bottleneck.
5. `src/pages/tim-kiem.astro` waits for `/wp-json/pse/v1/post-search` live on each query. PHP `wp-content/mu-plugins/pse-published-post-search.php` uses contains search `LIKE '%term%'` across four text fields `post_title/post_name/post_excerpt/post_content` with `no_found_rows=false` for totals; possible DB work, but API 4.38–4.53s is **not** proof query alone takes 4s.
6. `src/astroreact/navigation.ts` delays navigation 120ms before `window.location.assign`, while `PageTransition.astro` displays full-screen loading layer. Secondary perceived latency, far less than WP backend delay.
7. WordPress has existing mu-plugin `disable-plugins-for-api.php` for lightweight GET handling. Do **not** claim all plugins always load.
8. `astro.config.mjs` uses `output:'static'` + per-SSR route `prerender=false`, Astro node adapter; preserve hybrid architecture/SSR news.

## Conclusion & safe prioritized next changes (not implemented)
- **Confirmed:** sluggishness is concentrated in WordPress-backed SSR news/search/detail. Product SSR from local JSON is much quicker. Backend REST latency dominates many news and search routes; request spikes can be severe.
- **Not proven:** isolated SQL time, PHP bootstrap time, Node CPU/GC contention, user-device actual Core Web Vitals; only 2 samples each, no percentile or stress-test claim.
- First profile backend server timings (bootstrap, REST callback, SQL query count/slow query; PHP/MySQL slow log, without secrets/PII) and Node SSR cache parsing/timing; correlate slow versus fast requests.
- Examine narrow caching/revalidation of lightweight WordPress category registry, selected taxonomy SEO and popular GET listing endpoints with content/category update invalidation; preserve freshness for posts and live search (avoid shared query cache leaks).
- For post listings, audit actual fields required before modifying `_embed`; for search, EXPLAIN/Query Monitor on authorized environment before suggesting indexes or FULLTEXT; `%term%` generally cannot use normal B-tree index efficiently.
- Remove/reduce 120ms navigation delay only after UI QA; optional easy perceived responsiveness improvement, not fundamental backend repair.
- Compare measured before/after with same routes, 200/canonical/SEO + browser UI regression; do not SSG news or change architecture merely to mask delays.

## Work state
- Read-only multi-route diagnosis **DONE**; code optimization / SQL profiling / deployment **NOT REQUESTED / NOT DONE**.
- Source files unchanged. Only read-only audit runner and this checkpoint were added to `psevn-actions@main`.
