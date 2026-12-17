# product-detail-page Specification

## Purpose
每款上架中的茶葉有自己的中英網址（`/products/{slug}`），讓搜尋引擎與 AI 能單獨引用、讓客人直接購買。頁面只用既有資料（Supabase `products`、`src/data/tea-process.ts` 的茶葉來源、已核准字串），購物車行為與商品卡共用同一份規格計算。2026-12-17 由 `product-detail-pages` 建立（見 `openspec/changes/archive/2026-12-17-product-detail-pages/`）。
## Requirements
### Requirement: 每款上架中的茶有自己的詳細頁
系統 SHALL 為 `products.is_active = true` 的每款茶提供 `/products/{slug}` 與 `/en/products/{slug}` 兩個網址。slug 不存在或商品已下架時 SHALL 回 404。

#### Scenario: 上架中的茶
- **WHEN** 訪客開啟 `/products/alishan-jin-xuan`
- **THEN** 回 200，頁面顯示品名、產地、海拔、分類、介紹與規格選擇

#### Scenario: 已下架的茶
- **WHEN** 訪客開啟已下架商品（例如 `is_active = false` 的東方美人）的 slug
- **THEN** 回 404

#### Scenario: 英文版
- **WHEN** 訪客開啟 `/en/products/{slug}`
- **THEN** 品名、產地、介紹使用英文欄位（`name_en`、`origin_en`、`description_en`），英文欄位為空時退回中文

### Requirement: 詳細頁標示茶葉來源
系統 SHALL 在詳細頁顯示該款茶的來源：`src/data/tea-process.ts` 標為 `own` 的顯示「自家茶園」，標為 `partner` 的顯示「合作茶農」，並附上商品產地。查不到來源資料的茶 SHALL NOT 顯示來源標示。

#### Scenario: 自家茶園的茶
- **WHEN** 訪客開啟阿里山高山烏龍、阿里山金萱或蜜香紅茶的詳細頁
- **THEN** 頁面顯示「自家茶園」與該茶產地

#### Scenario: 合作茶農的茶
- **WHEN** 訪客開啟紅烏龍或四季春的詳細頁
- **THEN** 頁面顯示「合作茶農」與該茶產地（台東鹿野／南投名間），且頁面任何地方都不把它寫成自家茶園

### Requirement: 詳細頁的購買行為與商品卡一致
詳細頁 SHALL 使用與商品卡相同的規格計算（150g、75g、茶包）與購物車 id 規則（150g＝商品 id、75g＝id＋10000、茶包＝id＋20000），售完的規格不可選、未登入加入購物車時導向登入頁並帶回原頁。

#### Scenario: 加入 75g
- **WHEN** 已登入的訪客在詳細頁選 75g、數量 2，按加入購物車
- **THEN** 購物車新增 id 為商品 id＋10000、價格為 `price_75g`、數量 2 的項目，與在商品卡上做同樣操作的結果相同

#### Scenario: 未登入
- **WHEN** 未登入的訪客按加入購物車
- **THEN** 導向 `/auth/login?redirect=<本頁路徑>`

#### Scenario: 規格售完
- **WHEN** 某規格即時庫存為 0
- **THEN** 該規格顯示售完且不可選

### Requirement: 詳細頁輸出 Product 與 BreadcrumbList JSON-LD
詳細頁 SHALL 輸出 BreadcrumbList（首頁 → 茶葉系列 → 品名）。有商品照片時 SHALL 另輸出 Product：`url` 為本頁網址、每個規格一個 Offer（含 `sku`、價格、TWD、依該規格庫存標 `InStock`／`OutOfStock`）、評價數達門檻時才含 `aggregateRating`。沒有商品照片時 SHALL NOT 輸出 Product。

#### Scenario: 有照片的茶
- **WHEN** 爬蟲讀取阿里山金萱的詳細頁
- **THEN** Product 的 `url` 與每個 Offer 的 `url` 都是 `/products/alishan-jin-xuan`（英文頁為 `/en/products/alishan-jin-xuan`），Offer 數等於可選規格數

#### Scenario: 沒有照片的茶
- **WHEN** 爬蟲讀取尚無照片的紅烏龍詳細頁
- **THEN** 頁面只有 BreadcrumbList，沒有 Product

#### Scenario: 某規格售完
- **WHEN** 茶包庫存為 0
- **THEN** 茶包那個 Offer 的 `availability` 是 `https://schema.org/OutOfStock`

### Requirement: 詳細頁的 metadata 與雙語
詳細頁 SHALL 輸出含品名與產地海拔的 title、該語系的介紹作為 description、zh-TW／en／x-default 的 hreflang，與使用商品照片的 Open Graph 圖。

#### Scenario: 中文 title
- **WHEN** 爬蟲讀取 `/products/alishan-jin-xuan`
- **THEN** title 含「阿里山金萱茶」與「嘉義阿里山 800m」

### Requirement: 列表頁、sitemap、llms.txt 連到詳細頁
列表頁 ItemList 中每個 Product 的 `url` SHALL 指向該茶的詳細頁；商品卡茶名 SHALL 連到詳細頁且不改變卡片高度；sitemap SHALL 為每款上架中的茶輸出 zh 與 en 詳細頁網址；llms.txt 的茶葉產品區 SHALL 列出每款茶的詳細頁網址與來源。

#### Scenario: 列表頁結構化資料
- **WHEN** 爬蟲讀取 `/products`
- **THEN** ItemList 中阿里山金萱的 Product `url` 是 `/products/alishan-jin-xuan`

#### Scenario: sitemap
- **WHEN** 爬蟲讀取 `/sitemap.xml`
- **THEN** 包含每款上架中茶的 `/products/{slug}` 與 `/en/products/{slug}`，不包含已下架的茶

### Requirement: 後台改商品時清除詳細頁快取
後台更新或刪除商品後，系統 SHALL 同時清除列表頁與詳細頁（含英文）的快取。

#### Scenario: 改價格
- **WHEN** 管理員在後台把阿里山金萱的價格改掉
- **THEN** 下一次請求 `/products/alishan-jin-xuan` 顯示新價格，不必等一小時

