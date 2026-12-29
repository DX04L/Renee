# TODO — V1
- [ ] 確認 Renee repo 登錄與 Project Anchor（未登錄前不自行編造 Repo Code/Document ID）。
- [x] Phase 0：GPT 排程主機實際透過 GitHub Connector 讀取合成 JSON（probe、2 筆候選、publishAllowed=false），不更動原三個排程；此 PASS 僅證明讀取能力。
- [x] Phase 1 pilot 選擇：台韓日新聞雷達（近五次完成中位耗時 213s；韓日生活 651s；週活動 483s；非 Token 實測）。
- [x] 台韓日代表性固定來源及熱搜 Source Registry、最小 RSS/API/HTML collector。
- [x] 正規化、增量、去重、快取、來源健康與 compact candidates；必要 fixture + 實際抓取 smoke。
- [x] 真實 RSS smoke：run 52455581709，6/6 來源成功，39 筆候選；3 項 unit tests 通過，未證實完整覆蓋/品質/Token。
- [x] main 即時自動刷新成功（run 52456229683），GitHub Connector 讀取 brief：2026-12-29 13:25 台北、39 筆、6/6 健康。17:35 一輪預定刷新尚待執行；正式 GPT 實際讀取在晚報驗收。
- [x] 一次性 A/B 已建立：2026-12-29 18:00 台北，原 Prompt 保留、附加 brief 讀取/驗證/fallback；原三排程不變。模型/推理設定未由工具公開，保留原指定偏好但不宣稱已驗證相同。
- [x] 12/29 18:00 B 讀到 13:25 過期資料，0 候選，fallback 成功，但 A/B 無效；移除試驗 cron 和 push 自動刷新，保留手動診斷入口。
- [x] 12/29 即時 GPT 開發環境執行：39 候選、6/6、9s、4 unit tests；台灣 Google News 429 時可用台視官方 RSS 一次備援；明確標示 degraded。
- [x] B 專屬視窗一次性 12/30 12:00 排程指令更新，固定程式版本 a91bfe3fdb4b5a7eca2e9fcbadbc27a1a7b03609，原時間及視窗不變，明示完整共同規格。
- [ ] 12/29 19:21 排程主機 smoke FAILED：Connector 成功讀取兩份原檔，但未完成 Python 實際執行及即時 RSS 驗證；無 exit code/runId。缺少何種執行能力尚未確認，不能宣稱 B 主機接通。需排程執行環境具體支援證據，不擅自新增服務或重試；B 若未驗證須標記失敗。
- [ ] 12/30 12:00 一次性 B 盲測（獨立視窗、禁止互讀答案及跨對話記憶）。
- [ ] 比較新舊品質及用量／代理指標，Owner 驗收後決定是否切換；未通過不擴建。
- [ ] 通過後再擴充韓日生活、每週活動，逐個驗收；原正式排程變更須 Owner 確認。
- [x] 程式版本 dd6f0a3a6c278795f3b0e8a35e46cc8ef288f38e；branch smoke 52456176987 PASS；主分支刷新 52456229683 PASS；完整與精簡 JSON 位元組減少約 35%（不是 Token 實測）。

- [x] 20:55、20:59、21:01 最小排程探針：Python runner 可執行，但 GitHub raw 與三個 RSS 網域 DNS 失敗。詳見 ON-DEMAND.md；停止重試，B 未達完整驗收。

- [x] 2026-12-29 Owner 改向：先寫好三套 Python 程式並共用一個引擎，GPT 串接之後再談。共用引擎放 DX04L/shared-engines `engines/news-intelligence`（候選分支），Renee 以固定版本複製；三個 profile 設定、離線 fixture 與測試完成（shared 19 項、Renee 10 項，離線全過）。
- [x] 三個 profile 的真實 RSS smoke（GitHub Actions，2026-12-29 22:00 台北，PR #2 第二輪）：breaking-news 39 筆、lifestyle 79 筆、weekly-events 111 筆，三套驗收皆過、degraded=false；第一輪各有一個 Google News 429，加上同主機請求間隔後未再出現。只證明抓取與格式，不代表選題品質。
- [ ] 依實測調整：跨媒體去重未涵蓋標題尾端「（媒體名）」或「 | 欄目 | 媒體」；JP 查詢會抓到日文報導的韓國新聞；活動 profile 混入已過的活動、dateHints 多為空；kr-food-trend 查無結果。品質需與 Owner 對照 GPT 報告後再調。
- [x] 生活新聞影片規則：Owner 2026-12-29 要「最大範圍」，維持 `videoPolicy: prefer`，影片與圖文候選都收並標示。
- [ ] 日本電視台 YouTube 頻道 feed：引擎已支援 `youtubeChannel`，頻道 ID 需先核實才加入設定，不猜。
- [x] shared-engines PR #53 已合併（main 4848148），`vendor/` lock 改指向合併後版本。

- [x] 2026-12-29 Renee 站：LF 登入、帳號管理、新聞排程後台、每 5 分鐘定時觸發、手動蒐集可選 profile（Renee PR #3、LinFamily PR #365，皆已合併）。
- [ ] Owner：Cloudflare Workers Builds 連 DX04L/Renee（名稱 renee）、設定 SUPERUSER_EMAILS 與 GITHUB_TOKEN，之後一起測登入、帳號、改定時、重跑。
- [ ] 從 LF 登出時一併登出 Renee（Cozy 用 js/cozy-logout.js；Renee 尚未做）。
- [ ] weekly-events 的 dateHints 在實測 111 筆中為 0：活動日期要改從官方頁或 GPT 補，查詢字也要改成「未來 7 天」導向。
- [ ] Cloud Run 取代 GitHub Actions 執行（計畫見 docs/CLOUD-RUN-PLAN.md，等 Owner 開帳務）。
