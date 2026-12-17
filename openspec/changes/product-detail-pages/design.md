# 設計：產品詳細頁

## Context

| 既有資產 | 位置 |
|---|---|
| 商品資料（價格、三種規格、庫存、照片、產地、海拔、中英介紹） | Supabase `products`，`src/lib/products.ts` |
| 商品卡（規格選擇、數量、加入購物車、登入導向） | `src/components/ProductCard.tsx`，**卡片高度 632px 是業主指定值** |
| 即時庫存 | `GET /api/products/stock`（列表頁在 client 端合併） |
| 茶款來源（自家／合作茶農） | `src/data/tea-process.ts` 的 `sourcing`，以 `productId` 對應 DB id（1–5 一致，2026-12-17 查過） |
| 商品評價與 3 則門檻 | `src/lib/product-reviews.ts`、`summarizeReviews`、`src/components/ProductReviews.tsx` |
| 列表頁 ItemList JSON-LD 與「沒照片不輸出」規則 | `src/lib/product-jsonld.ts` |
| 體驗詳細頁的寫法（metadata、hreflang、Product＋Breadcrumb JSON-LD） | `src/app/experiences/[slug]/page.tsx` |
| `/en` 路由 | `src/proxy.ts` 把 `/en/...` rewrite 成無前綴路徑並帶 locale header，頁面不需要 `[locale]` 資料夾 |

## Goals / Non-Goals

**Goals**

- 每款上架中的茶有自己的網址，搜尋引擎與 AI 可以單獨引用
- 頁面上的每一句宣稱都來自既有資料（DB 欄位、`tea-process.ts`、已核准的翻譯字串），不新增業主沒給的事實
- 購買行為與商品卡**完全一致**（同一個規格計算、同一套購物車 id）

**Non-Goals**

- 不接 Sanity product 內容（D2）
- 不做沖泡建議、送禮、商品 FAQ、Merchant 的運送與退貨結構化資料（要業主事實；缺這些只是 Search Console 的建議，不是錯誤）
- 不移除列表頁的顧客回饋區（`product-reviews-display` 規格沒要求搬，留待另案）

## Decisions

### D1. 路由與快取

`src/app/products/[slug]/page.tsx`，`generateStaticParams` 取上架中商品的 slug，`revalidate = 3600` 與列表頁一致。找不到或已下架的 slug 回 404。

後台 `PATCH/DELETE /api/admin/products/[id]` 目前只清 `/products`。`revalidatePath("/products")` 不會清到子路由，所以改成同時清 `/products/[slug]`（`"page"` 類型）與英文列表，否則改價格後詳細頁最多晚一小時才變。

### D2. 內容只用 Supabase，不接 Sanity

backlog 提案原本寫「Supabase 取價格庫存＋Sanity 取介紹相簿」。2026-12-17 查 Sanity 已發布文件：article／experience／faq 共 17 份，**product 0 份**。接一個沒有內容的來源只會多一條 fallback 路徑和一組要維護的查詢。等業主真的要寫長介紹或沖泡建議時，再另案接上。

### D3. 來源標示

頁面顯示 `自家茶園・{產地}` 或 `合作茶農・{產地}`，標籤沿用 `process.sourcing.own/partner`（已上線的製茶過程頁用的同一組字串），產地用商品的 `origin`／`originEn`。來源由 `tea-process.ts` 以 `productId` 反查；查不到（例如未來新增、還沒建製程資料的茶）就**不顯示**，不猜。

這是 2026-12-17 文案修正（`docs/owner-source-quotes.md` §3A）的延伸：搜尋摘要已經不再把五款寫成自家，詳細頁本身也要看得出來源。

### D4. 購買區：共用規格計算，不動商品卡版面

把 `ProductCard` 內的 `buildVariants` 原封搬到 `src/lib/product-variants.ts`，商品卡改成 import——**markup 一個字不改**，632px 不受影響。詳細頁用新的 client 元件 `ProductPurchasePanel`，呼叫同一個函式，加入購物車時帶同一組 `cartId`／`cartName`／價格／重量，未登入一樣導向 `/auth/login?redirect=`。即時庫存同列表頁：掛載後打 `/api/products/stock` 合併。

不直接把 `ProductCard` 放進詳細頁的理由：卡片有自己的照片、三行截斷的介紹與固定高度，放在詳細頁會重複照片、截掉介紹。

### D5. JSON-LD

- `Product`：`url`＝本頁、`image`（必填）、`description`、`brand`、`sku`＝slug、`offers` 為每個規格一個 `Offer`（`sku`＝`{slug}-150g` 等、價格、TWD、`availability` 依該規格庫存：0 → `OutOfStock`，其他 → `InStock`）、`aggregateRating` 沿用 `summarizeReviews` 的門檻
- **沒有照片就不輸出 Product**，只輸出 BreadcrumbList。與 `product-jsonld.ts` 相同理由：`image` 是 Merchant listing 必填，硬塞品牌圖等於謊報外觀
- 列表頁 ItemList 的 `url` 與 `offers.url` 改成各自詳細頁

庫存來自 ISR 產生當下的資料，最多晚一小時；`availability` 只是給搜尋引擎的提示，實際能不能買以頁面上的即時庫存為準。

### D6. 連結

- 商品卡茶名（`h3` 內文字）包一層 `Link`，不改字級與間距
- 詳細頁底部列出其他上架中的茶款（名稱＋產地，連到各自詳細頁）
- BreadcrumbList 與畫面上的麵包屑：首頁 → 茶葉系列 → 品名

### D7. metadata

- title：`{品名}｜{產地} {海拔}`（例：`阿里山金萱茶｜嘉義阿里山 800m`），英文用 `nameEn`／`originEn`；root layout 的 template 會接上品牌名
- description：該語系的商品介紹
- `langAlternates(/products/{slug})`、`openGraphFor` 帶商品照（沒照片用站內預設圖）

### D8. sitemap 與 llms.txt

sitemap 為每款上架中的茶輸出 zh／en 兩個 URL。llms.txt 的茶葉產品區改列五款各自的詳細頁，每行只寫品名、產地、來源——都是已上線的事實。

## Risks / Trade-offs

- **介紹內容薄**：中文介紹 46–50 字，詳細頁第一版內容有限。這是內容問題不是程式問題；頁面先上線讓網址被收錄，內容之後補（需要業主提供沖泡、採收季等事實）
- **紅烏龍、四季春沒有照片**：兩頁不會有 Product JSON-LD、拿不到商品富摘要。業主補照片後自動恢復，不需改程式
- **與 PR #39 的 sitemap.ts 修改**：#39 也動 `sitemap.ts`（加快取保底），兩邊改不同段落，合併時要留意
