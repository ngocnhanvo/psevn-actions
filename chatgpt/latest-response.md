# ChatGPT latest response — PSE Agent fiscal RAG fix DONE
Date: 2026-12-13 (Asia/Ho_Chi_Minh)

## Completed user incident
User asked the PSE chatbox: "giúp tôi thông tin về Lợi nhuận trước thuế Lũy kế của 9 tháng đầu năm 2026". Original Agent incorrectly used an irrelevant 2011 conference article. This is now fixed and confirmed in production with both REST and streamed SSE responses.

**Verified official answer**: lợi nhuận trước thuế **lũy kế 9 tháng năm 2026 = 21.439.803.865 đồng** (approximately 21.44 tỷ); riêng quý 3/2026 = 7.557.996.989 đồng. Obtained from corrected PSE financial statement Q3 2026 PDF (publication/correction dated 05/11/2026). Numeric values independently verified both in income statement and cash flow statement. A prior third-party rounded number of 21,439,803 thousand VND was not used as authoritative data.

## Root causes and final fixes
1. Historical 2011 material was ranked ahead of the requested fiscal year/quarter. RAG now enforces exact fiscal year and Q3/9M evidence gate.
2. Public PDF attachments were not indexed because imported Media Library entries existed but had no `post_parent`. Indexed verified public local PDF links independently of attachment relationship, preventing duplicate sources and private-path reading. Index version **6** performs automatic backfill.
3. Public Q3 report PDFs extract broken Vietnamese glyphs through `pdftotext`. A runner-only OCR of the original *corrected* PDF created an immutable SHA256-bound private text sidecar at `.pse-rag-index/ocr/` outside webroot. No OCR dependencies or services installed on WordPress hosting.
4. Managed LLM reception Planner succeeded, but all configured synthesis LLMs were exhausted and emitted `synthesis_failed`. On that exact failure the Agent now returns a **narrow source-only fiscal answer** from corrected PDF when income-statement code-50 current 9M value and the cash-flow current 9M value agree. No unconfigured Gemini/Groq fallback; other questions still fail safely when data are not verified.
5. OCR letter loss is tolerated in source validation by checking column structure and independent matching numbers, not requiring exact textual spelling. Wrong year/quarter, disagreeing figures, unpublished source, absent PDF and other data remain ineligible.

## Repositories and evidence
- PSE PHP master: `ngocnhanvo/psevn-php@e66a30e3777891230c7ab800e6b1ecd149c4f760`.
- Verified OCR sidecar installed via GitHub Actions: [#49127954219](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49127954219) SUCCESS.
- Private production BM25 index v6 with corrected 9M/Q3 figures: [#49129525167](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49129525167) SUCCESS.
- Full PHP and Astro locale source QA, including broken-OCR/mismatch negative cases: [#49132097592](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132097592) SUCCESS.
- Latest four-file scoped PHP FTPS release (no Astro build): [#49132166992](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132166992) SUCCESS, including protected history safety.
- **Final live verification, JSON REST + chatbox SSE**: [#49132495122](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49132495122) SUCCESS. REST exact amount and corrected PDF citation PASS; SSE HTTP 200, event done, exact amount and corrected citation PASS. Both report no 2011 reference and synthetic chat-history cleanup success.

No WordPress posts were changed and no background/paid service was introduced. Client's 3-model configuration remains unchanged. The source-only answer is a carefully scoped fallback only when LLM synthesis is unavailable, not a general replacement for LLM.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — source CI, FTPS production release, real REST and real SSE verified.
