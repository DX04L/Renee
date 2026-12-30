# News Intelligence Engine — HANDOFF
更新：2026-12-30（Asia/Taipei）；核對 main `eaf9f132db9bfcde1ffc12472b171d1fe58e243f`。範圍：三個新聞引擎、Renee 後台、GPT 排程、A/B 驗收。以下是截至 11:23 的交接，不代表 12:00 測試已完成。

## 1. 目標
為電視新聞選題提供候選，將固定來源蒐集、正規化、去重及 compact JSON 移出 AI，保留原報告的品質、搜尋廣度、影音、專題與格式。以最低資源成本達到相同或更佳品質。

## 2. 現況與架構
- [正式新聞後台](https://renee.darren710404.workers.dev/news-intelligence-engine/admin/)；[帳號管理](https://renee.darren710404.workers.dev/admin/)；LF Google 帶入。Worker 每 5 分鐘檢查到期時間（不是每 5 分鐘蒐集）；觸發 GitHub Actions `.github/workflows/news-intelligence-publish.yml`（workflow_dispatch、ubuntu-latest），執行 Python，再寫回 main 的 `data/<profile>/brief.json` / `latest.json`；GPT 報告先讀 brief，再補搜與查證。
- 程式：`src/collect.py`、`config/*-sources.json`、`vendor/news_engine.py`（DX04L/shared-engines 的 `engines/news-intelligence` 固定版本，lock 同目錄）、`tests/`、`worker/`、`wrangler.toml`（repo 根目錄）。
- 3 profiles：breaking-news（台韓日）、lifestyle（韓日）、weekly-events（活動與人物）。各有獨立候選檔；候選非新聞定稿。契約 schemaVersion=1、candidateOnly=true、columns/rows、runId、generatedAt/finishedAt/validUntil、coverage/sourceHealth/acceptance。有效期 90 分鐘。
- 2026-12-30 後台已儲存全域提前 30 分鐘。台北時間：即時新聞 11:30/17:30 蒐集、12:00/18:00 報告；生活 20:30/21:00；週日活動 16:30/17:00。後台時間手動同步 GPT，不會修改 GPT 排程。
- Cloudflare 已設定 GitHub fine-grained token（僅 Renee、Actions read/write、Metadata read-only；無 Contents 權限；2027-12-30 到期），存於 Worker Secret `GITHUB_TOKEN`。Workflow 用本身 GitHub token 的 contents: write 寫資料。超級使用者設定已可登入。不記錄任何權杖值或身份資訊。

## 3. 已決定與被否決的事
- 現階段採 Cloudflare Cron + 公開 repo 的標準 GitHub Actions runner，不開 Cloud Run，不新增付費 AI API。Cloud Run 僅備案，原因：現有 Actions 已可實際蒐集，先驗證完整流程。舊 GPT 直接 Python/RSS 遇 scheduled host DNS 失敗；不重試該路徑、不使用過期快照冒充引擎。
- 三個 Python profiles 已完成；先驗收 breaking-news 一次性 B 組，再決定是否整合另兩組。
- 不改原 A 組正式排程，B 組維持同一截止時間、原完整規格、報告格式、模型及搜尋偏好。Owner 驗收後才切換正式排程。

## 4. 不能碰的規則
不公開私人 Prompt、排程 ID、憑證、帳號或私人記憶；私有排程快照見 Core AI handoff 索引。A/B 獨立：B 禁止讀取 A 組答案、報告、其他對話或跨對話記憶；技術隔離尚未證實。不能以模型自估或耗時冒充實測 Token。資料不足時明確標示 B 測試失敗並照原流程搜尋，不能宣稱引擎成功。未經 Owner 同意不切換正式排程、不移除原流程、不更換模型、不開新帳務。換 ChatGPT 帳號不代表原帳號的自動化、Prompt 或記憶會轉移；先確認授權及獨立排程所在帳號。

## 5. 怎麼測試、上線、退回
- 在 `news-intelligence-engine`：`python3 -m unittest discover -s tests`；`python3 src/collect.py --profile breaking-news --stdout`（live RSS，需要網路）。其他 profile 以對應名稱取代；fixture 不能當作實際新聞。
- 後台立即重跑，確認 GitHub Actions success、brief 的時間/acceptance/coverage/sourceHealth、候選數與原文連結。Cron 檢查 next collect/last dispatch 是否為定時、且不重複觸發。GPT 用授權 GitHub Connector 讀最新 brief，驗證有效期與 runId。
- A/B 衡量：相同模型/推理、原 Prompt、12:00 資訊截止、格式、品質標準及獨立執行。比較題材、原始來源、時效、地域覆蓋、可用影音、專題價值、錯漏。先找平台可驗證的每次 run Token（input/output/cached/reasoning，依平台實際欄位）；若有同口徑總 Token，節省率=(A-B)/A×100%。若平台不公開，記錄 NA，不作百分比 Token 結論；另比較 A/B 實際耗時、搜尋/工具請求數（可取得才記）、候選 JSON bytes/候選數/採用數及報告長度。代理指標分開列，不當 Token 換算；單輪只能初步判斷，品質不退、Owner 同意才切換。兩帳號訂閱/用量計量可能不同，不把全帳戶剩餘額度當單次 Token。
- Worker Builds 連 main，合併文件 PR 也可能觸發 Worker 自動部署（視 watch paths），本交接不改程式、設定或資料。退回：保留 A 原流程，B 停止；後台可暫停個別蒐集。需要改 Cloudflare 帳號或 Secret 請 Owner 操作。

## 6. 已驗證／未驗證
- 已驗證：2026-12-29 [collect all](https://github.com/DX04L/Renee/actions/runs/52543626697) success；三 profiles 39/80/111 候選，acceptance 均 pass。12/30 Owner 截圖確認 LF 登入 Superuser、Cron Every 5 minutes、Token 警告消失、最近執行可見、後台儲存 30 分鐘。
- 12/30 [手動 collect breaking-news](https://github.com/DX04L/Renee/actions/runs/52670327361) success；main `eaf9f132`，11:22:11 台北 generatedAt，11:22:14 finishedAt，validUntil 12:52:11，39 rows，acceptance pass，runId `8a714c09e5784dbdab75ad7b6004bfb8`。已用 Connector 讀回實際 JSON；手動通路已證實。
- 歷史：12/29 synthetic connector probe 通過，但晚報舊資料過期導致 B 無效；直接 scheduled Python DNS 失敗，詳 [ON-DEMAND](docs/ON-DEMAND.md)（歷史方案，不是目前入口）。
- 未驗證：11:30 自動觸發、12:00 GPT B 真正讀取最新 brief、B 排程指令是否已實際更新（已提供 Owner，未能查到原帳號排程）、A/B 品質、模型一致性、技術隔離、實際 Token。今次截止前沒有兩份報告，不宣稱節省。

## 7. 未完成清單
1. P0：確認 11:30 自動 collect success 與 12:00 B 讀取該輪有效 brief；B 不提前、不偷看 A。若逾時，標記本輪無效，請 Owner 決定再測，不新增長期排程。
2. P1：依第 5 節 A/B 比較；Owner 批准後才切換 breaking-news，再逐一整合及驗證另外兩個 profile。
3. 後台顯示缺陷：過期資料仍可顯示「正常」，需區分資料時效及執行成功；LF 登出連動 Renee 尚未做。既有 TODO：跨媒體去重標題尾綴、地區誤判、活動過去日期/dateHints 缺失、來源覆蓋等，依品質驗收再調整；不要過度開發。
4. Cloud Run 暫緩。Token 到期前由 Owner 更新 Secret；如 GPT 新帳號無權限，請授權 GitHub Connector（Core AI 私有 repo 也需授權）。
5. 盤點時無 open issue/PR、無本次未合併程式；歷史分支 docs/renee-site-handoff、docs/site-live-check、feat/renee-site-admin、feat/three-profiles-shared-engine、handoff/news-intelligence-20261229、research/news-intelligence-pilot、test-write，勿為交接重新合併或刪除。本輪僅交接文件 PR。

## 8. 依任務再讀的文件
- [README](README.md)、[TODO](TODO.md)、[ON-DEMAND（歷史）](docs/ON-DEMAND.md)、[Cloud Run 備案](docs/CLOUD-RUN-PLAN.md)、[Worker README](../worker/README.md)
- [Core AI handoff](https://github.com/DX04L/core-AI/blob/main/memory/HANDOFF.md)、[Core AI cmd](https://github.com/DX04L/core-AI/blob/main/cmd.md)
- [Shared Engine](https://github.com/DX04L/shared-engines/tree/main/engines/news-intelligence)
