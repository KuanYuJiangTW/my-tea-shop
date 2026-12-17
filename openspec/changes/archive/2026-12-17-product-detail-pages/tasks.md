# 任務：產品詳細頁

> 開工前讀 `design.md`（D1–D8）。所有頁面文字只用既有資料與已核准字串；新增的介面文字（區塊標題、麵包屑）要在 PR 說明列給業主看。

## 1. 資料與共用邏輯

- [x] 1.1 `Product` 型別加 `slug`，`mapRow` 帶出；新增 `getProductBySlug(slug)`（只回上架中）
- [x] 1.2 `buildVariants` 從 `ProductCard.tsx` 原封搬到 `src/lib/product-variants.ts`，商品卡改 import，markup 不動
- [x] 1.3 `src/lib/product-sourcing.ts`：以 DB id 反查 `tea-process.ts` 的 `sourcing`，查不到回 `null`
- [x] 1.4 `src/lib/product-jsonld.ts`：新增單一商品的 Product＋Offers 產生函式；ItemList 的 url 改指向詳細頁

## 2. 詳細頁

- [x] 2.1 `src/app/products/[slug]/page.tsx`：`generateStaticParams`、`revalidate = 3600`、404、metadata（D7）
- [x] 2.2 版面：麵包屑、照片、品名、產地／海拔／分類、來源標示（D3）、介紹、購買區、評價、其他茶款
- [x] 2.3 `src/components/ProductPurchasePanel.tsx`：規格、數量、加入購物車、即時庫存（D4）
- [x] 2.4 JSON-LD：BreadcrumbList＋（有照片時）Product（D5）
- [x] 2.5 `messages/zh.json`、`messages/en.json` 新增 `productDetail` 字串

## 3. 連結與收錄

- [x] 3.1 商品卡茶名連到詳細頁（不改卡片高度）
- [x] 3.2 sitemap 加入產品頁 zh／en
- [x] 3.3 llms.txt 茶葉產品區改列各詳細頁
      2026-12-17 業主確認措辭（「措辭可以」），連同 `productDetail` 介面字；記在 `docs/owner-source-quotes.md` §3A.2
- [x] 3.4 後台 `PATCH/DELETE /api/admin/products/[id]` 清詳細頁與英文列表快取

## 4. 驗證

- [x] 4.1 單元測試：`getProductBySlug`、來源反查、Product JSON-LD（url、Offer 數、OutOfStock、沒照片不輸出）、ItemList url、sitemap 含產品頁、商品卡與詳細頁共用 `buildVariants`、合作茶農頁不出現「自家茶園」
- [x] 4.2 `/verify` 四項通過
      2026-12-17：vitest 92 檔／1229 測試、tsc 0、lint 0 error（36 warnings 既有）、build 成功
- [x] 4.3 本機預覽：五款中英詳細頁、東方美人 404、加入購物車（登入／未登入）、手機寬度、商品卡高度仍 632px
      2026-12-17 next start 實測：五款中英 200、東方美人與不存在 slug 404；合作茶農頁標「合作茶農」且無 Product JSON-LD；
      未登入加入購物車導向 /auth/login?redirect=/products/alishan-jin-xuan；商品卡 375／1024 寬皆 632px。
      **已登入加入購物車未實跑**（無測試帳號），以單元測試釘住共用 buildVariants 與購物車 id
- [x] 4.4 checker 驗收
      2026-12-17：10 條全 PASS。補上它指出的缺口——sitemap 含產品頁網址的直接斷言（`sitemap-routes-exist.test.ts`）
- [x] 4.5 上線後 `deploy-check` 驗產品頁 200 與 llms.txt
      2026-12-17 PR #40 合併（`1e4c136`），Vercel 約 2 分半部署完成。`check-live.mjs` 全部 20 項通過：五款中英詳細頁 200 且來源徽章正確、
      列表頁連到詳細頁、sitemap 含產品頁、llms.txt 新五行與來源修正。另以 curl 驗：東方美人與不存在 slug 回 404；
      金萱中英頁有 Product＋AggregateRating＋BreadcrumbList，紅烏龍、四季春只有 BreadcrumbList；sitemap 產品網址 10 個
