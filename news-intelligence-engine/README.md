# News Intelligence Engine — V1

Status: three profiles on the shared engine (candidate branch, offline tests pass; live RSS smoke runs in PR CI); scheduled-host validation and GPT integration pending | 2026-12-29

## Purpose (Owner directive)

用最簡單的自動化程式協助現有 GPT 三個新聞排程；品質、搜尋廣度、查證與影音專題價值不降低，減少模型 Token 使用。**使用者繼續使用原本 GPT 排程介面、同一對話及報告格式，不應感覺到系統轉換，只感受到用量下降。**

V1 是後端輔助工具，不是新新聞 App、AI Agent、管理後台或新的排程通知系統。

## Preserve existing tasks

| Profile | Taipei schedule | Required behavior |
| --- | --- | --- |
| Breaking News | 12:00, 18:00 daily | TW/KR/JP、Top 3–5、熱度、實質進展、原始時間及可靠來源、影音與專題角度；維持指定 6.2 Sol 中搜尋偏好 |
| Lifestyle | 21:00 daily | KR/JP 至少 8 則、原則各 4；至少 4 旅遊、2 飲食；日本原則至少 2 真實觀光現場、交通/新服務最多 1；24–72h 優先、不足擴至 7 天；地方台、具體事件、原始影音及前三專題 |
| Weekly Events & People | Sunday 17:00 | 全球未來七天活動、至少三位近期有新進展的特殊人物、活動日期及官方來源；影片明確區分本屆、往年、預告 |

現有 GPT 排程完整規格及輸出格式仍是權威，不停用、不重建、不更換對話或時間。只有經驗證需要的輔助讀取步驟才可提案加入既有 Prompt。策展品味、排程識別碼、對話紀錄、秘密保留於原授權環境，不寫入公開 repo。

## V1 architecture — one small pipeline

GPT schedule → direct Python collector → live RSS → normalize/dedup → compact stdout JSON → GPT verifies/supplements → original report.

- 程式負責固定來源掃描、來源時間、URL/video ID 去重、增量更新、初步影音 metadata、健康狀態與候選清單。
- GPT 保留開放搜尋、重大／矛盾事件交叉核實、專題價值、真實畫面判斷、繁中摘要與原版型；不要把關鍵字作唯一淘汰門檻。
- 不必要的全文、重複轉載與大型歷史資料不送入模型。保留原始網址及按需回查能力；新進展不可因去重丟失。
- 來源失敗、資料過舊、缺少影音證據或 GPT 讀取失敗：原排程直接恢復原搜尋流程，不能空報、湊題或悄悄降低覆蓋。
- 先證實 GPT 原排程能讀取候選資料，且只讀必要欄位；可用之授權 GitHub connector、既有執行環境或最小讀取端點作候選，不假定 ChatGPT 能執行本機腳本或存取私人 API。
- 不建立新的付費 AI API，不擅自更換模型；若將來需程式呼叫 AI，沿用 Shared Engines ai-gateway，不重寫。V1 以不另呼叫模型為預設。
- 本 pilot 使用 Python 3 標準函式庫 + JSON，零額外套件。優先 ChatGPT 主動執行 Python，不依賴 GitHub Actions 定時／推送觸發；不先新增資料庫、Cloudflare 帳號或多服務架構。

## Development sequence — Owner revision (2026-12-29)

1. **Phase 0 (PASS, transport only)**：一次性 GPT 排程已透過 GitHub Connector 讀回合成 JSON 的 probe、兩筆候選 ID/國家與 publishAllowed=false。未證實新聞品質或 Token 節省。
2. **Phase 1 (single-profile MVP)**：先做台韓日即時新聞雷達，因最近五次成功 run 的中位耗時約 213 秒；韓日生活 651 秒、每週活動 483 秒。這是執行時間代理指標，不是實測 Token。先建立少量代表性 TW/KR/JP 固定來源及熱搜候選的 collector、正規化、增量與去重，生成 compact candidate JSON。以實際有效來源與時間戳驗證，不先開發另外兩個 Profile。
3. **Phase 2 (one-round A/B)**：程式資料已可用後，複製「台韓日新聞雷達」原排程的完整 Prompt，只附加一段先讀指定 candidate JSON 的工具使用指令（驗證 schema、時效、來源健康；必要時補搜、交叉查證；讀取失敗或不足直接完整走原流程）。建立一個獨立、僅執行一次的 GPT 排程，對齊既有午報或晚報同一時段/資訊截止時間；新舊同時運行，原排程不改、不停，原報告格式及選題規則不變。原模型/推理設定能驗證才宣稱相同；如介面不能選擇，明確告知 Owner，不默默更換。
4. **Phase 3 (comparison)**：Owner 比較兩份真實報告（題材、原始證據、最新事件、影音、適合專題程度），同時記錄實際可取得的模型 Token 或代理指標（執行耗時、資料量、搜尋/請求次數）。只有品質不退且資源改善才視為通過；不達標則修正，必要時另一次得到 Owner 同意的 A/B，不能無限自動重試。
5. **Phase 4 (expand)**：第一個 Profile 經 Owner 驗收後，才逐步擴充韓日生活新聞、每週活動與人物雷達；各自採相同一次性 A/B 方法。原正式排程切換須 Owner 確認，不預先改寫。原型交付不設固定 14 天等待門檻。

