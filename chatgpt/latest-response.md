# PSE Agent chatbox — đối chiếu với ESC (2026-12-12, Asia/Ho_Chi_Minh)

Project: pse.vn
Repositories: ngocnhanvo/psevn-astro@master, ngocnhanvo/psevn-php@master (read only).
Reference comparison: ngocnhanvo/escvn-astro@master, ngocnhanvo/escvn-php@master (read only).

**Kết luận:** PSE đã có Agent tra cứu thông tin doanh nghiệp bằng LLM + RAG trên website production, không còn ở giai đoạn demo. Tuy nhiên giao diện chatbox PSE đơn giản hơn ESC; chưa đạt parity chức năng/trải nghiệm với Agent chatbox công khai trên esc.vn.

PSE confirmed from source:
- Astro `PseAgentLauncher.astro` lazy-loads the chat only on click and shows skeleton immediately.
- `pseAgentPanel.ts` loads chat history, submits messages and clears history; safe Markdown link rendering and basic a11y.
- Astro POST `/api/agent/chat` is same-origin, cookie-session, POST JSON, non-streaming.
- PHP `esc-agent.php`, skill registry and LLM planner/synthesis, published WordPress knowledge retrieval; local PSE RAG indexes published pages/posts/products and can fall back to file-backed search.
- Production homepage visibly includes “Hỏi PSE”. Historic October 2026 PSE Agent live browser and PHP source-isolation QA passed, but new head was not re-run through live conversational semantics for this comparison.

ESC public Agent includes streaming chat, suggestion/flow buttons, copied message/conversation, textarea auto-grow, drag/resize, and domain/action-specific tools. These are missing from the PSE *currently used* public panel; the legacy ContactWidget file does not prove those features are used by the new PSE launcher.

ESC AI WordPress Admin Agent is a distinct product: latest documented v3 production QA PASS (run 48724068562), with company/per-user context, image/document attachments, model routing, WordPress-capability-scoped content actions. The equivalent Admin AI was not found in the inspected PSE integration.

Recommended PSE follow-up: prioritize public chat parity (streaming, suggestions, copy, multiline input, scroll behavior/mobile) while keeping lazy-load/security, then audit retrieval/citation quality for PSE pages, posts, TablePress/history and test with real Playwright conversational cases. Do not copy ESC domain/cart actions into PSE.

Sources:
- https://github.com/ngocnhanvo/psevn-astro/blob/master/src/astro/components/Tool/pseAgentPanel.ts
- https://github.com/ngocnhanvo/psevn-astro/blob/master/src/pages/api/agent/chat.ts
- https://github.com/ngocnhanvo/psevn-php/blob/master/wp-content/mu-plugins/pse-agent-rag.php
- https://github.com/ngocnhanvo/psevn-php/blob/master/docs/checkpoints/PSE_AGENT_FINAL_CURRENT_SITE_ISOLATION_20261028.md
- https://github.com/ngocnhanvo/escvn-astro/blob/master/src/astro/components/Tool/ContactWidget.astro
- https://github.com/ngocnhanvo/escvn-php/blob/master/docs/esc-ai-admin-agent/checkpoints/CURRENT.md

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
