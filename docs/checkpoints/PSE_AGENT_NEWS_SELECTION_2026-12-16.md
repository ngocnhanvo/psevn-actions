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
- **Lịch sử tại thời điểm trước sửa:** LIVE_PARTIAL. Trạng thái này đã được thay thế bằng nghiệm thu DONE trong mục cuối bên dưới; không bỏ qua yêu cầu bắt buộc LLM2.

## Đợt tiếp tục 16/12 — nguồn bài số 2 & bảo toàn thứ tự
- **Nguyên nhân LIVE đã chứng minh:** Production diagnostic [#49694258661](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49694258661) cho thấy `source_integrity` dù LLM1+LLM2 đều HTTP200. Source guard cũ coi số thứ tự 1/2/3 do LLM2 định dạng là số liệu mới, bác câu trả lời đúng. Không phải sự cố API credential/quota.
- **Khắc phục:** `Agent.php` cho phép ordinal đúng nguồn và CTA chọn số, chỉ khi câu hỏi là tóm tắt tin mới nhất; số liệu, ngày và URL ngoài nguồn vẫn bị từ chối. `KnowledgeAwarePlanner.php` truyền đúng permalink bài được chọn; `KnowledgeSearchSkill.php` đọc chính xác một WordPress Post qua permalink đã xác minh (published, post type, product_lang), không truy xuất theo độ giống headline, không nhặt bài nháp / sai locale / link sai. Không bỏ qua LLM Phản hồi.
- **PHP source:** `ngocnhanvo/psevn-php@master 1da666c6d1111fa11d654e6eae47f3ed35a5f709`. Source regression rerun `ngocnhanvo/psevn-actions` [#49578608724](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49578608724) job `153077484039` PASS: `PSE_NUMBERED_NEWS_SOURCE_GUARD`, `NUMBERED_NEWS_SOURCE_BOUND_PUBLISHED_ARTICLE_BODY`, `NUMBERED_NEWS_NO_LOCALE_NO_ARTICLE_LEAK`, `PSE_MANDATORY_LLM2_GATE`, `PSE_MANDATORY_LLM2_FAIL_CLOSED`.
- **Production preflight [#49695065771](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49695065771):** 6 tệp, 3 matched + 3 delta đều >85% similarity, no-write, HTTP401 unauth history. **Production FTPS [#49695235705](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49695235705): SUCCESS** 3 modified, 3 already matched, private rollback 3 backups, post-deploy checksum readback **6/6**, unauth history HTTP401. NO Astro build, NO CMS/index writes.
- **Independent live acceptance [#49695628659](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49695628659) attempt đầu:** category PASS, latest news + numbered CTA PASS, nhưng `2` gặp LLM1 quota 429 / HTTP 503 nên lỗi `planner_failed`. Đã khắc phục và nghiệm thu ở đợt cuối dưới đây.


## Nghiệm thu CUỐI — DONE / 16-12-2026

- **Lượt chọn bài khi LLM Tiếp nhận gặp sự cố:** `ngocnhanvo/psevn-php@master 855e4b8292d51c8120c756f5a42ac762ca3f0b94` (`KnowledgeAwarePlanner.php`) vẫn **gọi thử LLM1**, kể cả khi provider 429/503. Chỉ khi thông điệp ngắn khớp chính xác một số của danh sách tin ngay trước đó mới khôi phục plan `knowledge.search` có `article_path` xác minh, **bắt buộc vẫn gọi LLM2**. Mọi truy vấn không có tham chiếu vẫn fail-closed. Không dùng PHP để tạo câu trả lời cuối.
- **Regression CI:** [source workflow #49578608724](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49578608724), job `153082005567` PASS `NUMBERED_NEWS_PLANNER_OUTAGE_EXACT_SOURCE_RECOVERY`, `NUMBERED_NEWS_UNRELATED_PLANNER_OUTAGE_STAYS_CLOSED`, `PSE_MANDATORY_LLM2_GATE` và `PSE_MANDATORY_LLM2_FAIL_CLOSED`.
- **Guarded WordPress FTPS [#49696328176](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49696328176): SUCCESS**, đúng 1 tệp cập nhật và 5 khớp sẵn, private rollback, readback **6/6**, HTTP **401** đối với lịch sử không đăng nhập, không build Astro, không ghi CMS/index.
- **WordPress production REST [#49697040709](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49697040709): LIVE_PASS**: câu hỏi phân bón không còn nhãn “Tất cả các mẫu”; câu hỏi tin mới nhất trả 3 bài với CTA chọn số; câu nối tiếp “2” đọc **chính xác 1 bài WordPress publish**, đúng permalink, cung cấp **1.478 ký tự bằng chứng** cho LLM2 và trả tóm tắt **762 ký tự** dẫn đúng nguồn. Cả 3 lượt đều có final từ model, không có fallback bỏ LLM2; cleanup đúng phiên thử PASS.
- **Lặp lại REST + kiểm tra giao diện công khai SSE [#49697593771](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49697593771): LIVE_PASS**: job `153086656104` SUCCESS, test admin LLM1/LLM2/hidden parity PASS, kiểm thử REST ba lượt PASS (summary 678 ký tự, source 1.478), và **Chrome trên https://pse.vn** có 3 bài/3 link cùng CTA, gửi “2” qua `/api/agent/chat-stream` nhận **tóm tắt 763 ký tự**, dẫn chính xác URL bài 2, không lặp lời mời chọn số. `PSE_NEWS_BROWSER_CLEANUP=PASS` và `PSE_NUMBERED_NEWS_LIVE_CLEANUP=PASS` — xóa vĩnh viễn phiên QA riêng, không động vào hội thoại khách hàng.
- **Phạm vi bảo toàn:** không thay đổi nội dung bài viết, WooCommerce taxonomy, LLM key/queue, RAG v7 index, WordPress schema hay Astro build. Bài tóm tắt chỉ lấy chứng cứ WordPress post publish cùng locale; dữ liệu nháp/sai locale/URL không tồn tại bị chặn. Kết quả nguồn và live đã đáp ứng đúng ba yêu cầu người dùng.

**TRẠNG THÁI CUỐI: DONE — CI_PASS + FTPS_DEPLOY_PASS + REST_LIVE_PASS + PUBLIC_SSE_CHROME_LIVE_PASS + QA_CLEANUP_PASS.**
