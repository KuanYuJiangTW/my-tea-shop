## Why

五款茶葉全部擠在 `/products` 列表頁，AI 搜尋回答「阿里山金萱哪裡買」「蜜香紅茶 推薦」時沒有可精準引用的頁面；結構化資料中每個 Product 的 url 只能指向列表頁，無法取得 Google 商品富摘要。這也是 agentic-commerce-mcp 的前置：AI 助理推薦單一產品時需要可直達的產品頁與結帳入口。

2026-12-17 複查（WORKLOG 同日節）補了開工的理由：

- 鳥季後非賞鳥查詢 41 天只有 3 次點擊；產品名與品牌名在 GSC 半年 0 條查詢
- ChatGPT 已開始把人帶到 `/en/products`（GA4，11/6–12/16 共 10 次造訪），但那頁沒有可單獨引用的產品
- 10/1 起 5 筆茶葉付款訂單全是新客，其中一筆韓國 PayPal——有人在找、在買，只是不是從搜尋來的

（2026-07-27 立案於 `openspec/backlog/`，2026-12-17 搬回 `changes/` 開工。）

## What Changes

- 新增 `/products/[slug]`（`/en` 由既有 proxy rewrite 提供）產品詳細頁：名稱、產地、海拔、分類、**來源標示（自家茶園／合作茶農）**、介紹、規格選擇與加入購物車、該款茶的評價、其他茶款連結
- 每頁輸出 Product JSON-LD（url 指向自身、每個規格一個 Offer、依庫存標 availability、評價達門檻才有 aggregateRating）與 BreadcrumbList；沒有商品照片的茶不輸出 Product（與列表頁同一規則）
- 列表頁 ItemList 的每個 Product url 改指向各自的詳細頁；商品卡的茶名連到詳細頁（不改卡片高度）
- metadata：標題含品名與產地海拔、hreflang、OG 圖用產品照
- sitemap 納入產品頁（zh + en）；llms.txt 產品區改列各產品頁連結
- 後台改商品時一併清除詳細頁快取

**不在本次範圍**：Sanity 的 product 內容（目前 Sanity 裡 0 份 product 文件，見 design D2）、沖泡建議、送禮組合、商品層級 FAQ——這些都要先向業主問事實。

## Capabilities

### New Capabilities

- `product-detail-page`：產品詳細頁的路由、資料來源、來源標示、購買、JSON-LD、雙語與 SEO 要求，以及列表頁、sitemap、llms.txt 的連結

### Modified Capabilities

（無。列表頁 ItemList 的 url 原屬未歸檔的 `ai-search-seo` change，本次把「url 指向詳細頁」寫進新能力，不另開 delta。）

## Impact

- 新增：`src/app/products/[slug]/page.tsx`、`src/components/ProductPurchasePanel.tsx`、`src/lib/product-variants.ts`、`src/lib/product-sourcing.ts`
- 修改：`src/lib/products.ts`（`slug`、`getProductBySlug`）、`src/types/index.ts`（`Product.slug`）、`src/components/ProductCard.tsx`（茶名連結、規格計算改用共用函式）、`src/lib/product-jsonld.ts`、`src/app/sitemap.ts`、`public/llms.txt`、`src/app/api/admin/products/[id]/route.ts`（清快取）、`messages/*.json`
- 資料：只讀 Supabase `products`、`product_reviews`；不改 schema
- 風險：低。不動結帳、訂單、庫存扣減；加入購物車沿用 `CartContext` 與既有的購物車 id 規則（150g＝id、75g＝id+10000、茶包＝id+20000），規格計算抽成共用函式後商品卡與詳細頁共用同一份
