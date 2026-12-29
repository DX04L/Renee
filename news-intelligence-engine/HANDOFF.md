# News Intelligence Engine — HANDOFF
更新：2026-12-29（Asia/Taipei）；核對 main fb1e635e7d821d9783351ea94f9d15fd0a78fc10；程式基線 a91bfe3fdb4b5a7eca2e9fcbadbc27a1a7b03609。範圍：新聞蒐集引擎、排程整合、A/B 驗收及後續執行平台。

## 1. 目標
為電視新聞選題提供即時候選。保留既有 AI 排程、輸出品質及格式，將可確定性處理的工作移出 AI，降低用量。三個 profile 共用引擎，先完成 breaking-news，再擴充生活與活動。不得為節省用量降低品質。

## 2. 現況與架構
GitHub 為程式正本；無正式 API 網址。src/collect.py、config/breaking-news-sources.json、tests/test_collect.py、data/breaking-news/brief.json、fixtures/phase0-smoke.json、docs/ON-DEMAND.md、README.md、TODO.md。Python 標準庫 RSS 蒐集、正規化、去重、增量、快取、來源健康、compact JSON。--stdout 不寫 repo；schemaVersion=1、profile=breaking-news、candidateOnly=true、columns/rows、runId、generatedAt/finishedAt/validUntil、coverage/sourceHealth/degraded。候選非已查證新聞，聚合連結需找原文。有效期90分鐘。TW Google News 429 時台視 RSS 一次備援並標 degraded。
下一架構：AI 主動觸發 HTTPS API → 外部 Python runtime → JSON → AI 補搜、查證、分析、報告。Cloud Run 優先評估，Cloudflare 保留網站與輕量 API；尚未部署。完整私人排程快照另見私有交接附件，不在公開 repo。

## 3. 已決定與被否決的事
不依賴 GitHub Actions cron（曾未刷新），不以過期快照或普通搜尋冒充 B。AI 仍是觸發者，不把排程移走。Cloud Run 先做最小 API，驗證 GPT 排程可呼叫及收回結果才部署 collector；不先建通用平台、不改寫 Python 為 Workers。無額外付費 AI API。第二 profile 暫停，第一 profile 驗收及 Owner 用量決策後才開發。

## 4. 不能碰的規則
原正式三排程不改時間、對話、格式、品質、模型偏好。A/B 獨立執行，不互讀答案；跨對話記憶隔離僅指令約束，未證實技術隔離。模型設定未公開則不得聲稱已核對。只用已授權工具；不使用 Browser，需操作主控台由 Owner 手動執行。不得公開私人 prompt、排程 ID、憑證。未驗證不得部署或切換正式排程。Cloud Run 帳務與授權需 Owner 同意。先讀治理規範及節省用量指令。

## 5. 怎麼測試、上線、退回
在 news-intelligence-engine 執行 python3 src/collect.py --config config/breaking-news-sources.json --stdout；python3 -m unittest discover -s tests。驗證 exit 0、三國皆有新聞、schema、runId、時間、sourceHealth、完整候選；degraded 補搜。無資料不得假成功。Cloud Run 先用受控認證 endpoint 回傳 nonce/runId、時間、RSS HTTP 結果；驗證實際 GPT 背景排程呼叫而非手動開頁。再封裝現有 collector、限制固定任務與來源、逾時、費用、權限，不提供任意命令執行。原 workflow manual-only，不依賴它；本交接 PR 僅文件，依已知 workflow 不觸發新聞部署。退回：保留原 A 排程、停用試驗 endpoint，程式回到已知基線，未經同意不改 main。

## 6. 已驗證／未驗證
已驗證（歷史紀錄見 ON-DEMAND/TODO）：Phase0 GPT 排程 connector 讀 synthetic fixture PASS；12/29 GitHub run 52456176987、52456229683 PASS，39候選、6/6；compact bytes 約減35%，不是 token。19:18 開發環境 39候選、6/6、9秒、4 tests。18:00 A/B 無效：B 讀到13:25過期資料，0候選，fallback；A 186秒、B 62秒不代表節省。19:21 排程讀原檔但未執行。20:55 Python 可用、SHA mismatch；20:59 runner exit1 GitHub raw DNS 失敗；21:01 三 RSS 網域 DNS 失敗。未證實永久限制。原始 blob 校驗：collect.py 9cbd084b378881705d5f9d9fe541d11bf8faed58；config 57958da51d9585092c67d5218cffc9333e1587cb。
未驗證：排程端完整 collector、外部 API 呼叫、Cloud Run、品質/實際 token 節省、模型一致性、技術隔離。B 12/30 午報仍保留原試驗入口，DNS 不通即失敗。不得以此宣稱可上線。

## 7. 未完成清單
2026-12-29 深夜更新：Renee 站（`worker/`、`wrangler.toml`，PR #3 已合併）提供 LF 帶入的 Google 登入、帳號管理 `/admin/`、新聞排程後台（伺服器校正時鐘、可改後台定時、重跑）與每 5 分鐘的定時觸發；執行目前走手動觸發的 GitHub Actions（`news-intelligence-publish.yml`，可選 profile，結果寫入 `data/<profile>/`）。LF PR #365 已合併上線（`/renee-auth/`、站主限定的「新聞排程」格子）。待 Owner：在 Cloudflare 用 Workers Builds 連 DX04L/Renee、設定 `SUPERUSER_EMAILS` 與 `GITHUB_TOKEN`（見 `worker/README.md`）。Cloud Run 取代 Actions 的計畫在 `docs/CLOUD-RUN-PLAN.md`，未部署。
2026-12-29 晚更新：Owner 改為先完成三套程式。共用引擎在 DX04L/shared-engines `engines/news-intelligence`（PR #53 已合併，main 4848148），本 repo PR #2 以固定版本複製並新增 lifestyle、weekly-events profile；離線測試全過，真實 RSS 由 PR CI 驗證（39／79／111 筆）。GPT 串接、Cloud Run 暫緩。
P0：Owner 手動開通 Cloud Run 測試（先確認帳務、認證與 GPT 可呼叫方式）；最小 endpoint 及一次排程 smoke；通過後部署 collector 並做完整非 AI 流程驗收；再經 Owner 同意更新 B 入口。若未及原定測試時間，標記無效並另約，不改 A。P1：同一截止時間獨立 A/B，對比題材、影音、來源、時效、覆蓋、補搜、錯漏、耗時與可取得的實際用量；無 token 數據只報代理指標。Owner 驗收後才切換。P2：共用引擎生活 profile、活動 profile，逐一驗收。P3：Program Execution Engine 架構及 Personal Digital Infrastructure 正本定位、repo 登錄/Anchor 待核實。
盤點：main fb1e635；research/news-intelligence-pilot dd6f0a3 已有主線後續版本；test-write d503428 僅權限測試，不合併。交接前無 open PR。無其他待合併程式。私人排程快照含現行三組及 B/舊試驗。

## 8. 依任務再讀的文件
- [README](README.md)、[TODO](TODO.md)、[ON-DEMAND](docs/ON-DEMAND.md)
- [Core AI cmd](https://github.com/DX04L/core-AI/blob/main/cmd.md)
- [Core AI handoff](https://github.com/DX04L/core-AI/blob/main/memory/HANDOFF.md)
- [Token efficient dev](https://github.com/DX04L/core-AI/blob/main/skills/token-efficient-dev.skill.md)
- [Development guidelines](https://github.com/DX04L/core-AI/blob/main/development/guidelines/INDEX.md)
