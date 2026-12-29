# News Intelligence Engine — V1

Status: planning / not implemented | 2026-12-29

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

Source config → scheduled collector → normalize/cache/dedup → compact candidate JSON → existing GPT schedules → original reports.

- 程式負責固定來源掃描、來源時間、URL/video ID 去重、增量更新、初步影音 metadata、健康狀態與候選清單。
- GPT 保留開放搜尋、重大／矛盾事件交叉核實、專題價值、真實畫面判斷、繁中摘要與原版型；不要把關鍵字作唯一淘汰門檻。
- 不必要的全文、重複轉載與大型歷史資料不送入模型。保留原始網址及按需回查能力；新進展不可因去重丟失。
- 來源失敗、資料過舊、缺少影音證據或 GPT 讀取失敗：原排程直接恢復原搜尋流程，不能空報、湊題或悄悄降低覆蓋。
- 先證實 GPT 原排程能讀取候選資料，且只讀必要欄位；可用之授權 GitHub connector、既有執行環境或最小讀取端點作候選，不假定 ChatGPT 能執行本機腳本或存取私人 API。
- 不建立新的付費 AI API，不擅自更換模型；若將來需程式呼叫 AI，沿用 Shared Engines ai-gateway，不重寫。V1 以不另呼叫模型為預設。
- 先用 Node.js 22 + 成熟 RSS/HTML 套件 + JSON（或確有需要才 SQLite）。優先既有 runner / GitHub Actions；不先新增資料庫、Cloudflare 帳號或多服務架構。

## Development sequence

0. **Integration spike**：以一批小型、合法公開的候選 JSON 驗證原有 GPT 排程授權環境能讀取、查證並沿原介面出報；若無法，停止擴建並提出最小替代方式。
1. **Source Registry + Collector**：先做韓日生活新聞代表性電視台及指定節目；RSS/API 優先，HTML 次之，必要才 Playwright。來源設定逐步擴充，不自建搜尋引擎。
2. **Normalize + Incremental**：共用單一資料結構、時間戳、來源狀態、URL/hash/video ID、cache；保留新增進展，重複 run 不重發。
3. **Evidence + Candidate JSON**：輸出原始網址、原文標題、短摘要、發布/事件時間、國家、影音連結/類型/可用性狀態；未播放驗證不得稱已驗證。初篩柔性排序，保留長尾候選。
4. **First usable pilot**：韓日生活新聞的一次端到端驗收；補齊指定日本地方台、韓國節目與原始影片核實能力，再用同一引擎擴充 TW/KR/JP 即時及全球活動。
5. **All three profiles**：三個候選輸出設定；中午與晚間共用增量，生活與週報重用前段資料。加入固定期限與失敗回退。
6. **Minimal validation & switch**：原排程不變，先對照同一資訊截止時間的輸出；使用真實代表性報告核對三個 Profile 的必要規格、來源、時間、畫面與新題召回；只有品質不降低且資源指標改善才改原排程輔助讀取指令。保留原 Prompt 與一鍵回退，不建新 UI。初次成果即交付，後續依真實使用補正，不以固定 14 天等待作為 V1 原型交付門檻。

## Acceptance

- 使用者仍在原 GPT 排程介面收到同一時間、同一格式的三個報告。
- 原來源覆蓋、近期事件、影音、人物、專題和查證門檻不低於原流程；必要時 GPT 補搜。
- 重複蒐集/分析下降；有實測用量才宣稱節省比例。無 ChatGPT Token telemetry 時報告可取得的請求數／候選資料量／執行時間等代理指標，不把代理值冒充 Token。
- 只做有必要的 fixture/unit（日期、去重、快取、資料契約）、一次可重現端到端 smoke、各 Profile 的同基準品質檢查與 fallback。重用 Testing Engine；不預造大量測試或冗長安全評估。最小權限、秘密不入 git、不繞過授權、失敗可回退仍必須保留。
- 無資料交接能力則不能宣稱已完成接通。

## Development efficiency

開工先照 Core AI cmd save-tokens 告知建議模型：文件／重複工作用輕量模型；一般程式開發用中等推理；真正跨系統困難才升級，完成後降回。先找成熟工具，只讀相關程式和差異，最多 2–3 次同方式失敗後改道；避免重複掃 repo、無關 agent、過度工程。每小階段保存最新 SHA、完成狀態、下一步。

需要外部 Gemini 協作時，提供單一可直接貼上的精簡 handoff（目標、工作目錄、SHA、輸入輸出、允許修改範圍、必要測試、返回 patch/檔案），由 Owner 自行送出及貼回；不得自動串接或擅自替換排程模型。

## Next step

Phase 0：先驗證原 GPT 排程對候選資料的可靠讀取；再開發 collector。詳見 TODO.md 與 core-ai/KICKOFF.md。
