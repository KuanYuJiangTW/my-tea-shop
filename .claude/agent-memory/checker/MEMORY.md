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
- 2026-12-18 本機 `python` 是 WindowsApps 空殼（exit 49、無輸出），腳本一律用 `node`。驗「有沒有照抄某來源」：把來源逐字存成 txt，去標點後用 node 做最長共同子字串（逐行掃草稿，印 ≥7 字者），比肉眼可靠。
- 2026-12-18 驗內容草稿的「⚠ 標記齊全」：同一個數字在總表、各段落、研究節三處常標得不一致（表格漏標、段落有標；或推論數字沒標）；要逐數字三處對照，不能只看有沒有 ⚠。
- 2026-12-18 驗草稿「來源編號↔網址表」：node 抽出表格每列網址，`includes` 比對筆記全文即可；但**行內提到卻沒編號的數字**（如「網友」「另一篇」）要另外人工找。
- 2026-12-19 驗「業主原話逐字」：把對話原話用 `<<'EOF'` heredoc 存成 base.txt，node 取文件中 `> ` 開頭的引文行做 `includes` 精確比對（兩個方向都比，抓多出／缺漏）；比肉眼可靠。
- 2026-12-17 驗「搬出共用函式、邏輯不變」：`diff <(git show HEAD:舊檔 | sed -n 範圍) <(sed -n 範圍 新檔)`，只剩 `export` 差異即逐行等價。
- 2026-12-18 用別人留的 build log／正在跑的 `next start` 當證據前，先 `find src messages -newer <log> -type f` 看有沒有原始檔比 log 新；有就標「build 證據早於該檔修改」（時間戳比對是最快的新鮮度檢查）。
- 2026-12-18 比對本機與正式站頁面：自寫 node fetch 腳本抽 `<article>` 文字／href／ld+json（本機網址換成正式網址），放 scratchpad；Git Bash 的 curl 會把 `/path` 當 Windows 路徑展開，只影響 `-w` 印出的標籤，不影響請求。
- 2026-12-19 docs/*.md 是 CRLF：逐行比對引文時 `line.slice(2)===原話` 會因行尾 `\r` 全部誤判不同；改用 `text.includes(原話)`，或先 `replace(/\r/g,'')`。
- 2026-12-19 驗「來源編號↔網址」：node 抽草稿表格 `| S\d+ | URL |`，逐個 `includes` 於研究筆記全文＋前輪筆記資料夾；筆記內編號（T1…）與草稿編號（S27…）不同，要靠 URL 對，不靠編號。
- 2026-12-19 實作者在既有 markdown 表格「後面」追加列時，常夾著原本的空行→新列脫離表格、渲染壞掉（`owner-source-quotes.md` §3B.6 發生過）。驗「表內新增列」要 `sed -n` 看表尾前後有無空行，不能只看列內容對不對。
- 2026-12-19 同一行狀態句在 WORKLOG 被局部更新時，括號裡的版本號（「第 2 版」）常忘了跟著改；驗狀態行要整句讀、核對前後版本號一致。
- 2026-12-19 驗「N 個來源網址」：先 `grep -oE 'https?://[^ )）、，]+' | sort -u | wc -l` 自己數，派工訊息的數量會和文件不符（說 23、實際 22）；批次 curl 寫成 `while read u` 腳本放 scratchpad，一次跑完，轉址後的 url_effective 要一併記。
- 2026-12-19 驗「研究結論有報告支撐」：研究報告把事實與【推論】分開標；文件把【推論】寫成肯定句才算 FAIL，抽樣時優先挑文件裡語氣最肯定的句子（如「沒人整理」「沒人寫」）去對報告原行。