### V1 first pilot constraints

- 不建立新的長期 GPT 排程；一輪測試完成便結束。第一輪只測一個 Profile，不一次平行複製三個。
- 新任務名稱可標示 A/B 方便辨識，但報告內維持原時間標籤、版型、完整原 Prompt 及搜尋偏好。測試資料輸出不可冒充正式新聞。
- 優先使用現成 GitHub Connector 交接小型資料，不另建 UI、AI Gateway 或不必要服務；不開 Browser，需人工網頁設定由 Owner 處理。
- 最小測試即可：實際抓取與原始連結、JSON 契約、去重和 fallback，再進行同一輪 A/B。

## Acceptance

- 使用者仍在原 GPT 排程介面收到同一時間、同一格式的三個報告。
- 原來源覆蓋、近期事件、影音、人物、專題和查證門檻不低於原流程；必要時 GPT 補搜。
- 重複蒐集/分析下降；有實測用量才宣稱節省比例。無 ChatGPT Token telemetry 時報告可取得的請求數／候選資料量／執行時間等代理指標，不把代理值冒充 Token。
- 只做有必要的 fixture/unit（日期、去重、快取、資料契約）、一次可重現端到端 smoke、各 Profile 的同基準品質檢查與 fallback。重用 Testing Engine；不預造大量測試或冗長安全評估。最小權限、秘密不入 git、不繞過授權、失敗可回退仍必須保留。
- 無資料交接能力則不能宣稱已完成接通。

## Development efficiency

開工先照 Core AI cmd save-tokens 告知建議模型：文件／重複工作用輕量模型；一般程式開發用中等推理；真正跨系統困難才升級，完成後降回。先找成熟工具，只讀相關程式和差異，最多 2–3 次同方式失敗後改道；避免重複掃 repo、無關 agent、過度工程。每小階段保存最新 SHA、完成狀態、下一步。

需要外部 Gemini 協作時，提供單一可直接貼上的精簡 handoff（目標、工作目錄、SHA、輸入輸出、允許修改範圍、必要測試、返回 patch/檔案），由 Owner 自行送出及貼回；不得自動串接或擅自替換排程模型。

## Three profiles on one shared engine (2026-12-29, candidate)

Owner direction 2026-12-29: write and test all three Python programs first on one shared engine; GPT integration comes after.

- Engine: `vendor/news_engine.py`, a pinned copy of [`DX04L/shared-engines` `engines/news-intelligence`](https://github.com/DX04L/shared-engines/tree/main/engines/news-intelligence) (private repo; lock in `vendor/shared-engines-lock.json`, checked by tests). Fetch, RSS/Atom parsing, Google News URLs, age filter, dedup across outlets, delta, source health, tags, video detection, date hints, acceptance and compact output live there.
- Profiles here are config only: `config/breaking-news-sources.json` (unchanged sources, same output columns), `config/lifestyle-sources.json` (JP/KR travel, food, crowd, overtourism queries), `config/weekly-events-sources.json` (global events, awards, sports, robot/AI, people records; 7-day date hints).
- Run: `python3 src/collect.py --profile lifestyle --stdout`. Old command `python3 src/collect.py --config config/breaking-news-sources.json --stdout` still works. `--fixtures fixtures/<profile>` runs offline on synthetic test data (output marked `fixtureMode: true`, never news). Exit 0 = profile acceptance passed, 2 = not passed (reasons in `acceptance`), 1 = bad config.
- Keywords only add `tags` and `flags`; nothing is dropped by keyword. Lifestyle `videoPolicy` is `prefer` (Owner 2026-12-29: maximum scope, keep video and image/text candidates); `only` would flag rows without proven video as `needsVideoCheck` and still keep them.
- Tests: `python3 -m unittest discover -s tests` (offline). Live smoke: PR workflow `news-intelligence-smoke.yml` runs all three profiles against real RSS, read-only, uploads JSON as an artifact.

## Site, admin and timers (2026-12-29)

The Renee site (`worker/`, `wrangler.toml`) serves `/news-intelligence-engine/admin/`: sign-in through LF, a clock synced to the server, schedules aligned to the ChatGPT report times and editable by admins, latest data per profile, and rerun. Its cron starts `.github/workflows/news-intelligence-publish.yml` (manual dispatch, one profile or all) before each report; results land in `data/<profile>/`. Cloud Run is planned as the runner: [CLOUD-RUN-PLAN.md](docs/CLOUD-RUN-PLAN.md). See [worker/README.md](../worker/README.md).

## Next step

Phase 2：12/29 首輪 B 因過期資料 fallback，不能用於評估引擎效益。依 Owner 新決議，12/30 12:00 在獨立 B 對照組進行一次性測試。GPT 直接執行 collector，詳細見 [ON-DEMAND.md](docs/ON-DEMAND.md)。已驗證開發環境直接收集；排程主機執行需另驗證。第一套完成後由 Owner 評估用量再決定第二套。

## Decision record

- [V1 新舊工作流程、分工、品質與 Token 目標（2026-12-29）](docs/V1-WORKFLOW-AND-TOKEN-TARGETS.md)：包含比較圖、保留推薦功能、A/B 驗收條件；效益目標不是實測。
