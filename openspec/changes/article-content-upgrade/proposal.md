## Why

`docs/content-strategy.md` 要開始大量寫茶知識與阿里山旅遊攻略，目的是讓讀者因為信任而買茶、訂體驗。現在的文章系統有三個硬傷，撐不起這個目的：

- **內文是純文字**（`sections[].paragraphs: string[]`）：不能放內文連結、清單、表格、段落圖片。沖泡參數需要表格；從文章連到產品頁是導購的主要路徑，現在只能靠 `article-links.ts` 認電話與體驗名稱
- **文末只能推薦體驗**（`relatedExperiences`），不能推薦茶葉
- **沒有分類**：旅遊文章只能掛在 `/tea-guide` 底下，麵包屑寫「茶知識」

背景數據（WORKLOG 2026-11-07、12-17）：鳥季後非賞鳥頁點擊每天約 1 次，產品名與品牌半年 0 條查詢；萬鷺朝鳳攻略文證明「把問題答滿的第一手文章」能排進前三、被 AI 引用。

（BACKLOG #5，2026-12-18 立案即開工。旅遊區網址業主選 `/travel`。）

## What Changes

- 每個段落新增 rich text 內文 `body`／`bodyEn`（PortableText）：小標（h3）、粗體、斜體、項目與編號清單、連結、段落圖片（必填替代文字）、簡單表格。舊的 `paragraphs`／`paragraphsEn` 保留並照常顯示——**既有文章不改任何 Sanity 資料**
- 電話與體驗名稱的自動連結延伸到 rich text 內文（沒有手動連結的文字才套用）
- 內部連結在英文頁自動加 `/en`；外部連結開新分頁
- FAQPage 結構化資料改從 rich text 取純文字
- 新增「文末推薦的茶葉」`relatedProducts`（填產品網址代稱），只顯示上架中的茶，填錯或下架的自動略過
- 新增分類 `category`（茶知識／阿里山・梅山旅遊），未填視為茶知識
- 新增旅遊區：`/travel` 列表與 `/travel/[slug]`，與茶知識共用詳細頁；分錯區的網址永久轉址到正確區。沒有旅遊文章時列表頁 noindex、不進 sitemap、不放導覽列
- `@portabletext/react` 改列直接相依（版本不變）

**不在本次範圍**：萬鷺朝鳳攻略文改成新格式（要寫入 Sanity，寫入即上線，另案處理）、導覽列的旅遊區入口（等第一篇旅遊文章）、`llms.txt` 自動產生（BACKLOG #3）、作者 Person 結構化資料（要等業主回答 content-strategy Q6）。

## Capabilities

### Modified Capabilities

- `tea-knowledge-articles`：內容模型、列表頁、詳細頁、結構化資料、sitemap、自動連結都有改動；新增內文排版、文末推薦茶葉、旅遊攻略區三項需求

## Impact

- Sanity schema：`src/sanity/schemas/article.ts`（只新增欄位，舊欄位保留）
- 資料層：`src/sanity/queries.ts`、`src/lib/articles.ts`、新增 `src/lib/article-paths.ts`、`src/lib/article-rich-text.ts`
- 頁面：`src/app/tea-guide/`、新增 `src/app/travel/`、共用詳細頁 `src/components/article/`
- 連到文章的地方：`src/app/page.tsx`、`src/app/experiences/[slug]/GuideLink.tsx`
- `src/app/sitemap.ts`、`src/app/api/sanity-webhook/route.ts`
- `messages/zh.json`、`messages/en.json`：新增旅遊區與推薦茶葉的介面字（**對外文案，PR 說明列給業主看**）
- `package.json`／`package-lock.json`：各 +1 行
