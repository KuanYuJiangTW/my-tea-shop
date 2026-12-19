# tea-knowledge-articles Specification

## Purpose
TBD - created by archiving change tea-knowledge-content. Update Purpose after archive.
## Requirements
### Requirement: 文章內容模型
Sanity SHALL 提供 `article` document，讓業主不改程式碼就能發文。

必填欄位：`slug`、`title`、`excerpt`、`publishedAt`。
雙語成對欄位：`title`／`titleEn`、`excerpt`／`excerptEn`、`keywords`／`keywordsEn`、
`coverImageAlt`／`coverImageAltEn`，以及每個段落的 `body`／`bodyEn`（rich text）與 `paragraphs`／`paragraphsEn`（純文字，為既有文章保留）。
另有 `coverImage`、`updatedAt`、`category`、`sections`（小標＋內文陣列）、`relatedExperiences`、`relatedProducts`。

每個段落 SHALL 至少有 `body` 或 `paragraphs` 其中之一。中文頁 SHALL 依 `body` → `paragraphs` 的順序取內文；
英文頁 SHALL 依 `bodyEn` → `paragraphsEn` → `body` → `paragraphs` 的順序取內文。

英文欄位留空時 SHALL 回退中文內容，SHALL NOT 讓英文頁出現空白區塊。

#### Scenario: 業主在 Studio 發一篇新文章
- **WHEN** 業主填妥 slug、標題、摘要、發布日期並發布
- **THEN** 文章出現在所屬分類的列表與詳細頁網址，不需要任何程式碼改動

#### Scenario: 只填中文沒填英文
- **WHEN** 文章的 `titleEn`／`excerptEn`／`bodyEn`／`paragraphsEn` 留空
- **THEN** 英文詳細頁顯示中文內容，頁面結構完整、不出現空白段落

#### Scenario: 中文改用 rich text、英文仍是舊欄位
- **WHEN** 段落有 `body`（中文 rich text）與 `paragraphsEn`（英文純文字），沒有 `bodyEn`
- **THEN** 中文頁顯示 `body`，英文頁顯示 `paragraphsEn`，SHALL NOT 讓英文頁退回中文

#### Scenario: 既有文章不改資料
- **WHEN** 文章只有 `paragraphs`／`paragraphsEn`、沒有 `category`
- **THEN** 文章以茶知識身分、在原網址照常顯示，內容與升級前相同

### Requirement: 文章列表頁
`/tea-guide`（含 `/en` 變體）SHALL 列出分類為茶知識（含未填分類）的已發布文章，SHALL NOT 列出旅遊文章，並以 `revalidate = 3600` 快取。

#### Scenario: 正常列出文章
- **WHEN** 使用者造訪 `/tea-guide`
- **THEN** 頁面列出各篇茶知識文章的封面圖、標題與摘要，點擊進入該篇文章頁

#### Scenario: Sanity 取不到資料
- **WHEN** Sanity 查詢失敗（`getArticles` 捕捉例外後回傳空陣列）
- **THEN** 頁面正常算繪並顯示空狀態，SHALL NOT 拋錯或回 500
  ——內容平台掛掉不該把整個網站帶下去

### Requirement: 文章詳細頁
茶知識文章的詳細頁 SHALL 是 `/tea-guide/[slug]`，旅遊文章 SHALL 是 `/travel/[slug]`（皆含 `/en` 變體）。
兩者 SHALL 在請求時動態產生、SHALL NOT 使用 `generateStaticParams`（頁面讀語系 header；build 時若沒有任何文章，
預先產生會讓路由被標成靜態、執行時整區 500），內容以 Sanity 查詢的 1 小時快取（`revalidate = 3600`）與 webhook 清除更新。

#### Scenario: 造訪存在的文章
- **WHEN** slug 對應到一篇已發布文章，且網址的分類與文章分類相符
- **THEN** 顯示文章內容，metadata 帶該網址的雙語 hreflang

#### Scenario: 用錯的分類網址造訪
- **WHEN** 以 `/tea-guide/<slug>` 造訪一篇旅遊文章，或以 `/travel/<slug>` 造訪一篇茶知識文章
- **THEN** 永久轉址到該文章正確分類的網址（英文頁保留 `/en`），SHALL NOT 在兩個網址各顯示一份

#### Scenario: 造訪不存在的文章
- **WHEN** slug 查無對應文章
- **THEN** 回傳 404（`notFound()`），SHALL NOT 顯示空殼頁面

#### Scenario: 該分類還沒有任何文章
- **WHEN** 旅遊區一篇文章都沒有時，造訪 `/travel/<任意 slug>`
- **THEN** 回 404（或該 slug 是茶知識文章時 308 轉址），SHALL NOT 回 500

### Requirement: 文章頁輸出結構化資料
文章頁 SHALL 同時輸出 `Article`、`BreadcrumbList` 兩組 JSON-LD；
當文章的 `sections` 構成問答內容時，SHALL 另外輸出 `FAQPage`。
FAQPage 的答案 SHALL 取自該段實際顯示的內文的純文字（rich text 轉純文字時表格每列以「 / 」相連、圖片略過），SHALL NOT 含連結標記。
`BreadcrumbList` 第二層 SHALL 指向文章所屬分類的列表頁。

> 這是這個 change 的主要目的：AI 搜尋引用的是「回答問題的內容」而非商品頁，
> 沒有結構化資料，內容再好也拿不到引用。

#### Scenario: 文章頁的結構化資料
- **WHEN** 使用者（或檢索器）取得文章詳細頁的 HTML
- **THEN** 頁面含 `Article` 與 `BreadcrumbList` 兩個 `application/ld+json` 區塊，
  且 `Article` 的 `datePublished` 取 `publishedAt`，有 `updatedAt` 時另帶 `dateModified`

