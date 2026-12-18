# Backlog — 想做、但還沒排程的事

## 這個檔為什麼存在

OpenSpec 的 `changes/` 只有兩種狀態：**在做**、**做完歸檔**。
但真實情況有第三種——**「立案了、想做、可是還沒排到」**。

沒有這個位置時，構想只能假裝成 change 賴在 `changes/` 裡。
2026-08-31 盤點時，`changes/` 有 10 個項目，其中 3 個從 07-27 起就沒動過——
它們不是停滯的開發工作，只是**沒有地方去的想法**。那讓整個 `changes/` 失去可信度：
你不再能靠「它在 changes 裡」判斷任何事。

**規則**：
- 提案寫完但三十天內不打算開工 → 搬到 `openspec/backlog/<name>/`，在本檔登記一行
- 要開工時 → 搬回 `openspec/changes/<name>/`，補 `tasks.md`，從本檔移除
- 決定不做 → 從本檔刪除該條，並寫明放棄理由（`git` 留著歷史，不必留屍體）

---

## 目前的 backlog

### 2. `agentic-commerce-mcp` — 讓 AI 助理直接查詢與預約

**提案**：`openspec/backlog/agentic-commerce-mcp/proposal.md`（2026-07-27 立案，未開工）

小江 2026-07-19 的終極目標：使用者的 AI 助理能直接連上網站查體驗空位與茶葉品項，並完成預約或購買。
提案已把階段策略想清楚：

- **Phase A 查詢（唯讀）**：`list_experiences`、`get_availability`、`list_products`——完全自主可控
- **Phase B 交棒結帳**：AI 查完產生預填結帳連結，人類點擊後在站上付款——與主流 AI 助理的安全規則相容
- **Phase C 全自動購買**：依賴平台協定（ACP、x402），商家申請制且台灣未開放——只預留接口

**2026-08-31 查證**：無 `src/app/api/mcp`、無 `public/.well-known`。真的沒開工。

**依賴**：Phase B 的 `get_product_link` 需要先有 `product-detail-pages`。

**開工訊號**：`product-detail-pages` 做完之後。做成後是台灣第一個提供 MCP 介面的茶園電商，
配合萬鷺朝鳳季有公關話題價值。

### 3. `llms-txt-from-db` — `llms.txt` 的體驗清單改成依資料庫產生

**來源**：`experience-visibility-toggle`（2026-11-07）。尚無提案。

後台已經可以上下架體驗，但 `public/llms.txt` 是寫死的檔案，6 款體驗全列在裡面。
下架後 AI 搜尋還是會介紹那一款，甚至給出會 404 的網址。目前的對策是後台開關旁的提醒文字（「請告訴工程師」），靠人記得。

**做法方向**：改成 `src/app/llms.txt/route.ts`，體驗段落從 `getExperienceTypes()` 產生，其餘段落維持手寫。
注意 `deploy-check` skill 會驗 llms.txt 的價格與設施文案，改完要一起調整。

**開工訊號**：業主第一次真的下架一款體驗時。

### 4. `experience-ordering` 的寫入沒有稽核紀錄

**來源**：`experience-visibility-toggle` 盤點時發現（2026-11-07）。這是既有缺口，不是本次造成的。

`src/app/api/admin/experience-ordering/route.ts` 的 PATCH／POST／DELETE（重排、釘選、季節區間、開課請求參數）
都用單參數的 `withAdminAuth(handler)`，**沒有帶 action**，所以完全不寫 `admin_audit_logs`。
這和 `admin-audit-log` 規格「所有後台 POST、PATCH、DELETE 都要記錄」不符。

**難處**：這支沒有 `[id]` 路段，`withAdminAuth` 取不到 resource_id；要嘛拆路由，要嘛讓 guard 接受由 handler 回報的 resource_id。

### 5. `article-content-upgrade` — 文章系統升級，讓攻略文能導購

**來源**：`docs/content-strategy.md` §7（2026-12-18）。尚無提案。

要大量寫茶知識與旅遊攻略之前，現在的 Sanity `article` 有三個硬傷：

- 內文每段是純文字（`sections[].paragraphs`），**不能放內文連結、表格、清單、段落圖片**——沖泡參數要表格，文章連到產品是導購主路徑
- 文末只有 `relatedExperiences`，**不能推薦茶葉**
- 沒有分類，旅遊文章只能掛在 `/tea-guide` 底下

**做法方向**：內文遷移到 PortableText（`src/sanity/schemas/article.ts` 檔頭已預留這條路；`@portabletext/react` 要列成直接相依）、加 `relatedProducts`、加分類欄位與旅遊區列表頁（`/travel`，名稱待定）。
既有的萬鷺朝鳳攻略文要一起遷移，網址不能變。

**開工訊號**：第一批 A 級茶文章動筆前（目標 2027 年 1 月上旬）。

### 6. `tea-mountain-tours` — 從嘉義出發的茶山行程

**來源**：2026-10-14 業主構想；2026-12-18 優化，整理在 `docs/content-strategy.md` §6。尚無提案。

2天1夜、3天2夜，核心賣點「一夜紅茶」。**法規先行**：車＋住宿打包收費可能構成旅行業務、自用車收費載客是白牌車（都未查證）。
建議先「拆開賣」（民宿、交通各自賣，我們只賣體驗），用攻略文的留資料數測需求，再決定要不要跟立案旅行社做套裝。

**依賴**：#7（詢價制要先有可靠的詢問管道）；業主決定走哪條法規路線（content-strategy Q8）。

**開工訊號**：「沒車怎麼玩」「兩天一夜」攻略文上線後，留資料的人數夠多。

### 7. `contact-inquiry-persistence` — 聯絡表單要存檔、要寄確認信給客人

**來源**：2026-11-15 外國旅客詢問漏回 4 天。尚無提案。

`src/app/api/contact/route.ts` 只寄通知信給管理員：**不存資料庫、客人收不到確認信**。
通知信被 Gmail 分到「促銷內容」時，訊息只能到 Gmail 搜 `【聯絡我們】` 撈回來。外國客人多半只問一次，漏回就等於失去這位客人。

**做法方向**：詢問寫進資料庫、後台列出未回覆的詢問、寄收件確認信給客人。
業主那邊可以先做的：Gmail 篩選器把 `【聯絡我們】` 設成「一律不送到垃圾郵件／標為重要／類別：主要」。

**開工訊號**：茶山行程（#6）或任何詢價制頁面上線之前；再漏一次詢問就提前。

---

## 已從 backlog 畢業

- **2026-12-17 `product-detail-pages`** → `openspec/changes/product-detail-pages/`（同日上線並歸檔為 `archive/2026-12-17-product-detail-pages`，PR #40）。開工理由：鳥季後茶本業在搜尋幾乎零能見度，ChatGPT 已開始把人帶到 `/en/products`，但沒有單一產品頁可引用（WORKLOG 2026-12-17 複查）
