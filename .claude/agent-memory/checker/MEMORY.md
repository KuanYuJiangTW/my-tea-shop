# checker 的記憶

一行一條，開頭標日期。只記「下次能直接照做的」——這次驗了什麼屬於 WORKLOG。
超過 40 條時合併同類、刪掉不再成立的。

## 環境雜訊（不是程式的錯）

- 2026-08-31（種子）`tsc` 報 `.next/dev/types/routes.d.ts` 語法錯誤＝dev server 正在寫入的產生檔，非缺陷。先確認錯誤路徑是不是 `.next/`，是就排除環境，不要去改原始碼。來源：`.claude/commands/verify.md`。
- 2026-08-31（種子）`npm run lint` 目前有 36 個 warning 屬既有債務，門檻只看 **0 error**（JUDG-5）。用 warning 數量判 FAIL 是誤判。

## 沒有鑑別力的證據（JUDG-8）

- 2026-08-31（種子）四件套（test／tsc／lint／build）**完全抓不到純文字檔的內容錯誤**。`public/llms.txt` 曾把導覽價格寫成 250（實際 450）而四項全綠。驗對外文案要直接讀檔比對，不能引用建置結果。
- 2026-08-31（種子）`git push` 成功**不等於已部署**——Vercel 曾漏接一次 webhook，修正在線上多躺 15 分鐘。要驗線上狀態就去打線上 URL，不要用 push 成功當證據（JUDG-9）。

## 驗證招式

- 2026-11-07 驗 openspec 文件：文中引用的路徑／路由逐個確認存在，見 [spec-ghost-paths](feedback_spec_ghost_paths.md)。

- 2026-08-31（種子）新增要進版控的 `.claude/` 子項後，用 `git check-ignore -v <路徑>` 實查——該目錄的 `.gitignore` 是 `.claude/*` 加白名單制，漏加白名單會靜默被忽略。

- 2026-11-07 後台 API 測試常把 `withAdminAuth` mock 成 identity（如 `admin-experience-active.test.ts`）→ 那份測試**證明不了** 401 與 audit action 字串；401 只能靠 `route-auth-coverage.test.ts`（靜態掃描有包 guard），audit 的 action 值無自動測試，驗 spec 的「401／稽核」Scenario 要標「僅靜態涵蓋」。
- 2026-11-07 `npx tsc --noEmit | tail` 的 `$?` 是 tail 的 exit code，不是 tsc 的；看輸出是否為空才準。
- 2026-12-17 想核對 DB 的 products 實際資料：用 `.env.local` 的 anon key 打 REST 會回 `[]`（RLS 擋），驗不到；llms.txt／slug 與 DB 一致與否只能標「靜態比對（`src/data/products.ts`＋實作者 next start 紀錄）」，不要硬說已驗。
- 2026-12-17 驗「搬出共用函式、邏輯不變」：`diff <(git show HEAD:舊檔 | sed -n 範圍) <(sed -n 範圍 新檔)`，只剩 `export` 差異即逐行等價。
- 2026-12-18 用別人留的 build log／正在跑的 `next start` 當證據前，先 `find src messages -newer <log> -type f` 看有沒有原始檔比 log 新；有就標「build 證據早於該檔修改」（時間戳比對是最快的新鮮度檢查）。
- 2026-12-18 比對本機與正式站頁面：自寫 node fetch 腳本抽 `<article>` 文字／href／ld+json（本機網址換成正式網址），放 scratchpad；Git Bash 的 curl 會把 `/path` 當 Windows 路徑展開，只影響 `-w` 印出的標籤，不影響請求。
