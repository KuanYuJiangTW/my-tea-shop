# 設計：文章系統升級

## Context

| 既有資產 | 位置 |
|---|---|
| 文章 schema（段落＝小標＋純文字陣列） | `src/sanity/schemas/article.ts`；檔頭已預留「之後遷移到 PortableText」 |
| 讀取層、語系挑選 `pick`／`pickList` | `src/lib/articles.ts` |
| 自動連結（電話、體驗名稱全文只連第一次） | `src/lib/article-links.ts` |
| 詳細頁（錨點用 `_key`、段落配圖與導航依中文小標查表、季節徽章、體驗 CTA、浮動 CTA） | `src/app/tea-guide/[slug]/page.tsx`、`src/lib/tea-guide-media.ts` |
| FAQPage（問句小標＋段落文字） | `src/lib/seo.ts` 的 `faqPageJsonLd` |
| 產品主資料 | Supabase `products`，`getProducts()` 只回上架中；**Sanity 裡 0 份 product 文件**（product-detail-pages D2） |
| `/en` 路由 | `src/proxy.ts` rewrite，頁面不需要 `[locale]` |
| `@portabletext/react` 6.0.3 | 已由 Sanity 間接安裝，本次改列直接相依 |

## Decisions

### D1 段落結構保留，內文多一個 rich text 欄位
`sections[]` 不動：每段仍是「小標＋內文」，新增 `body`／`bodyEn`（PortableText）。

- 小標仍是純字串，所以錨點（`_key`）、段落配圖與導航查表（中文小標）、FAQ 問句判斷**全部不受影響**
- 顯示順序：中文頁 `body` → `paragraphs`；英文頁 `bodyEn` → `paragraphsEn` → `body` → `paragraphs`。英文先找英文內容（不管哪種格式），都沒有才退回中文
- 段落驗證：`body` 與 `paragraphs` 至少要有一個（原本 `paragraphs` 必填）

**為什麼不把整篇內文換成一個大 PortableText**：錨點、配圖查表、FAQ 都綁在段落與小標上，整篇換掉要全部重寫，而且既有文章要先遷移資料才能上線。

### D2 rich text 允許的內容
- 樣式：內文、小標（h3，段落內的子標題）
- 清單：項目、編號
- 行內：粗體、斜體、連結（`href`：站內 `/…`、`http(s)`、`tel:`、`mailto:`）
- 區塊物件：圖片（替代文字必填、說明選填）、表格 `simpleTable`（說明、第一列是否為表頭、`rows[].cells[]`）

Sanity 不允許陣列直接套陣列，所以表格的列是物件 `{ cells: string[] }`。

### D3 自動連結延伸到 rich text
在算繪前把 rich text 轉一次：對**沒有手動連結**的文字片段跑既有的 `linkifyParagraph`，命中的地方拆成新片段並補一個 link markDef。

- 「體驗名稱全文只連第一次」的 `linked` Set 在新舊格式的段落之間共用
- 手動連結內的文字不再加自動連結（避免連結套連結）
- 粗體、斜體等裝飾標記在拆開的片段上保留

純函式，放 `src/lib/article-rich-text.ts`，可單元測試。

### D4 連結算繪
- 以 `/` 開頭：站內，用 `next/link`；英文頁自動加 `/en`（已經是 `/en` 或 `/en/…` 開頭就不重複加）
- `tel:`、`mailto:`：一般 `<a>`
- 其他（`http(s)`）：開新分頁，`rel="noopener noreferrer"`
- 樣式沿用頁面既有的 `INLINE_LINK`（green-ink，對比 5.15）

### D5 結構化資料取純文字
FAQPage 與畫面共用同一份「挑好語言」的段落。rich text 轉純文字：一般區塊用 `toPlainText`、表格每列儲存格用「 / 」相連、圖片略過。結構化資料不帶連結。

