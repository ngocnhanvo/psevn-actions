# PSE WordPress managed LLM configuration — production checkpoint (2026-12-13)

## Owner goal

Copy the useful ESC LLM management interface into **PSE only**, replace inconvenient edits to `wp-config.php` with a protected WordPress Admin screen, preserve the current PSE multi-provider LLM health/failover/streaming and avoid new heavy services or automatic paid model calls. ESC is reference only. PSE does not yet have ESC's WordPress Admin authoring Agent, so only the two live public Agent stages are exposed.

## Source and implementation

- Target PHP `ngocnhanvo/psevn-php@master` SHA `0bcf0ee750eb4f95c9139d07ccccf8ee5b7cc074`.
- **Admin:** WordPress Tools → LLM của PSE Agent, `/wp-admin/tools.php?page=pse-agent-llm`; `manage_options` and WordPress admin-post nonce required to add/edit/delete a model, set independent priorities for Tiếp nhận (Planner) and Phản hồi (Synthesis), pause managed mode, or import legacy model configuration.
- **Encrypted vault:** `wp-content/mu-plugins/pse-ai-key-vault.php` uses sodium `crypto_secretbox`, file locking, private key material under the account's parent directory `.pse-ai-key-material/master.hex` and ciphertext under `.pse-ai-private/secrets.json`, **outside** `public_html`; no API keys stored in WordPress database or sent to the UI.
- **PSE LLM manager:** `wp-content/mu-plugins/pse-ai-llm-manager.php` creates model profiles and per-stage queues, supports Groq, Gemini, Cloudflare Workers AI, Cerebras, Cohere, OpenRouter and optional OpenAI API. New profiles are not used until explicitly attached and priorities saved; optional OpenAI API may carry provider fees when selected.
- **Current PSE runtime preserved:** `EscAgent\Core\LlmProviderConfig.php` reads encrypted managed settings only when both queues are activated, retains existing LlmRouter, provider quotas/health/cooldown, native WordPress streaming and PSE Agent behavior. If paused or no active managed settings, the original constants from `wp-config.php` still work.
- **Legacy migration:** uses PSE's actual legacy `LlmProviderConfig()->resources()` rather than assuming `ESC_AGENT_LLM_PROVIDERS` constant exists; handles Groq/Gemini/Cloudflare constants and explicit model pool. It stages profiles first and only switches runtime on explicit priority queue save; refuses unsupported active resources rather than silently dropping them.
- **OpenAI optional transport:** fixed endpoints and provider telemetry/streaming decoder handling in `OpenAICompatibleProviderClient.php`, `ProviderSseTransport.php`, `LlmTelemetry.php`, `ProviderSseDecoder.php`, no new runtime service.

## Tests and deployment

- Local isolated source-only CI [#49031069932](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031069932): **SUCCESS**. Encrypted file storage, no plaintext leakage, admin capability/nonce UI, legacy + explicit model imports, stage priority, provider mocks, quota, OpenAI SSE parsing, fallback tested without external provider calls.
- Final **scoped 7-file** FTPS deploy [#49031117013](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031117013): **SUCCESS**; six file updates plus one already-matching file; final independent remote check `matched=7`, missing/mismatched=0; all original files have private rollback snapshots, no Astro build or CMS post changes; unauthenticated history API 401/403 PASS.
- Production authenticated browser initial [#49031380300](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031380300): **SUCCESS**, HTTP 200, exact admin title, two configured stages, initial `active=false`, import button available and no API key exposure.
- Protected WordPress Admin import/activate [#49031474209](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031474209): **SUCCESS**; imported **5 active legacy model profiles**, 5 reception / 5 response, copied keys directly server-side into encrypted vault, verified authenticated redirect/save/reload, without any provider LLM calls.
- Independent authenticated post-migration read-only browser QA [#49031599378](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031599378): **SUCCESS**; `active=true`, two live queues, 5 model profiles, no exposed credentials, stable session/readback. Original `wp-config.php` remains untouched for rollback.

## Acceptance and limits

- **Requested Admin LLM management: SOURCE_PASS + FTPS_PASS + LIVE_ADMIN_PASS + MIGRATION_PASS.** Reconfiguring a model changes future PSE public chat without editing PHP configuration. No standalone deployment or Astro build.
- **Not included:** ESC-specific WordPress Admin AI authoring assistant and per-user context rules — PSE has no equivalent Agent; do not add inert third queue or grant capabilities. Not a fix for existing provider quotas/rate limits. The pre-existing full chatbot multi-turn browser regression still has timeout pressure and was not conflated with this Admin UI acceptance.
- **No new hosting service and no new API vendor enabled by default.** New model API usage may incur its own provider costs when an admin explicitly configures it.
- Do **not** remove live legacy provider constants from `wp-config.php` automatically; they remain a deliberate fallback and removing them must follow independent credential backup/change approval.

## Reproduce / rollback

- PSE UI: `https://admin.pse.vn/wp-admin/tools.php?page=pse-agent-llm` (authorized `manage_options`).
- In case of invalid managed configuration, use the Admin button “Quay lại cấu hình wp-config.php” to deactivate the managed pool; original constants remain unchanged.
- FTPS backups exist privately outside webroot from existing guard/release mechanism; no clearing vault or deleting model keys except explicit admin removal.
