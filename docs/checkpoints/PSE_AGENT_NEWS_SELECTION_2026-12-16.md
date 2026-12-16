# PSE Agent — tin mới nhất chọn số / lọc danh mục — 16/12/2026

## Phạm vi
- Xóa nhãn UI "Tất cả các mẫu" khỏi danh sách loại phân bón trả lời bởi Agent; không sửa taxonomy/WooCommerce.
- Với yêu cầu "tóm tắt nội dung của tin tức mới nhất": LLM2 trình bày danh sách nhiều bài cùng ngày bằng số thứ tự, hỏi người dùng chọn số (không lặp tiêu đề trong CTA).
- Lượt sau chỉ nhập "2" hoặc "bài số 2": giữ đầy đủ mapping link/tựa bài trước đó dù lịch sử rút gọn 420 ký tự; để LLM1 tra cứu bài cụ thể, LLM2 tổng hợp nội dung đã xuất bản.
- Giữ mandatory LLM2 cho mọi câu trả lời; không fallback PHP/direct.

## Source
PHP `ngocnhanvo/psevn-php@master 7e16b0178cbe7aac7f79b838ee21dddc7c03afb7`.
Files: `Core/Context.php`, `Core/AgentSynthesisPrompt.php`, `Core/KnowledgeAwarePlanner.php`, `Skills/ProductSkill.php`.
Test: `tests/pse-latest-news-list.php`, `tests/pse-numbered-news-followup.php` (bổ sung).

## CI / release
- Source CI [#49578608724](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49578608724), rerun PHP job `153011422496`: PASS numbered news CTA, choice 2/3, invalid choice, stale history, filter label, mandatory LLM2.
- First FTPS preflight [#49676049739](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49676049739) safely blocked on 85% drift (prompt 81.75%), **no writes**.
- Source provenance: production `AgentSynthesisPrompt.php` Git blob `7fdec0a15c311ecca13465576b9e76fcfc440845` equals reviewed PHP source at commit `c501d8c074547f1cafbeeef907db71c517e391f9`. Candidate blob `6a1df2a2f7d7bcee05faac4c532354e47a0ad456` only adds mandatory LLM2 and news/filter constraints. Exact-pair, one-scope exception; no general relaxation.
- Independent read-only FTPS preflight [#49676288423](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49676288423): PASS 4/4 expected existing remote files, exact old/new prompt lineage, all other files >= 0.94 similarity, 0 writes, anonymous history 401.
- Production PHP [#49676437966](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49676437966) SUCCESS: installed 4 changed Agent files, preserved 4 private rollback backups, remote checksum readback **4/4**, WP unauth history HTTP **401**. No Astro build, CMS content or RAG index writes.

## Live answer quality
- [#49676840426](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49676840426): live production category question **PASS** (no UI filter label), latest-news-summary choice **FAIL** `synthesis_failed` (LLM2 response unavailable), exact synthetic session permanent cleanup PASS. No customer session modified.
- [#49677278003](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49677278003): targeted latest-summary recheck also `synthesis_failed`, both Planner (`groq/openai/gpt-oss-120b`) and Response (`gemini/gemini-3.5-flash-lite`) registered **HTTP 200** in the admin attempt trace; therefore this is NOT proven to be a quota/auth HTTP error. Exact synthetic session cleanup PASS.
- [#49677818511](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49677818511): authenticated regression event trace shows Planner Groq HTTP 200 / `finish_reason=stop` and Synthesis Gemini HTTP 200 / `finish_reason=STOP`, with no failed network request and no `synthesis_failed` event emitted by the provider-routing layer. Nonetheless the Agent returned `status:error/code:synthesis_failed`. This narrows failure to acceptance/postprocessing or a model-generated failure sentinel, but exact `llm2_failed` policy reason is not exposed by current sanitized regression event allowlist. No unauthorized direct PHP fallback; disposable session permanently deleted, CLEANUP PASS. Do NOT attribute this to API quota/401 without evidence.
- Current source/deploy contract is PASS. **LIVE_PARTIAL**, because the full latest-news CTA and numeric follow-up are not yet independently verified on working model output. The authenticated regression diagnostics probe will distinguish empty model text from a post-synthesis safety-gate rejection; do not silently fall back to PHP or skip LLM2.

## Đợt tiếp tục 16/12 — nguồn bài số 2 & bảo toàn thứ tự
- **Nguyên nhân LIVE đã chứng minh:** Production diagnostic [#49694258661](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49694258661) cho thấy `source_integrity` dù LLM1+LLM2 đều HTTP200. Source guard cũ coi số thứ tự 1/2/3 do LLM2 định dạng là số liệu mới, bác câu trả lời đúng. Không phải sự cố API credential/quota.
- **Khắc phục:** `Agent.php` cho phép ordinal đúng nguồn và CTA chọn số, chỉ khi câu hỏi là tóm tắt tin mới nhất; số liệu, ngày và URL ngoài nguồn vẫn bị từ chối. `KnowledgeAwarePlanner.php` truyền đúng permalink bài được chọn; `KnowledgeSearchSkill.php` đọc chính xác một WordPress Post qua permalink đã xác minh (published, post type, product_lang), không truy xuất theo độ giống headline, không nhặt bài nháp / sai locale / link sai. Không bỏ qua LLM Phản hồi.
- **PHP source:** `ngocnhanvo/psevn-php@master 1da666c6d1111fa11d654e6eae47f3ed35a5f709`. Source regression rerun `ngocnhanvo/psevn-actions` [#49578608724](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49578608724) job `153077484039` PASS: `PSE_NUMBERED_NEWS_SOURCE_GUARD`, `NUMBERED_NEWS_SOURCE_BOUND_PUBLISHED_ARTICLE_BODY`, `NUMBERED_NEWS_NO_LOCALE_NO_ARTICLE_LEAK`, `PSE_MANDATORY_LLM2_GATE`, `PSE_MANDATORY_LLM2_FAIL_CLOSED`.
- **Production preflight [#49695065771](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49695065771):** 6 tệp, 3 matched + 3 delta đều >85% similarity, no-write, HTTP401 unauth history. **Production FTPS [#49695235705](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49695235705): SUCCESS** 3 modified, 3 already matched, private rollback 3 backups, post-deploy checksum readback **6/6**, unauth history HTTP401. NO Astro build, NO CMS/index writes.
- **Independent live acceptance [#49695628659](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49695628659): RUNNING at this checkpoint.** Three-turn production disposable session: category -> numbered latest news -> choice 2 with exact one published WordPress body + final summary. Must verify full QA and exact-session cleanup before marking DONE; on failure preserve code and reason instead of labeling complete.