### D6 文末推薦茶葉存產品網址代稱
`relatedProducts: string[]`（`/products/` 後面那段），不用 Sanity reference——產品主資料在 Supabase，Sanity 沒有 product 文件。

- 算繪時對 `getProducts()`（只回上架中）比對：保留填寫順序、去重、找不到就略過。填錯或下架**不會出現壞連結**
- Studio 端只驗格式（小寫英數與連字號）；不做下拉選單，因為清單要寫死在程式裡，上新茶時會落後
- 區塊放在內文之後、體驗 CTA 之前；卡片顯示照片、品名、產地，連到產品詳細頁

### D7 分類決定網址
`category`：`tea`（茶知識）／`travel`（嘉義旅遊——業主 2026-12-19 決定：先寫阿里山、梅山推廣自家，之後擴大到嘉義縣市的市區、海線、山區），**未填＝`tea`**，既有文章不用改資料。

- 茶知識 → `/tea-guide/<slug>`；旅遊 → `/travel/<slug>`
- 分錯區的網址（例如用 `/tea-guide/` 開旅遊文章）→ `permanentRedirect` 到正確區，不出現兩個網址同一篇
- 萬鷺朝鳳維持未填（茶知識），網址不搬——它已經有排名與 GSC 跳轉連結曝光

### D8 旅遊區共用詳細頁
詳細頁的內容抽到 `src/components/article/ArticleDetail.tsx`，`/tea-guide/[slug]` 與 `/travel/[slug]` 都是薄薄一層。差異只有：麵包屑第二層、眉標文字、列表網址。

沒有旅遊文章時：`/travel` 顯示空狀態並 `noindex`、不進 sitemap、不放導覽列。導覽列入口等第一篇旅遊文章上線時另外加。

### D9 路徑函式不碰 Sanity
`articleCategory`、`articlePath`、`articleListPath` 放 `src/lib/article-paths.ts`。sitemap 等測試會 `vi.mock("@/lib/articles")` 整個換掉，路徑函式若放在那裡會在測試裡變成 undefined（lessons 2026-09-04 的 `-core` 慣例）。

### D10 不遷移既有資料
新舊格式都能顯示，部署當天 Sanity 一筆都不用動。萬鷺朝鳳改新格式要寫入 Sanity（寫入即上線、繞過 PR），另案用腳本空跑比對後再做。

### D11 快取
`/api/sanity-webhook` 的清除清單加 `/travel` 與 `/travel/[slug]`。

### D12 兩個詳細頁都不寫 generateStaticParams（實作時發現，2026-12-18）
照抄 `/tea-guide/[slug]` 的 `generateStaticParams` 後，`/travel/[slug]` 因為一篇文章都沒有而回 `[]`，build 把路由標成 ●（靜態）。
頁面會讀語系 header，執行時 `DYNAMIC_SERVER_USAGE`，**每個網址都 500**（含該 404 與該 308 的）。`next start` 實測才發現，測試與 build 都是綠的。

`/tea-guide/[slug]` 有同樣的隱患：它會是 ƒ 只因為 build 當下剛好抓到一篇文章；哪天 build 時 Sanity 抓不到，整區一樣 500。
本站頁面本來就每次動態產生（`generateStaticParams` 沒有實際作用），所以兩邊都拿掉，路由固定是 ƒ。快取不受影響：靠 `sanityFetch` 的 1 小時 data cache 與 webhook。

## Risks

- **Studio 編輯體驗改變**：段落多出「內文（rich text）」欄位，舊的純文字欄位還在，業主可能不知道該填哪個。→ 欄位說明寫清楚「新文章填 rich text；舊欄位只為既有文章保留」
- **英文頁混格式**：中文改用 rich text、英文還是舊欄位時，英文頁照樣顯示英文（D1 順序），不會掉回中文
- **對外文案**：旅遊區列表頁與推薦茶葉區塊的介面字是新文案，PR 說明列給業主看