#### Scenario: rich text 段落的 FAQ
- **WHEN** 問句小標的段落內文是 rich text（含連結與清單）
- **THEN** FAQPage 該題的答案是純文字，連結只留文字、清單項目各自成行

#### Scenario: 旅遊文章的麵包屑
- **WHEN** 取得旅遊文章詳細頁的 HTML
- **THEN** `BreadcrumbList` 第二層指向 `/travel`（英文頁 `/en/travel`）

### Requirement: 文章納入 sitemap 與 llms.txt
`sitemap.ts` SHALL 動態納入 `/tea-guide` 與每篇文章所屬分類網址的中英文版本，
`lastModified` 取 `updatedAt ?? publishedAt`；`/travel` 列表頁 SHALL 只在至少有一篇旅遊文章時納入。`llms.txt` SHALL 列出文章連結。

#### Scenario: 新文章進入 sitemap
- **WHEN** 業主發布一篇新文章
- **THEN** `/sitemap.xml` 出現該文章所屬分類網址的 zh 與 en 兩筆項目

#### Scenario: 還沒有旅遊文章
- **WHEN** 沒有任何分類為旅遊的文章
- **THEN** `/sitemap.xml` 不含 `/travel`

### Requirement: 段落內的自動連結
文章段落 SHALL 自動把手機號碼轉成 `tel:` 連結，並把 `relatedExperiences` 的體驗名稱
連到對應體驗頁。判斷失準時 SHALL 寧可漏連，不可連錯。
rich text 內文 SHALL 只對沒有手動連結的文字套用自動連結，並保留原有的粗體、斜體標記；
「全文只連第一次」SHALL 跨純文字與 rich text 段落一起計算。

#### Scenario: 手機號碼轉成可撥打連結
- **WHEN** 段落出現 `09xx-xxx-xxx` 格式的號碼
- **THEN** 轉成去掉連字號的 `tel:` 連結；同一段出現兩次就連兩次
  ——讀者在哪一段想打都該點得到

#### Scenario: 不是電話的數字不動
- **WHEN** 段落出現時間（`08:00 到 22:00`）、日期（`8 月 22 日到 10 月 11 日`）、
  市話、或沒有連字號的號碼寫法
- **THEN** 原文不變——寧可漏判，也不要讓讀者撥錯號碼

#### Scenario: 體驗名稱只連第一次
- **WHEN** 同一篇文章多個段落提到同一個體驗名稱
- **THEN** 只有第一次出現的位置連到體驗頁，之後維持純文字
  ——整篇滿是連結會讓內文難讀

#### Scenario: 沒有關聯體驗
- **WHEN** 文章未設定 `relatedExperiences`
- **THEN** 段落文字原封不動輸出

#### Scenario: 手動連結裡的文字不再自動連結
- **WHEN** rich text 裡一段已經手動加了連結的文字含有電話或體驗名稱
- **THEN** 保留手動連結，SHALL NOT 在裡面再套一層自動連結

### Requirement: rich text 內文排版
rich text 內文 SHALL 支援：段落內小標（h3）、粗體、斜體、項目清單、編號清單、連結、圖片、表格。

- 以 `/` 開頭的連結是站內連結；英文頁 SHALL 自動加 `/en` 前綴，已經以 `/en` 開頭的 SHALL NOT 重複加
- `http(s)` 連結 SHALL 開新分頁並帶 `rel="noopener noreferrer"`
- 圖片的替代文字在 Studio 為必填，頁面 SHALL 輸出為 `alt`
- 表格 SHALL 可設定第一列為表頭，手機寬度下可橫向捲動而不撐破版面

#### Scenario: 英文頁的站內連結
- **WHEN** `bodyEn` 有一個 `href` 為 `/products/alishan-jin-xuan` 的連結
- **THEN** 英文頁的連結指向 `/en/products/alishan-jin-xuan`

#### Scenario: 外部連結
- **WHEN** 內文連結指向 `https://` 開頭的外部網站
- **THEN** 連結開新分頁並帶 `rel="noopener noreferrer"`

### Requirement: 文末推薦茶葉
文章 SHALL 可以設定 `relatedProducts`（產品網址代稱陣列）。詳細頁 SHALL 在內文之後列出其中**目前上架中**的茶，
依填寫順序、不重複，每款連到 `/products/<slug>`（英文頁加 `/en`）。

#### Scenario: 代稱填錯或茶已下架
- **WHEN** `relatedProducts` 含一個查無此茶或已下架的代稱
- **THEN** 那一款不顯示，其餘照常顯示；SHALL NOT 出現連到 404 的卡片

#### Scenario: 沒有設定推薦茶葉
- **WHEN** 文章未設定 `relatedProducts`，或其中沒有任何上架中的茶
- **THEN** 不顯示推薦茶葉區塊

### Requirement: 旅遊攻略區
文章 SHALL 可以設定 `category`：`tea`（茶知識）或 `travel`（嘉義旅遊；先從阿里山、梅山寫起），未填視為 `tea`。
`/travel`（含 `/en`）SHALL 列出旅遊文章，版面與 `/tea-guide` 一致，並以 `revalidate = 3600` 快取。
沒有任何旅遊文章時，`/travel` SHALL 顯示空狀態並輸出 `noindex`。

#### Scenario: 還沒有旅遊文章
- **WHEN** 使用者造訪 `/travel`，而 Sanity 沒有分類為旅遊的文章
- **THEN** 頁面顯示空狀態、回 200，HTML 帶 `noindex`

#### Scenario: 有旅遊文章
- **WHEN** 至少有一篇分類為旅遊的文章
- **THEN** `/travel` 列出它們、可被索引，且 SHALL NOT 列出茶知識文章

