# PSE Hybrid RAG hosting capacity preflight — 2026-12-13

## Scope and evidence

- Owner request: determine whether current pse.vn hosting can run local semantic embeddings / neural reranker, and what needs installation. **Audit only — no AI deployment.**
- WordPress origin derived from private `WC_URL`; Astro origin from `WC_URL_CLIENT`.
- Independent authenticated Site Health + TLS FTPS read-only Actions run: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49026669182 — **SUCCESS**.
- Source scripts: `scripts/pse-rag-hosting-capacity-audit.mjs`, `scripts/pse-rag-hosting-ftps-audit.py`; workflow `.github/workflows/pse-rag-hosting-capacity-audit.yml`.

## Measured on live WordPress hosting

| Metric | Observed |
| --- | --- |
| PHP version | 8.3.37 |
| PHP handler | FPM-FCGI |
| PHP memory_limit | 256M per request/process |
| PHP time_limit | 30 seconds |
| Server OS/architecture | Linux x86-64; kernel 4.18.0-553.el8_10.x86_64 |
| FTPS read-only access to WordPress and Astro roots | PASS |
| Existing WordPress BM25 indexed records | 124 |
| BM25 Vietnamese chunks | 267 |
| Compressed `search-vi.json.gz` size | 104298 bytes (~102 KiB) |
| English BM25 index | Not accessible/present at configured index directory |

These are PHP limits, **not** evidence of total physical/virtual CPU/RAM, disk quota or SSH capabilities.
The existing RAG uses a private local BM25 JSON.gz index and published WordPress data; not semantic vectors or a neural reranker.

## Suitability conclusion

- **Current BM25 and tiny hybrid fusion/vector scoring:** feasible within the existing WordPress runtime if embeddings have already been computed; an example 267 x 384 float32 vector matrix is ~0.39 MiB raw, excluding metadata. Qdrant not necessary at this size.
- **Running transformer embeddings and cross-encoder neural reranking inside WordPress PHP requests:** not recommended under PHP 256M and 30s limits. Not proven impossible in every configuration, but unsafe to treat as production-ready.
- **Local continuous inference service on the shared hosting:** UNKNOWN. Need provider/SSH-confirmed ability to run a separate long-lived process and spare host CPU/RAM; FTP and Site Health cannot measure this.
- **VPS Build worker:** its existence does not prove dedicated spare capacity/long-running service permissions or safe co-location. Require isolated monitoring/benchmark before production inference.
- Additional cost can remain zero in external API/subscription only if the owner already has sufficient isolated CPU/RAM/storage and local inference is supported; hardware costs are not verified.

## Installation choices

1. **No additional hosting process:** keep BM25 and add LLM-mediated rewrite/evidence ranking using the existing AI service. Uses additional generation tokens; not true vector semantic retrieval.
2. **Real hybrid semantic:** on separately authorized Linux VPS (or hosting only after capability proof), install Python 3.10+/venv, FastEmbed or ONNX Runtime, CPU-capable multilingual embedding model, optional ONNX reranker, private bound HTTP service with authentication, supervised process/service, secure model storage, and scheduled index sync. Use small file/SQLite vector store initially rather than Qdrant for 267 chunks; maintain WordPress taxonomy/date/locale/ACL provenance, fallback to current BM25.
3. **Managed embedding API:** no local model installation but additional pay-per-embedding token charges, independent from chat model token use.

## Blocking verification for server-local inference acceptance

- Provider panel or SSH read-only measurement: vCPU quota, RAM total/free and existing workload peak, free disk, OS, Python/venv availability, user permissions for durable background service and port binding (no public exposure), Docker/systemd availability where needed, network controls.
- Benchmark multilingual retrieval quality/latency and rerank p50/p95 under actual concurrent traffic before production approval.
- Verify 124 indexed docs against all eligible published WordPress sources before generating embeddings; missing persisted `product_lang` has previously excluded published content.
- No package installed, no CMS record writes, no FTP uploads, no Astro build/deploy in this audit.
