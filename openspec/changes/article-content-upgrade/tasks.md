# 任務：文章系統升級

> 開工前讀 `design.md`（D1–D12）。新增的介面文字（旅遊區列表、推薦茶葉區塊）要在 PR 說明列給業主看。

## 1. 依賴與資料層

- [x] 1.1 `@portabletext/react` 改列直接相依，版本維持 6.0.3（`package.json`、`package-lock.json` 各 +1 行；見 lessons 2026-12-18）
- [x] 1.2 `src/sanity/schemas/article.ts`：`category`、段落 `body`／`bodyEn`（D2）、`relatedProducts`（D6）；段落驗證改成 `body` 或 `paragraphs` 至少一個（D1）
- [x] 1.3 `src/sanity/queries.ts`：三個文章查詢帶 `category`；單篇查詢帶 `body`／`bodyEn`（圖片展開 url 與尺寸）與 `relatedProducts`
- [x] 1.4 `src/lib/article-paths.ts`：`articleCategory`、`articlePath`、`articleListPath`（D7、D9）
- [x] 1.5 `src/lib/article-rich-text.ts`：段落取內文（D1 順序）、rich text 自動連結（D3）、轉純文字（D5）、站內連結加 `/en`（D4）、推薦茶葉比對（D6）
- [x] 1.6 `src/lib/articles.ts`：型別更新；`getArticles(category?)`

## 2. 頁面

- [x] 2.1 `src/components/article/ArticleDetail.tsx`：從 `tea-guide/[slug]/page.tsx` 抽出，支援兩種分類、分錯區轉址（D7、D8）
- [x] 2.2 `src/components/article/RichTextBody.tsx`：清單、h3、連結、圖片、表格（D2、D4）
- [x] 2.3 推薦茶葉區塊（D6）
- [x] 2.4 `/tea-guide/[slug]`、新增 `/travel/[slug]` 改用共用元件；兩邊都不寫 `generateStaticParams`（D12）
- [x] 2.5 `/tea-guide` 只列茶知識；新增 `/travel` 列表（空時 noindex）
- [x] 2.6 首頁與 `GuideLink` 連到文章時改用 `articlePath`
- [x] 2.7 `messages/zh.json`、`messages/en.json` 新增 `travelGuide` 與推薦茶葉字串

## 3. 收錄與快取

- [x] 3.1 `sitemap.ts`：文章網址依分類；有旅遊文章才收 `/travel`
- [x] 3.2 `/api/sanity-webhook` 清除清單加 `/travel`、`/travel/[slug]`（D11）

## 4. 驗證

- [x] 4.1 單元測試（另加 RichTextBody、RelatedProducts 算繪與 Sanity schema 編譯檢查；RichTextBody 的 /en 前綴與 schema 檢查做過反向驗證）：`article-paths`、`article-rich-text`（取內文順序、自動連結含跨格式只連第一次與不套手動連結、純文字、`/en` 前綴、推薦茶葉略過下架）、sitemap 依分類、webhook 清單
- [x] 4.2 既有測試改路徑（`booking-reachability` 讀詳細頁原始碼的位置）
- [x] 4.3 `/verify` 四項全綠
- [x] 4.4 `next start` 實測：萬鷺朝鳳中英文與升級前內容相同、`/travel` 空狀態 200 且 noindex、錯區網址轉址、不存在 slug 404
- [x] 4.5 checker 驗收（2026-12-18，11 條全 PASS）
