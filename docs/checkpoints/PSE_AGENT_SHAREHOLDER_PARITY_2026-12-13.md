# PSE Agent shareholder latest documents — verified checkpoint (2026-12-13)

## Symptom and authoritative truth

- User question: `Tài liệu mới nhất dành cho cổ đông`.
- Canonical public archive: https://pse.vn/tin-tuc-su-kien/thong-tin-co-dong .
- Archive first six paths must be identical and in order to Agent's first six published links, not merely the same year or six valid URLs.
- Prior to repair, Agent started at 2026-10-19 and skipped the published 2026-11-17, 2026-11-12 and 2026-11-06 posts.

## Diagnosed cause

- WordPress public REST confirms the three missing Posts had `status=publish`, actual `post_date`, and category `1744` (`thong-tin-co-dong`).
- Native `lang=vi` filter with IDs `82508,82480,82558,76977` returned **only `76977`** despite all four ACF `product_lang` dropdowns displaying `{value:'vi',label:'Tiếng Việt'}`. ACF's displayed default is not proof of persisted/indexable metadata.
- `KnowledgeSearchSkill.php` correctly enforces exact `product_lang=vi`, category tree and published-date order. Keep that fail-closed guard; do not allow missing/foreign locale as fallback.

## Narrow production repair

- Guarded READ-ONLY admin preflight: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49025081152 — SUCCESS; verified exact post IDs, slugs, dates, category and real `lang=vi` mismatch.
- Guarded WordPress ACF metadata repair: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49025203214 — SUCCESS; persisted `product_lang=vi` for only `82508`, `82480`, `82558`; each write checked source signature and actual locale-query membership.
- Saved before/after report artifact, scoped control script `scripts/pse-shareholder-lang-metadata-repair.mjs`, marker `.pse-agent-shareholder-meta-request` and workflow `pse-shareholder-language-metadata.yml`.
- No article title/content/date/category changes. No PSE Astro/PHP source changes, no independent production build or FTP release.

## Live verification

- Independent public-site browser QA: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49025347992 — **SUCCESS**.
- Exact six archive permalink paths and exact six Agent permalink paths: **identical in order** (`SHAREHOLDER_ARCHIVE_PARITY=PASS`).
- General latest news check, full real Agent browser desktop/mobile, history/clear, SSE and test isolation: **PASS** (`PSE_AGENT_BROWSER_QA=PASS`).
- Expected first three IDs and dates: `82508` (2026-11-17), `82480` (2026-11-12), `82558` (2026-11-06). Do not parse the date-looking title `2026.08.13` as WordPress publication date.

## Regression guard

- `scripts/pse-agent-shareholder-parity-live-qa.mjs` gates browser QA against current live public archive first six links.
- `scripts/pse-agent-browser-live-qa.mjs` also asserts exact six-link parity during full Agent regression.
- Any future new post with default ACF locale but missing stored locale could cause the same issue; use the native WordPress `lang=vi` result and canonical archive parity to detect it, rather than weakening language isolation.
