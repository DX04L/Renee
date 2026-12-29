# TODO — V1
- [ ] 確認 Renee repo 登錄與 Project Anchor（未登錄前不自行編造 Repo Code/Document ID）。
- [x] Phase 0：GPT 排程主機實際透過 GitHub Connector 讀取合成 JSON（probe、2 筆候選、publishAllowed=false），不更動原三個排程；此 PASS 僅證明讀取能力。
- [x] Phase 1 pilot 選擇：台韓日新聞雷達（近五次完成中位耗時 213s；韓日生活 651s；週活動 483s；非 Token 實測）。
- [ ] 台韓日固定來源及熱搜 Source Registry、最小 RSS/API/HTML collector。
- [ ] 正規化、增量、去重、快取、來源健康與 compact candidates；必要 fixture + 實際抓取 smoke。
- [ ] 資料可用後複製台韓日即時新聞原 Prompt，僅附加工具讀取與 fallback，建立一次性 A/B 排程（與既有同時段），不修改原排程。
- [ ] 比較新舊品質及用量／代理指標，Owner 驗收後決定是否切換；未通過不擴建。
- [ ] 通過後再擴充韓日生活、每週活動，逐個驗收；原正式排程變更須 Owner 確認。
- [ ] 紀錄已驗證的程式版本及成果。
