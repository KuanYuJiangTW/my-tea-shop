# 教訓紀錄（LESSONS）

> 踩坑當下就 append 一條，格式與合格判準見 maintenance.md MAINT-2。滿 30 條照 MAINT-4 精簡。
> **歸檔區在檔末**——重複主題已升格為 judgment.md 的正式規則，原條目壓成一行；
> 完整原文在 git 歷史與 `.claude/backups/lessons.md.20260806.bak`。

## 2026-08-06 把 class 字串抽到共用模組，Tailwind 卻掃不到——content glob 逐目錄列舉的坑
- 情境：狀態徽章的 class 從三個頁面抽到 `src/lib/admin-status.ts` 做單一事實來源。`tailwind.config.ts` 的 content 原本逐目錄列舉 `src/pages`、`src/components`、`src/app`——**不含 `src/lib`**。於是只被該檔引用的 `status-warn` / `status-warn-soft` 完全沒有生成
- 代價：差一步就讓「待付款徽章沒有底色」上線。而且極難察覺——其他 status 色因為前台 `AccountClient.tsx` 也用到而正常生成，只有 admin 獨有的那一組是空的，肉眼掃過 config 與程式碼都看不出問題。抓到它的是「從建置產物 CSS 讀出每個 token 的實際 rgb 再比對」這道驗證
- 規則：**content glob 一律寫 `./src/**/*.{js,ts,jsx,tsx,mdx}`，不要逐目錄列舉**——逐目錄等於埋一條「共用模組不可以含 class 字串」的隱含規則，沒有人會知道。另：**把 class 字串搬到新位置後，必須從建置產物確認該 class 真的生成**，不能只看程式碼改對了
- 去處：暫存於此（本條的「期望值要落在產物上，不是原始碼上」已是 JUDG-8 的第三個判準；留在這裡的是 content glob 這個具體坑）

## 2026-08-08 用「兩兩比對」的數字，否定了一個關於「序列」的設計
- 情境：首頁淺底是 `cream → cream-light → white` 三段依序變亮。我量出三者兩兩只差 2%，判定「視覺上是同一片，等於做了三段變化卻一段都看不出來」，於是收成兩層，全站 101 處 `bg-tea-cream-light` → `bg-tea-cream`
- 代價：業主看 preview 第一眼就發現首頁「本季精選」與「茶山體驗」變同色、關於我們有三段連成一片，全數回退（前台 55 + admin 44 + 五個頁面的段落序列）。他對原版的形容是「好看的漸層」——**那個漸層就是我判定為「看不出來」的東西**。兩兩差 2% 沒錯，但三段累積 4.3% 而且有方向；方向感不會出現在「兩個色的對比值」裡
- 規則：**改動一組「有順序」的視覺元素前，先確認你的量測方式跟它的作用方式是同一件事**。相鄰色差、對比值這類兩兩比較的指標，量不出漸進、節奏、累積這類序列屬性。判斷「這個差異看不看得出來」時，要問的是「在它實際被觀看的情境下」——連續捲動經過三段，和把兩個色塊並排比對，是完全不同的觀看方式
- 去處：暫存於此（與 JUDG-8 同源但方向相反：JUDG-8 講「證據要有鑑別力」，這條講**鑑別力太強也是問題**——用高解析度的尺去量低解析度的效果，會把刻意的細微差異誤判成雜訊。已寫進 `docs/design-system.md` 2.1.1 的警告框）

## 2026-08-11 字型還沒載完就量版面，量到的是 fallback 字型的尺寸
- 情境：修 Header 在 768px 的水平溢出。`navigate` 之後直接跑 `getBoundingClientRect`，量到 logo 65px、EN 導覽連結合計 336px，據此算出「缺 58px」並照這個預算設計修法。實際上 `next/font` 的三支字型還在載，量到的是 fallback 字型的排版——字型 ready 後 logo 是 106px，真正的缺口是 132px
- 代價：整套尺寸預算算錯。第一版修法（nav gap 收到 20px ＋ 精簡右側）量出 `scrollWidth == clientWidth`，看起來修好了，實際上是**三個英文連結折成兩行硬塞進去**的假通過；而且那個折行在改前就存在，我第一輪完全沒看見。差點照這個假證據回報完成
- 規則：**量版面尺寸的腳本，第一行一律 `await document.fonts.ready`**。並且**每次量寬度都要一起量高度**（`getBoundingClientRect().height`），用高度判斷有沒有折行——單看寬度或 `scrollWidth` 分不出「放得下」與「折行之後才放得下」。要確認量測時機沒問題，就同一段量兩次（載入當下、字型 ready 後）比對，不一致以後者為準
- 去處：暫存於此（JUDG-8「證據要有鑑別力」的延伸：`scrollWidth == clientWidth` 這個證據分不出「真的放得下」與「內容自己折行了」，屬於典型的無鑑別力證據）

## 2026-08-11 flex 版面吃緊時，「誰讓步」不指定就由瀏覽器替你決定——它挑了品牌 logo
- 情境：1024px ＋ 英文 ＋ 登入長名字時，header 整列差約 10px。flex 預設每個項目 `flex-shrink: 1`，瀏覽器把缺口分攤下去，結果被壓的是 logo——「霧抉茶」擠成兩行、SVG 從 34 縮到 30。而同一列裡明明有一個**本來就設計成會讓步**的元素（使用者名稱有 `max-w-[80px] truncate`，壓縮它只會多出省略號）
- 代價：這個症狀在站上活了不知多久。它不會報錯、不會溢出、`scrollWidth == clientWidth` 完全正常，只有量高度才看得出來（`brandH` 28 → 56）
- 規則：**一列 flex 裡若有「絕不能變形」的元素（logo、圖示、徽章），就明確標 `flex-shrink-0`，讓缺口落到有 `truncate`／`line-clamp` 的那個元素上**。判準：問「這列不夠寬時，我希望誰先讓步？」——答得出來就把答案寫進 class，答不出來表示版面配置還沒想清楚。特別注意 SVG 圖示：它們是 flex item，不標 `flex-shrink-0` 會被壓成變形的橢圓，而且沒有任何錯誤訊息
- 去處：暫存於此（與同日「字型還沒載完就量版面」同源：兩者的共同點是**沒有溢出不代表版面是對的**，折行與變形都是無聲的）

## 2026-08-17 `/en` 是 middleware rewrite 不是路由段——三處 `pathname` 判斷同時被繞過
- 情境：業主轉來 Google Search Console 的「網頁未編入索引」通知，查 SEO 時發現根因是 `/en/*` 由 `src/proxy.ts` 內部 rewrite 到無前綴路徑，**沒有 `[locale]` 路由段**。凡是拿 `pathname` 做判斷的邏輯都得自己處理 `/en`，而三處都忘了：(a) 後台守衛 `pathname.startsWith("/admin/")` 對 `/en/admin/...` 不成立 → 未登入可讀後台營收；(b) `langAlternates` 的 `canonical: path` 讓每個英文頁宣告中文頁為正式版本 → 英文頁全被排除索引；(c) `robots.txt` 的 Disallow 清單沒有 `/en` 版本 → `/en/cart` 反而可抓取
- 代價：(a) 是線上安全漏洞，存在期間不明；(b) 讓 16 個英文網址的 SEO 長期歸零，且要等 Google 重新抓取才會恢復。三個都是同一個心智模型缺口造成的，卻分別在三次不同的開發中埋下
- 規則：**改動或新增任何讀 `request.nextUrl.pathname`／依路徑做分支的邏輯前，先確認它有沒有處理 `/en` 前綴**。判斷路由身分一律用 rewrite 後的路徑（`proxy.ts` 的 `routePath`）；面向外部的 URL（canonical、og:url、轉址目的地）一律用帶當前語言前綴的路徑。新增這類邏輯時，測試一律 zh／en 成對寫（見 `src/__tests__/admin/proxy-locale-guard.test.ts` 與 `src/__tests__/seo/canonical.test.ts` 的寫法）
- 去處：暫存於此。與 2026-08-08「兩兩比對否定序列設計」不同類；這條屬「同一個隱含前提在多處各壞一次」，若再出現第二個 locale 就升格為 playbook 規則

## 2026-08-21 後台「重排」以顯示順序為基準重新編號，把自動規則固化成手動設定
- 情境：體驗排序的前台規則是「釘選 → 季節 → sort_order → id」，後台清單也照這個規則顯示（想讓業主看到實際結果）。重排功能是「把當下看到的順序整份重新編號成 (順位+1)×10」。業主為了測試按了一下移動——那一刻萬鷺朝鳳因為季節排第一，於是 **季節造成的第一名被寫成 sort_order=10**，自動排序悄悄變成手動，季節結束也不會退回
- 代價：只有測試按鈕就中招，而且**沒有任何錯誤訊息**——畫面看起來完全正常，是後來查排序輸入才發現 sort_order 不再是預設值。若沒發現，10/11 賞鳥季結束後首張會一直掛著一個訂不到的活動
- 規則：**當排序（或任何設定）由「自動規則 ＋ 手動基準」疊出來時，編輯介面必須編輯手動基準本身，不能編輯疊加後的結果**。做法：後台分兩區顯示——「實際結果」唯讀，「手動順序」才是可編輯的那份；重新編號一律以手動基準排序後的清單為輸入。同理適用於任何「預設值 ＋ 覆寫」的設定畫面
- 去處：暫存於此（與 JUDG-6「收緊權限前先查誰在用」同類：改動之前要先分清楚你動到的是哪一層）

## 2026-08-23 route 加一個 filter 方法，手刻的 Supabase chain mock 一次紅 7 條、訊息卻不指向原因
- 情境：cron route 新增一段查詢用了 `.in("status", [...])`。該檔的測試自己手刻 chain mock，只定義了 `select/eq/lt/order/update/delete`——沒有 `in`。同一個資料夾裡另一支測試的 mock 有 `in`，所以是「有些檔會過、有些不會」
- 代價：9 條變成 7 failed | 2 passed，而且**每一條的錯誤都長得像業務邏輯壞掉**（回傳 undefined、欄位對不上），沒有一條說「mock 少一個方法」。tsc 全綠，因為 mock 是 `Record<string, unknown>`，型別根本不管
- 規則：**手刻 chain mock 時，未定義的方法要明確炸開並指名自己**——加一層 Proxy 兜底，認得的回 `this`，不認得的 `throw new Error("mock chain 缺 ." + prop + "()")`。同一批測試共用同一個 mock 工廠，不要每個檔各刻一份（本 repo 的 `request-cron` 與 `request-demand` 就是各刻一份才出現落差）。改 route 的查詢鏈之後，跑的是**全部**測試而不是新加的那幾條
- 去處：暫存於此（與 JUDG-8 同源：綠燈與紅燈都要問「它到底在測什麼」）

## 2026-08-23 兩支 SQL 有執行順序相依時，用 information_schema 檢查解掉，而不是寫在註解裡
- 情境：新增體驗類型的 `add_egret_half_day.sql` 要設 `accepts_requests`／`request_start_times`，但那些欄位是另一支 `add_experience_requests.sql` 才建的。業主是在 Supabase SQL Editor 手動貼上執行的，沒有 migration 工具管順序
- 代價：這次沒出事，但「檔頭註解寫『請先跑另一支』」在人工流程裡等於沒有保護——貼錯順序就是 `42703 column does not exist`，而且是整段 rollback，前面成功的 INSERT 也一起沒了
- 規則：**手動執行的 SQL 之間有欄位相依時，把相依那段包進 `DO $ IF EXISTS (SELECT 1 FROM information_schema.columns …) THEN … END $`**，讓兩支檔任何順序都能跑。這跟前台程式碼用 `42703`／`42P01` 兩段式 fallback 是同一件事的兩端：**這個 repo 的 code 與 schema 一定會有一段時間不同步，兩邊都要能單獨活著**
- 去處：暫存於此

## 2026-08-31 「這只是 WORKLOG」——我替文件變更自我豁免，直接在 main 上 commit＋push
- 情境：PR #17 合併後要把上線驗證寫進 WORKLOG，心裡認定「只改文件、沒有程式碼」就不必開分支，於是 `git checkout main` 之後直接 commit 並 push
- 代價：違反 CLAUDE.md「使用者沒開口就不開 PR、不動 main 分支」，被使用者抓到並要求處理；多花一個 revert PR 把內容照規矩帶回來
- 規則：**切到 main 之後只能讀不能寫**。commit 任何東西之前先確認 `git status -sb` 第一行不是 `## main...`，是就先 `git checkout -b`。**「只改文件」「只改 WORKLOG」「只改 lessons」都不是例外**——會自我豁免的正好都是這類看起來無害的變更
- 去處：暫存於此。與檔末「hook 擋掉複合命令、commit 落到 main」那條互補——那條是**意外**掉到 main，這條是**刻意**切過去，兩種都要靠 commit 前看 `git status -sb` 擋下（JUDG-2）

## 2026-08-31 護欄去查動態狀態，查不到卻「放行」——等於沒有護欄

- 情境：寫 main 分支護欄 hook，規則要先查目前分支。payload 的 `cwd` 是 Git Bash 形式（`/c/Users/...`），node 拿它當 cwd 會直接拋錯。
- 代價：`currentBranch` 回 null → 分支判定整條跳過，護欄靜默失效。端對端測試印出「目前在 未知分支」才發現；只跑單元測試（分支用參數餵）看不出來。
- 規則：護欄類程式碼查不到狀態時，先窮舉備援來源（`payload.cwd` → `CLAUDE_PROJECT_DIR` → `process.cwd()`）；真的全查不到就在訊息裡明說「狀態未知」，不要當成安全而放行。且必做一次端對端實跑，不能只靠把狀態當參數餵的單元測試。
- 去處：暫存於此。

## 2026-08-31 我用「檔案數」評估一個受工具管理的資產，48 份規格有 45 份根本不合格

- 情境：盤點 OpenSpec 成熟度，我數了 48 份 spec、39 個歸檔（後者還數錯，實際 35），給了 90 分。
- 代價：分數錯得離譜。實跑 `openspec validate --specs` 是 **3 通過、45 失敗**——缺必要區段、還帶著只該出現在 delta 的 `## ADDED Requirements` 標題。而且這正是「提案一直堆在 `changes/` 」的機械性原因：`openspec archive` 同步不了主 spec 就直接中止。我把「工具壞了」誤判成「使用者沒整理」。
- 規則：評估任何**有自己驗證器的資產**（openspec、schema、lint 設定、i18n 訊息檔）時，**先跑那個工具自己的驗證指令**，把輸出當分數依據。檔案數、目錄數、commit 數都只是活動量的代理指標，不能拿來當品質結論。
- 去處：暫存於此。與 JUDG-8「證據要有鑑別力」同源——數量從來不是鑑別力。

## 2026-08-31 隔離了狀態的第一個來源，卻漏掉備援鏈的另外兩個——PR 綠、合併後 main 紅

- 情境：guard 的 `currentBranch()` 為了不 fail-open，改成依序試 `payload.cwd` → `CLAUDE_PROJECT_DIR` → `process.cwd()`。測試只把 `payload.cwd` 指到非 repo 目錄。
- 代價：CI 上退到 `process.cwd()`＝checkout 在 main 的 repo，分支規則誤觸發，6 個「預期放行」的案例全紅。**而 PR 的 CI 跑在 merge ref 上（分支名不是 main）所以是綠的——這個缺陷只在合併進 main 之後才看得見**，等於帶著綠燈把 main 弄紅。
- 規則：測試若依賴「當下環境的某個狀態」，要把該狀態的**所有取得路徑**都隔離掉，不是只蓋第一個（子行程要同時設 `cwd`、`env`、以及傳進去的 payload）。另外：**CI 在 PR 與在 main 上跑的環境不同**（分支名、觸發事件都不同），對分支／環境敏感的驗證要在兩種情境各跑一次；本機重現法是 `git checkout main` 後把待驗檔案 `git checkout <branch> -- <file>` 拉過來跑。
- 去處：暫存於此。與檔末「護欄查不到狀態卻放行」那條互為一對——那條講不能 fail-open，這條講防 fail-open 的手段會反過來污染測試。

## 2026-09-02 我提的方案業主三個月前否決過，而我讀了設計系統文件才發現

- 情境：做完三份視覺稽核報告、提出「淡綠字改深、綠底按鈕改深、價格改墨色」的改版建議，使用者說「從第一階開始」。動手前才去讀 `docs/design-system.md`，發現 2.3 節白紙黑字寫著這三項在 2026-08-04 全面遷移過（39 檔）、08-06 依業主決定回退，理由是「整體明度過沉」，且明文寫「請勿再自行『修正』它」。
- 代價：三份報告都在重新發明一個已經被否決的輪子，而且完全沒提到這段歷史。若沒讀文件就直接改，等於第二次踩同一個坑。
- 規則：**提出設計或架構建議之前，先讀該領域的既有規格文件**（本專案是 `docs/design-system.md`、`openspec/specs/`），特別是其中的「已知取捨／刻意不處理／拍板」段落。發現自己的建議與既有拍板衝突時，**先把衝突與當初的理由完整說給使用者聽**，再讓他決定要不要翻案——不要自行判斷「我的分析比較新所以比較對」。
- 去處：暫存於此。CLAUDE.md 鐵律 4 已要求「改高風險區前先讀對應 openspec 規格」，本條把它擴大到「提建議之前」而不只是「改之前」。

## 2026-09-02 `{/* */}` 放在 return 的根元素前面會炸掉整頁

- 情境：替兩個元件的底色改動加註解，寫成 `return (\n  {/* 說明 */}\n  <div>`。
- 代價：`Expected ',', got 'ident'`，首頁直接 500。**`{/* */}` 只有在 JSX 的 children 位置合法**；放在 `return (` 之後、根元素之前，等於「兩個並排的運算式」。同一則訊息裡我改了兩個檔，兩個都炸。
- 規則：**根元素前面的註解要用 JS 註解 `//` 或 `/* */`，不加大括號**；`{/* */}` 只能寫在 JSX 標籤之間。同一則裡若同時改多個檔的 JSX，**先跑 `npx tsc --noEmit` 再開瀏覽器**——我這次直接開瀏覽器，多繞一圈才看到原因（同一天稍早改 AnnouncementBar 用 `//` 就沒事，可見我知道正確寫法，只是沒一致套用）。
- 去處：暫存於此。與下一條同屬「驗證順序」的教訓。

## 2026-09-04 `lib/` 檔直接 import supabase，單元測試就爆——第二次踩才想起專案早有 `-core.ts` 慣例

- 情境：`bird-report.ts` 直接 import supabase client，測試一 import 就把連線拉進來而爆掉。上一次是 `egret-copy.test.ts` 想 import `@/lib/experiences`，當時的繞法是改讀原始碼文字。
- 代價：兩次都花時間在「怎麼 mock」上，而本 repo **早就有現成切法**（`bundle-core.ts`／`product-review-core.ts`）。
- 規則：`lib/` 裡只要**同時**有純邏輯與 I/O，純邏輯一律抽到 `<name>-core.ts` 再測。動手 mock supabase 之前，先 `ls src/lib/*-core.ts` 看有沒有可循的先例。文案類斷言則照 `tea-making-copy.test.ts`／`egret-copy.test.ts` 的慣例讀原始碼文字，不要 import 模組。
- 去處：暫存於此。與 2026-08-23「手刻 Supabase chain mock」互補：那條講 mock 寫壞了，這條講**根本不該走到需要 mock**。

## 2026-09-04 「原始 HTML 裡搜得到這串字」不等於「這個元素有算繪」——next-intl 騙了我兩次

- 情境：驗公告條有沒有掛載、驗鳥況區塊有沒有出現，兩次都用 `curl | grep 關鍵字` 判斷，兩次都判反了。
- 代價：next-intl 會把**整包訊息 JSON 序列化進 HTML** 供 client 端使用，所以「新朋友註冊即送」「最近的鳥況」這些字串**即使元素完全沒算繪也搜得到**。第一次據此以為公告條沒關掉，第二次以為鳥況區塊漏了靜默略過。
- 規則：驗元素存在與否**不要 grep 原始 HTML 的文案字串**。改為：查該元素獨有的 class 或 `data-*`、用 `read_page` 看無障礙樹、或在頁面裡跑 `document.querySelector(...)`。要 grep 就 grep **只會出現在算繪結果**的東西（元素標籤 + class），不要 grep 訊息字典裡也有的文字。
- 去處：暫存於此。

## 2026-09-05 webhook 的 filter 沒涵蓋某個型別時，是「零次投遞」而不是「失敗的投遞」
- 情境：Sanity 發文章後前台六分鐘不換。查到 webhook 存在、Sanity 後台的投遞紀錄全是 200，於是先往「secret 漂了」猜（本機 `.env.local` 自己簽章打正式站確實回 401）。真正的原因是 hook 的 `rule.filter` 只有 `_type == "experience"`，文章發布從來沒產生過任何一次投遞——最後一筆紀錄停在六天前。
- 代價：從 401 這條假線索出發查了三邊 secret，其實 Sanity↔Vercel 一直是對的，漂掉的是與正式環境無關的本機 `.env.local`。
- 規則：查「webhook 沒生效」時，**第一件事是看最近一次投遞的時間戳**，不是看它的狀態碼。時間戳停在事發之前＝根本沒觸發，要去查 filter／trigger；只有時間戳是新的、狀態碼才有意義。查法：`GET https://api.sanity.io/v2025-08-04/hooks/projects/<pid>/<hookId>/attempts`（本 repo 已包成 `npm run check:sanity-hook`）。
- 去處：暫存於此。檢查已自動化為 `scripts/check-sanity-hook.mjs`。

## 2026-09-05 動態渲染的頁面沒有 route cache，`revalidatePath` 清不到它裡面的 fetch
- 情境：同上。以為 `revalidatePath("/tea-guide/[slug]", "page")` 已經涵蓋文章頁。本站因 middleware 的 nonce CSP 幾乎每頁都是動態渲染（`npm run build` 的路由表 `ƒ` 就是），卡住的是 fetch data cache。
- 代價：差點只改 filter 就收工，留下第二個一樣無聲的洞——`ALL_ARTICLES_QUERY` 由 `/tea-guide` 列表頁或 `sitemap.ts` 先寫進快取時，清 `/tea-guide/[slug]` 也清不到它。
- 規則：fetch data cache 的鍵只由請求本身決定，Next 掛上去的隱含 tag 是**第一個寫入它的路由**的路徑（`next/dist/server/lib/implicit-tags.js`）。所以共用查詢一律在 fetch 上下**顯式 `next.tags`**，用 `revalidateTag` 清；`revalidatePath` 只當 route cache 那一層的補充。Next 16 的 `revalidateTag` 第二參數必填，立即過期寫 `{ expire: 0 }`。
- 去處：暫存於此。已落實在 `src/sanity/client.ts` 的 `SANITY_CACHE_TAG`。

## 2026-09-23 攻略文替鳥的行為編了一個原因（「歸巢」），上線一個月沒人發現

- 情境：做萬鷺朝鳳的 SEO 時派研究員查黃頭鷺事實，才發現攻略文、體驗頁、英文版共 5 處寫「3 點到 6 點最壯觀——那是牠們歸巢的時間」（英文 return to roost／head home）。
- 代價：十幾篇官方與新聞來源沒有一篇用「歸巢」，全部定位為南遷過境；業主確認傍晚「大多直接翻過山頭就走」。這句從 2026-08 起餵給 Google 與 AI 檢索器，而測試、JUDG-11 的業主原話檢查都沒攔到——因為它不是價格或設施，是一句「聽起來很合理」的自然現象解釋。
- 規則：對外文案裡任何**因果解釋**（「因為…」「那是牠們…的時間」「所以…」）都要有業主原話或官方／學術出處；兩者都沒有，就只寫看得到的事實（時段、數量、方向），不寫原因。
- 去處：暫存於此（與 JUDG-11 同主題，累積第二例時併入 JUDG-11）。

## 2026-09-24 兩段路寫在同一句，讀者把旁邊的「3 到 5 分鐘」套到了另一段

- 情境：把業主的交通原話寫進導航區塊：「搭公車到橫山站下車，再走到景觀平台停車場，信淳茶居就在旁邊（走路 3 到 5 分鐘）」。
- 代價：業主一眼看出讀起來像「下車走 3 到 5 分鐘就到」，實際橫山站到停車場要 20~24 分鐘。業主原話沒給這段時間，我沒寫，但把另一段的數字擺在它旁邊，等於替它編了一個時間。幸好還在 PR 裡沒上線；搭公車的客人若照舊版估回程時間，會趕不上下山的車。
- 規則：文案寫多段路程時，**每一段都寫出「從哪到哪、多久」**；某段時間未知，就明寫「這段要走一段路，時間請先問我們」，不要讓相鄰的數字被讀者套用過去。
- 去處：暫存於此（與上一條同屬 JUDG-11「對外宣稱要有依據」：這次沒寫錯字面，錯在讀者的合理解讀）。

## 2026-09-24 「視野沒有電線」沒有業主原話，還被我當賣點擴散到 7 處

- 情境：做萬鷺朝鳳 SEO 時，我把既有文案裡的「視野沒有電線橫過」當成已確認的賣點，又寫進攻略文「在哪裡看？」與 llms.txt。copy-guardian 查依據時也只查到「既有文案本來就有」就放行。
- 代價：業主更正——右側與下方有電線，只是拍鳥時擋不到。錯誤說法從 2026-08 上線，被我從 4 處擴散到 7 處，其中 3 處在 Sanity（直接上線）。帶長焦的客人一到現場就看得到。
- 規則：**「既有文案有寫」不等於「有依據」**。要把一句既有宣稱搬到新位置（尤其當賣點、寫進 llms.txt）之前，先在 `docs/owner-source-quotes.md` 找到它的業主原話；找不到就先問，不要沿用。
- 去處：暫存於此。這是一週內第三例（歸巢、兩段路程、電線），同屬 JUDG-11 (b)——**下次健檢應把「沿用既有宣稱也要查 owner-source-quotes」併入 JUDG-11，並寫進 copy-guardian 的檢查清單**。

## 2026-09-27 和業主來回五輪定稿，最後一步「寫入 Sanity」才被 auto mode 擋下

- 情境：萬鷺朝鳳假日停車文案，業主逐字核准後執行寫入 Sanity 的腳本，被 auto mode 分類器以「Production Deploy」拒絕。同一 session 連在分支上改 `messages/en.json`（未合併、不會上線）也被同理由擋下。上一次寫 Sanity（09-24）用同一把權杖是成功的——能不能寫，取決於當時的權限模式，不是權杖。
- 代價：業主已同意上線、雙十連假在即，卻卡在最後一步，只能請業主自己執行或放行權限；原本可以在第一輪就講清楚。
- 規則：要改 Sanity 正式內容時，**第一輪提案就告訴業主「寫入這步可能要你自己跑一行指令」**；寫入一律做成「預設空跑＋舊文逐字比對＋`ifRevisionID`」的腳本放在 `scripts/`，被擋就把指令交給業主，**不要換工具或拆步驟繞過分類器**。
- 去處：暫存於此（範本：`scripts/sanity-egret-holiday-parking.mjs`）。

## 2026-11-07 `revalidatePath("/", "layout")` 清不到 sitemap.xml，本機測試也看不出來
- 情境：體驗上下架開關（PR #38）設計成「清全站換保證不漏」，規格也寫 sitemap 要立即反映。本機與測試都過，因為測的是本來就下架的體驗，建置時就不在 sitemap 裡
- 代價：上線後正式站下架茶山導覽，頁面 1 分鐘內消失，sitemap 卻停在部署當下的版本（`Age: 548`、`x-vercel-cache: HIT`），要另開 PR 補
- 規則：寫「切換後要清快取」的功能時，對 sitemap.xml、robots.txt 這類 metadata route 另外呼叫 `revalidatePath("/sitemap.xml")`，並在正式站對**切換前後狀態不同**的那筆資料實測，不要拿原本就是目標狀態的資料當樣本
- 去處：暫存於此

## 2026-12-17 deploy-check 的 `--expect` 比對原始 HTML，JSX 相鄰文字中間有 `<!-- -->`，7 項假 FAIL
- 情境：產品頁上線後用 `check-live.mjs --expect "/products/red-oolong::合作茶農・台東鹿野"` 驗來源徽章。JSX 寫的是 `{tpr(...)}・{origin}`，React SSR 會在相鄰的文字節點之間插 `<!-- -->`，原始 HTML 實際是 `合作茶農<!-- -->・<!-- -->台東鹿野`
- 代價：7 項回報「缺少」，exit 1。差點當成部署沒換版或程式壞掉，多花一輪 curl 才確認畫面其實是對的。這是 2026-09-04 那條的反方向——那次是「沒算繪也搜得到」，這次是「有算繪卻搜不到」
- 規則：寫 `--expect` 字串前，**先 `curl` 那一頁、從原始 HTML 複製實際出現的片段**，不要從畫面或 JSX 推字串。由多個 `{}` 拼出來的文字要照原始 HTML 帶上 `<!-- -->`，或改比對單一文字節點、屬性值、JSON-LD 欄位（例如 `"url":"…/products/x"`）
- 去處：暫存於此（與 2026-09-04 條同主題：原始 HTML 的字串比對兩個方向都不可靠；累積第三次就升格到 deploy-check SKILL.md）

## 2026-12-17 deploy-check 偶爾跑完不結束——fetch 沒讀的 body 占住連線，而且只有「全部通過」會卡
- 情境：`check-live.mjs` 對只驗狀態碼的項目拿到回應就 return，沒讀也沒取消 body。結果全過時程序偶爾不結束，PR #39、#40 驗收時各卡到逾時（120 秒、180 秒）
- 代價：每次驗收多等一個逾時，exit code 變成 124，看起來像檢查失敗；第一次還以為是輸出接管線造成的，換寫檔才發現兩種都會卡、純粹時好時壞（7 次卡 1 次）
- 規則：Node 的 `fetch` 拿到 response 後，**不需要內容就 `await res.body?.cancel()`**，不要放著等 GC。腳本只在失敗路徑呼叫 `process.exit(1)` 時，成功路徑的資源洩漏會被藏起來——驗「會不會自己結束」要測**全過**的情況，而且要連跑多次
- 去處：暫存於此（修正與說明寫在 `check-live.mjs` 的 `discard`）

## 2026-12-18 `npm install` 一個已經是間接相依的套件，npm 順手升了版、還刪掉 lockfile 的 `@swc/helpers@0.5.23`
- 情境：文章系統升級要把 `@portabletext/react`（Sanity 帶進來的 6.0.3）列成直接相依，跑 `npm install @portabletext/react@^6.0.3`
- 代價：npm 解析成 6.2.0（連 Sanity Studio 用的那份一起升），並刪掉 `node_modules/next-intl/node_modules/@swc/helpers` 那筆——正是 2026-07-05 `npm ci` 壞掉時缺的那筆。差點把無關的升版和 `npm ci` 回歸一起提交
- 規則：要把**已在 lockfile 裡**的間接相依改成直接相依時，不要跑 `npm install <pkg>`；手動在 `package.json` 與 `package-lock.json` 的 `packages[""].dependencies` 各加一行（版本範圍涵蓋現有版本），再跑 `npm ci --dry-run` 確認同步、`npm ci` 讓本機 node_modules 回到 lockfile。提交前 `git diff --stat package-lock.json` 應該只有 +1 行
- 去處：暫存於此

## 2026-12-18 新增的 `[slug]` 路由 `generateStaticParams` 回空陣列，整區 500，單元測試與 build 都是綠的
- 情境：新增 `/travel/[slug]`，照抄 `/tea-guide/[slug]` 的 `generateStaticParams`。旅遊區還沒有文章，回 `[]`，build 把它標成 ●（靜態）；頁面會讀語系 header（`getLocale`），執行時 `DYNAMIC_SERVER_USAGE`，每個網址都 500——包括本該 404 的與本該 308 轉址的
- 代價：1260 個測試、tsc、lint、build 全綠，只有 `next start` 後 curl 才看得到。`/tea-guide/[slug]` 會是 ƒ 只是因為 build 當下剛好抓到一篇文章；哪天 build 時 Sanity 抓不到，它也會整區 500
- 規則：本站頁面幾乎都讀 header（語系、nonce CSP），**動態路由不要寫 `generateStaticParams`**。新增或改動路由後看 build 輸出的路由符號：會讀 header 的頁面出現 ●／○ 就是錯的；並用 `next start` 對不存在的 slug curl，要回 404 而不是 500
- 去處：暫存於此（兩個文章路由的檔頭已寫明理由）

## 2026-12-19 「蜜香來自小綠葉蟬叮咬」被寫成每一批都是——業主說過的製程事實，也可能只對一部分成立

- 情境：沖泡攻略寫蜜香紅茶時，我照產品資料寫「茶菁被小綠葉蟬自然叮咬過，帶出天然的蜜香」，依據欄只寫「依產品資料」。當時 content-strategy 的 Q3「蜜香紅茶是不是小綠葉蟬著涎」還是「未問」，checker 也點出來，我判定「既有文案已有，不算新增風險」就放過。
- 代價：業主看草稿才更正：不是每批都被叮咬，有一部分是靠焙火做出蜜香和糖香。同一個全稱說法早已上線多處（商品描述、製茶過程頁 zh/en、阿里山茶頁 zh/en），製茶過程頁還寫「沒被叮咬就沒有蜜香」，而且有測試把「小綠葉蟬是必要條件」釘成正確。
- 規則：業主講的製程、原料事實，要寫成**商品屬性**（「這款茶因為 X 所以 Y」）之前，再問一句「**每一批都這樣嗎？**」；問不到就寫成條件句或不寫。checker 點出「待確認項目仍未問」時，不能用「既有文案已有」放行。
- 去處：暫存於此；屬 JUDG-11。「既有文案有寫就沿用」是第二次踩（同 2026-09-24 電線那條），下次精簡時考慮把「全稱化」與「既有文案≠依據」升格寫進 JUDG-11 的判準。

## 2026-12-19 Sanity MCP 連不上，錯誤訊息像「網址拼錯」，真兇是 Avast 改壞了 HTTPS 回應

- 情境：sanity MCP 的 OAuth 過期（約 12/17），桌面 App 重新登入三次都失敗，錯誤是 `InvalidHTTPResponse fetching https://mcp.sanity.io.well-known`。我看字面判定「Claude Code 拼網址少了 `/`」，又讓使用者改用 API token（local scope）；token 被接受（不帶 401、帶了 200），但 `tools/list` 照樣壞。`curl -v` 才看到 `transfer-encoding: chunked` 的 body 直接是 `{`（`chunk hex-length char not a hex digit: 0x7b`）；用 `tls.connect` 查憑證 issuer 是 `Avast Web/Mail Shield Root`。使用者在 Avast「例外 → 網站／網域」加 `mcp.sanity.io` 後，issuer 變 Let's Encrypt，`tools/list` 立刻回 76 個工具。
- 代價：把錯誤字面上的網址當成病因，多繞了「清憑證紀錄、改用終端機版登入、建 token」三輪，使用者白按三次登入。
- 規則：本機任何 HTTPS 呼叫出現 `InvalidHTTPResponse`、chunked 解析錯誤或 MCP「Connected · tools fetch failed」時，先跑 `node -e` 的 `tls.connect(443, host)` 印 `getPeerCertificate().issuer`；是 Avast 就請使用者在 Avast「設定 → 一般 → 例外 → 網站／網域」加該網域，再重測，之後才懷疑客戶端或伺服器。
- 去處：暫存於此；與 diagnosis.md 環境事實表的 Avast 那列同主題，下次精簡時合併進去。

## 2026-12-19 webhook filter 只涵蓋 experience 的問題 09-05 就查到了，三個月後還在——設定在 Sanity 後台，沒有 commit 能證明它修好了

- 情境：沖泡攻略在 Studio 發布後，正式站文章頁、sitemap 6 分鐘以上都是 404（Sanity 公開 API 早就查得到）。跑 `npm run check:sanity-hook`：hook「Next.js Revalidate」filter 仍是 `_type == "experience"`、trigger 只有 update、一次投遞紀錄都沒有——跟 2026-09-05 那條教訓一模一樣。那次寫了教訓和檢查腳本，但後台設定從沒改，也沒人再跑腳本。
- 代價：文章、FAQ 的發布與修改，前台一律要等 1 小時快取過期；新文件第一次發布、刪除完全不觸發。我在發布前用 curl 打過那個網址，把「查無此文」寫進了 1 小時的資料快取。
- 規則：Sanity 發布後前台沒換，**第一步跑 `npm run check:sanity-hook`**；修的是 repo 外的設定（Sanity webhook、Vercel、Cloudflare）時，修完當場再跑一次檢查並把輸出記進 WORKLOG，沒有檢查輸出就不算修好。文章發布前不要先 curl 它的正式網址（會把 404 寫進快取）。
- 去處：暫存於此。

## 2026-12-19 sitemap 做成 ISR，標籤對、webhook 也回 200，Vercel 照樣回 HIT——「Next.js 照理會清」不等於正式站有清

- 情境：11-07 發現 sitemap 停在部署當下，改成 `revalidate = 3600`，並在後台上下架與 Sanity webhook 加 `revalidatePath("/sitemap.xml")`，沒在正式站觸發過就當成修好。12-19 webhook 修好後實測：投遞回 200，建置產物裡 sitemap 的快取條目也確實掛著 `_N_T_/sitemap.xml` 與 `sanity` 兩個標籤，正式站卻仍是 `x-vercel-cache: HIT`、Age 持續增加；同一則通知清文章頁（動態渲染、走 fetch data cache）就有效。網路上有 Next 16.2.2＋Vercel 一模一樣的回報，沒人回覆、沒有官方說法。
- 代價：新文章、下架的體驗要等最多一小時才進出 sitemap；11-07 那個「保底」一個多月來從沒驗證過，一路以為有效。
- 規則：本站在正式站驗證過有效的只有「動態渲染＋data cache tag」這條路。要「發布後馬上更新」的路由不要做成 ISR，改用 `connection()` 動態渲染、資料靠 `SANITY_CACHE_TAG`。清快取類的修正，驗收是在正式站觸發一次、再看回應標頭（`x-vercel-cache`、`Age`、`last-modified`），不是看程式裡有沒有呼叫 revalidate。
- 去處：暫存於此；修正為 PR #48（已合併，正式站 04:07 UTC 起每次 MISS、Age 0；`src/app/sitemap.ts` 檔頭寫了完整理由，`sitemap-dynamic.test.ts` 釘住、已反向驗證）。

## 2026-12-19 抽屜打開後 focus() 靜靜失敗，happy-dom 測試卻全綠——visibility 跟著過渡，開的第一格還是 hidden

- 情境：手機選單改成右側抽屜，用 `invisible`＋`transition-[transform,visibility]` 做滑入滑出，打開時在 effect 裡把焦點移到「關閉」。happy-dom 的測試過了，實機 375px 量到焦點還留在 ☰ 上：開的那一瞬間 visibility 從 hidden 過渡到 visible，第一格的計算值仍是 hidden，`focus()` 對看不見的元素不會報錯、只是不動。
- 代價：鍵盤與螢幕閱讀器使用者打開選單後不知道焦點在哪；而且測試替它背書，不是實機量就不會發現。
- 規則：用 visibility 藏起來的面板，visibility 只在「關」的方向跟著過渡（等滑出去才消失），「開」的方向要立刻 visible——開與關用不同的 transition-property。happy-dom／jsdom 都不算 CSS 過渡，牽涉動畫時序的行為（焦點、點擊穿透）一定要在真瀏覽器量；能做成單元測試的只有 class 層級的約束。
- 去處：已修，`MobileMenuDrawer.tsx` 檔頭寫了理由，`mobile-menu-drawer.test.tsx` 用 class 釘住並反向驗證（`feat/mobile-menu-sizes`）。

## 2026-12-19 node_modules 裡就有 jsdom 29，vitest 卻起不來——它的 lru-cache 11.3 有 top-level await，Node 24 的 require() 載不了

- 情境：要寫手機選單的互動測試，看到 `node_modules/jsdom`（sanity 帶進來的 29.0.1）就加成 devDependency，結果 vitest worker 啟動失敗：`ERR_REQUIRE_ASYNC_MODULE`，源頭是 `@asamuzakjp/css-color` 底下 lru-cache 11.3.0 的 top-level await。jsdom 29 本身在這台 Node 24 上就 require 不起來，跟設定無關。中途先試 `npm i -D jsdom@^29.0.1` 還被解析成 29.1.1、lockfile 動了 153 行。
- 代價：繞了一圈；差點把一個載不起來的套件寫進 package.json。
- 規則：本專案要 DOM 測試環境用 happy-dom（已是 devDependency），檔頭寫 `// @vitest-environment happy-dom`，預設環境維持 node。加任何套件前先 `node -e "import('套件')"` 確認載得起來，並看 `git diff --stat package-lock.json`——行數不合預期就先退回再查。
- 去處：暫存於此；happy-dom 加在 `feat/mobile-menu-sizes`（同時把共用的 ws 從 8.19.0 升到 8.23.4，happy-dom 要求 ^8.21）。

## 2026-12-19 本機 /verify 全綠、CI 第一步 npm ci 就掛——本機 npm 11 改過的 lockfile，CI 的 npm 10 不認

- 情境：加 happy-dom 時本機 npm 11.9 順手把 `node_modules/next-intl/node_modules/@swc/helpers`（optional peer）從 lockfile 刪掉。本機 `npm ci`、`/verify` 全過；PR #50 的 CI 用 Node 22 內建的 npm 10.9，`npm ci` 直接 EUSAGE：「Missing: @swc/helpers@0.5.24 from lock file」。
- 代價：PR 卡一輪 CI；若沒先看 CI 就合併，main 的 CI 會一路紅。
- 規則：只要 `package-lock.json` 有變，commit 前加跑 `npx -y npm@10 ci --dry-run --ignore-scripts`（版本跟 `.github/workflows/verify.yml` 的 node-version 走：Node 22 → npm 10）。過不了就把 npm 11 刪掉的條目照 main 原樣補回，不要整份重產 lockfile。另外 `/verify` 的 build 若出現「Error while requesting resource」＋ `@vercel/turbopack-next/internal/font/google/font`，是 Google Fonts 下載暫時失敗，重跑即可，不是程式問題。Vercel 也會：12-19 PR #52（只動 openspec 的 md）preview 建置失敗，log 為「Can't resolve '@vercel/turbopack-next/internal/font/google/font'」＋「next/font/google queries have exactly one entry」（`layout.tsx` 的 Noto_Serif_TC），同一份程式碼 10 分鐘前在 main 正式部署成功——看到這組訊息先比對 diff 有沒有動程式，沒有就重新部署，不要去改字型設定。
- 去處：暫存於此；修正為 `feat/mobile-menu-sizes` 的 1fb8841（npm 10 dry-run 修前 EUSAGE、修後通過）。若再發生一次，考慮把這條檢查寫進 `/verify`。

## 2026-12-19 後台取消的回補庫存條件寫 `payment_method !== "ecpay"`——enum 根本沒有 "ecpay"，條件恆為真

- 情境：查 PayPal 缺口時順著取消流程讀到後台 `PATCH /api/admin/orders/[id]`。它判斷要不要回補庫存用 `payment_method !== "ecpay" || paid`，但 `payment_method_type` 只有 online／cod／paypal（綠界記為 online），所以永遠回補：取消一筆從沒付款、從沒扣過庫存的線上單，庫存照樣加回去。客人自助取消那支寫對了（`cod || paid`），兩支各寫各的。同一段還整個包在 `user_id` 判斷裡，訪客的貨到付款單取消時反而沒回補。
- 代價：上線以來後台取消未付款線上單都會虛增庫存，無法事後精算（兩條取消路徑寫進 point_transactions 的描述相同、也沒有稽核紀錄）；會員未付款線上單取消的上限約百來件，訪客 COD 那 9 筆是 3 月的測試單。只能請業主實地盤點。
- 規則：拿字串跟 enum 比較之前，先查 DB 的 enum 實際值（`select unnest(enum_range(null::payment_method_type))`），不要憑金流商名稱猜。同一個判準在兩支以上路由出現時，抽成共用函式（本次是 `src/lib/order-payment-state.ts` 的 `shouldRestoreStockOnCancel`）。條件放在哪個 `if` 裡也要看——回補庫存跟「是不是會員」無關，卻被包在會員判斷內。
- 去處：已修，`fix/paid-after-cancel` 的 50ea9f6（openspec: paid-after-cancel-guard），`paid-after-cancel.test.ts` 釘住並反向驗證。

## 2026-12-19 四條收款路徑都只看 payment_status、不看 order_status——已取消的訂單照收錢、照扣庫存、照寄成功信

- 情境：PayPal capture／webhook、綠界回傳、Stripe webhook 的冪等條件都是 `.eq("payment_status","pending")`，沒有一支看訂單是否已取消。客人在本站取消後回 PayPal 視窗按付款、或過幾天才去超商繳費（綠界 `ChoosePayment: "ALL"` 含 CVS／ATM），錢照收、庫存照扣、確認信照寄，點數折價券卻已經退回。預約更糟：綠界回傳只認 `pending_payment`，逾期自動取消（24 小時）後才繳的錢整筆漏掉，系統毫無紀錄。
- 代價：目前資料庫查無實例，但只要發生就是「收了錢、客人以為訂購成功、訂單卻是已取消」，業主不會知道要退款。
- 規則：狀態機的每個「付款完成」入口都要問三件事——還沒請款能不能不請（PayPal 可以）、已經收到擋不下時要記在哪、誰會被通知。修一條收款路徑時用 `payment_status: "paid"` 與 `status: "confirmed"` grep 出所有並行入口逐一確認（JUDG-10），不要假設它們共用 helper。測試要用會真的套用 `.eq()` 條件的假資料庫，「重送不重複通知」才驗得出來；mock 鏈只能驗「有沒有呼叫」。
- 去處：已修，同上 50ea9f6；未付款訂單的自動回收（缺口 ④）業主決定 8 天，f4aa6dc／ab8c887。兩者 12-19 隨 PR #51 上線。

## 2026-12-19 桌面 App 開的 worktree 沒有 node_modules 也沒有 .env.local——tsc 照樣 exit 0 無輸出，build 卡在收集頁面資料
- 情境：在 `.claude/worktrees/<名稱>` 裡跑 /verify。第一次 `npx tsc --noEmit` 沒有任何輸出、exit 0，但 worktree 根本沒有 `node_modules`（跑的不是專案裝的 TypeScript）；補上之後 `npm run build` 編譯與型別都過，卻在 Collecting page data 報 `supabaseUrl is required`（`.env.local` 不進 git）
- 代價：差點把「沒輸出」當成型別檢查通過；build 白跑兩次（各約 3 分鐘），其中一次還混了 Google Fonts 單檔下載失敗的偶發錯誤，看起來像程式壞了
- 規則：在 worktree 跑 /verify 前先 `ls node_modules/.bin/tsc .env.local`。缺 `node_modules` 且與主 checkout 的 `package-lock.json` 相同時，用 `cmd //c "mklink /J node_modules C:\Users\Koung\my-tea-shop\node_modules"` 借用（C 槽空間有限，不要 `npm ci`）；缺 `.env.local` 就從主 checkout 複製，先 `git check-ignore -v .env.local` 確認會被忽略。tsc 通過要附 `npx tsc --version` 與 `--listFilesOnly | grep -c <改過的路徑>` 才算有鑑別力。收尾時 `cmd //c rmdir node_modules`（只刪連結，不會動到主 checkout）並刪掉 `.env.local`
- 去處：暫存於此（JUDG-8「exit 0 不是證據」的又一例；環境事實下次精簡時併入 diagnosis.md 事實表）

## 2026-12-20 自架 Google 字型：UA 不同，Google 回的 woff2 就不同；public/ 底下的新副檔名會被 proxy 攔
- 情境：把 next/font/google 改成自架（build 不連網）。第一次用 Windows 版 Chrome UA 下載，221 檔總大小和正式站幾乎一樣，但 sha1 全部不同（表格數不同，Google 依 UA 給不同建置）。Turbopack 實際用的 UA 要從 `node_modules/@next/swc-*/*.node` 用 `grep -a "Mozilla/5.0"` 撈（Mac Chrome 104），換成它之後 221 檔逐位元相同。另外 `src/proxy.ts` 的 matcher 只排除圖片副檔名，`/fonts/*.woff2` 每一檔都會跑 `supabase.auth.getUser()`
- 代價：差點交出「看起來一樣、其實字型檔不同」的版本，比對才發現；proxy 那條若沒看到，每頁 ~50 個字型請求都要多打一次 Supabase
- 規則：重現框架下載的外部資源時，先找出框架實際送的請求參數（UA、查詢字串），用 sha1 對照舊 build 的 `.next/static/media` 證明逐位元相同；在 `public/` 新增一種副檔名的靜態檔時，同時把副檔名加進 `src/proxy.ts` matcher 的排除清單，並 `curl -D -` 確認回應沒有 CSP 標頭（有＝proxy 有跑）
- 去處：暫存於此

## 已歸檔（2026-08-06 精簡 18 條；08-15 再 2 條；08-25 再 17 條；08-27 再 15 條；09-04 再 14 條）

> 過時、已升格為正式規則、或屬於一次性環境事實的條目壓成一行。原文見 git 歷史。
>
> ⚠️ **寫「已升格為 X」之前，先去 X 把那句話讀出來。** 2026-09-04 查出一條假指標——
> 「反向驗證用 `git checkout --` 還原」宣稱已併入 JUDG-2，但 JUDG-2 只講 commit 前
> `git status -sb`，規則從未落地，而該行建議的 `git stash` 正好是 `reverse-verify` skill
> 列為「壞的退回點」的做法，**兩份制度檔互相矛盾了七天**。
> 另一種形狀：升格成通則之後，**具體的環境／工具事實沒有一起留下來**——本機 python 是
> 假殼這件事「已升格為 JUDG-8」，卻還是被重複踩到，因為 JUDG-8 是通則、擋不住手指。
> **通則進 judgment.md，具體事實進 diagnosis.md，兩邊都要放。**

### 2026-09-04 精簡（14 條；升格前逐條查證過落點確實存在）

- **SELECT 少一個欄位，`??` 的 fallback 從保險變成唯一路徑** — **已升格為 JUDG-12** 形狀 1
- **購物車商品名是「合成」的，切成 `nameEn` 會讓兩個規格同名** — **已升格為 JUDG-12** 形狀 2
- **開了 RLS 卻只給 SELECT 政策，業主自己動不了那張表** — **已升格為 JUDG-12** 形狀 3
- **Next metadata 是淺層合併，子頁宣告 `openGraph` 父層那組整個消失** — **已升格為 JUDG-12** 形狀 4
- **`git push` 成功不等於已部署**（Vercel 漏接 webhook，安全修正多躺 15 分鐘） — **已併入 JUDG-2** 第 3 點
- **`no-cascading-renders` 是 error；讀外部狀態不要用 effect+setState** — **已併入 JUDG-5** 判準 2
- **dev server 重編譯時跑 vitest 會出現假紅** — **已併入 JUDG-5** 判準 3（先看測試總數）
- **Bash heredoc 的單引號讓外層引號配對失敗** — **已入 `diagnosis.md`** heredoc 那條（多行內容用 Write／Edit）
- **`sed -i` 撞 hex `#` 靜默失敗、且會把 CRLF 改成 LF** — **已入 `diagnosis.md`** 新增的 `sed -i` 那條
- **照工具自產的說明做，繞過該工具自己的驗證** — **已入 CLAUDE.md** 技術事實的 openspec 歸檔那條
- **為了補 AA 把警示色彩度砍掉三分之二** — **已入 `docs/design-system.md` 2.3**「對比度不適用於警示色」
- **批次改色「一律改深」，深色區塊上的小標掉到 1.81** — **已入 `docs/design-system.md` 2.3** 教訓框
- **只在桌機調節奏與字級，手機付的代價沒去看** — **已入 `globals.css`** `--space-section-xl` 註解（只用在 `md:` 以上）
- **`line-clamp` 只設上限沒設下限，手機單欄卡片高矮不齊** — **已入 `ProductCard.tsx`** 描述容器註解（`min-h-[3lh]`）

- **這個專案不能跑 npm audit fix（會降級 Next.js）** — 已由 `.claude/hooks/guard-commands.js` 自動攔截，CLAUDE.md 也已註明「不必記」。仍有效的原則：相依套件漏洞一律先 `--dry-run`，**永不用 `--force`**
- **攔截型 hook 會誤擋「提到該指令」的正常操作** — 規則已落進 `.claude/hooks/guard-commands.js` 與其測試檔（比對前先剝掉 heredoc、單引號、雙引號，順序不可換）。寫新的攔截型 hook 時去讀那支測試

- **.gitignore 整包忽略 .claude/，制度檔差點推不上去** — 新增要提交的 `.claude/` 子項前先跑 `git check-ignore -v`；`.gitignore` 已改白名單制
- **CLAUDE.md 的 @路徑 會在開場整檔載入** — `CLAUDE.md` 的路由表用純文字路徑，不用 `@`——`@` 會 eager load（深度 4 層）
- **npm ci 在本 repo 目前會失敗（lockfile 不同步）** — npm ci 曾因 lockfile 不同步失敗，**已於 2026-07-05 修復**，本條與其補記均已結案
- **session 中途建立的自訂 agent 不會立刻註冊** — session 中途新建的 `.claude/agents/*.md` 不會即時註冊，需重開 session
- **harness 內建 skill 不在檔案系統，subagent 查不到** — harness 內建 skill 不在檔案系統上，subagent `ls .claude/skills` 查不到，別叫它去找
- **web 環境沒有 gh CLI** — web session 一律用 `mcp__github__*`（已入 diagnosis.md 環境事實表與 CLAUDE.md 開場檢查）
- **收緊權限前，先查「誰在用低權限身分呼叫它」** — **已升格為 JUDG-6**（收緊權限或設定之前，先查誰在用）
- **Bash tool 裡用 PowerShell here-string，commit 標題會多一個 @** — Bash tool 內不可用 PowerShell here-string `@'...'@`，會讓 commit 標題變成 `@`（已由 guard-commands hook 攔截）
- **npm run lint 在本 repo 完全跑不起來（CLAUDE.md 事實過時）** — `npm run lint` 曾因 `next lint` 被 Next 16 移除而全壞，**已於 2026-07-30 補 `eslint.config.mjs` 修復**；仍有效的事實只剩「`next lint` 已被移除」
- **Playwright 有 e2e/ 卻不是專案依賴** — `e2e/` 有 spec 但 playwright 不在 `package.json`；要驗互動請裝在 scratchpad 獨立 package，用 `executablePath: /opt/pw-browsers/chromium`，**不要**往 repo 加依賴
- **用 networkidle 當驗證的等待條件會給出假陰性** — 驗前端狀態一律等該狀態自己的 DOM 證據（`waitForSelector` 等 aria／文字），不要用 networkidle 或裸 `waitForTimeout`
- **pkill -f "<pattern>" 會連自己的父 shell 一起殺** — `pkill -f "<pattern>"` 會連自己的父 shell 一起殺（命令列含該字串）；收埠口改用 `fuser -k <port>/tcp`
- **Bash tool 會把 `git show "rev:path"` 的冒號吃掉** — Bash tool 會吃掉 `git show "rev:path"` 的冒號；改用 `git show rev -- path` 或先 `git cat-file`
- **套件回傳型別改了，`if (!result)` 就成了永遠通過的假驗證** — **已升格為 JUDG-8**。`otplib` v13 的 `verify()` 回傳物件不是 boolean，`if (!result)` 成為永遠通過的假驗證，後台 2FA 形同虛設
- **用 `npx tailwindcss` CLI 驗產物，三次 probe 全是無效測試** — **已升格為 JUDG-8**（對照組要有鑑別力）。該 CLI 讀不到本專案的 TS config，三次 probe 全是無效測試
- **本機的 `python` 是 Windows Store 空殼，改檔靜默失敗還不報錯** — 通則**已升格為 JUDG-8**（沒報錯 ≠ 有做到）；**環境事實 2026-09-04 補進 `diagnosis.md` 事實表**。本機 `python` 是安裝引導殼、零輸出，改檔靜默失敗。改檔一律用 Edit 或 Node。**2026-09-04 又踩第四次**——因為升格成通則之後，「這台機器的 python 是假的」這個具體事實沒有留在任何人開工前會讀的地方。升格通則不等於保存事實，兩邊都要放
- **批次替換用正則，跳脫掉了變成字元類別，26 檔全毀** — **已升格為 JUDG-8**（先數再改）。正則跳脫掉了變成字元類別 `[#3D4A42]`，26 檔全毀；批次替換一律用 `split/join` 字面替換
- **perl -pi 批次改檔後，dev server 500 且重啟無效——是 .next 的 Tailwind 快取** — 批次改檔後 dev server 報 ENOENT 但檔案存在 → 先 `rm -rf .next` 再重啟（`perl -i` 的 unlink 空窗毒化了 Tailwind 快取），不要懷疑檔案毀損


### 2026-08-25 精簡（升格為 JUDG-9／10／11，或移入 diagnosis.md 環境事實表）

- **拿 `supabase/*.sql` 當線上現況，對業主斷言「這款體驗不存在」** — **已升格為 JUDG-9**。它不但存在，還排了 20 場
- **同一天犯兩次「拿 SQL 當線上現況」（紅茶 1,000／6、半日 650）** — **已升格為 JUDG-9**。第二次補到的做法：PostgREST 被權限擋掉時，curl 正式站頁面同樣算線上證據
- **從 git 歷史推論線上帳本的內容，被 migration 打臉** — **已升格為 JUDG-9**。`UPDATE point_transactions SET points = ROUND(points/100)` 改寫過整個帳本，而同一份 migration 的 backfill 沒動 `experience_bookings`
- **把一個 404 加進 sitemap，因為「子路由存在」被當成「父路由存在」** — **已升格為 JUDG-9**。tsc／lint／build／986 測試沒有一種會問「這個路徑有頁面嗎」；防復發測試在 `src/__tests__/seo/sitemap-routes-exist.test.ts`
- **用猜的函式名 grep 授權守衛，差點回報「23 條 admin 路由全裸奔」** — **已升格為 JUDG-9**。實際的守衛叫 `withAdminAuth`，那 23 條全都有防護
- **外部服務的可用性，文件／費率表／實際 endpoint 各說各話** — **已併入 JUDG-7**（第一手來源包含 endpoint 本身）。綠界文件把 `OKMARTC2C` 列為合法值，實打回的是「OK超商暫停服務」
- **修好一條路徑不代表修好那個 bug——同一個錯常有第二份拷貝** — **已升格為 JUDG-10**。體驗預約是完全獨立的第二套程式碼，連 `experience-reminders` 共四份
- **修掉一個「永遠通過」的 bug，會讓它蓋住的第二個 bug 一起浮出來** — **已升格為 JUDG-10**。2FA 的 `epochTolerance` 預設 0 從上線就是錯的，被「任何碼都會過」蓋住而從未被考驗
- **推論出一句帶合規風險的農藥宣稱，還寫上了線** — **已升格為 JUDG-11**。防復發：`tea-process.test.ts` 有農藥宣稱的黑名單比對
- **環境變數名稱看不出品牌，茶山體驗的客人被導到接案帳號的 LINE** — **已升格為 JUDG-11**。已改名為 `NEXT_PUBLIC_LINE_TEA_URL`／`_TERROIR_URL`；`NEXT_PUBLIC_*` 是 build 時內嵌，改名順序必須是「先加新的 → 部署驗證 → 才刪舊的」
- **`node -e` 的巢狀引號被 shell 吃掉，檔案沒改、全綠是假的** — 環境事實**已移入 diagnosis.md**（連同 2026-08-25 發現的「heredoc 會吃掉一層反斜線」）；判斷面的「突變要用 `git diff --stat` 收尾」**已併入 JUDG-5**
- **PowerShell 把路徑裡的 `[slug]` 當萬用字元，8 個檔被靜默跳過** — **已移入 diagnosis.md 環境事實表**
- **repo 既有 `.ts`／`.json` 是 CRLF，LF 字面值比對會靜默 MISS** — **已移入 diagnosis.md 環境事實表**
- **dev server 留下的 `.next` 會毒化 `next build`** — **已移入 diagnosis.md 環境事實表**
- **內建瀏覽器擋 eval()，dev 版不會 hydrate、點擊全部沒反應** — **已移入 diagnosis.md 環境事實表**
- **Browser pane 不合成畫面、rAF 不執行，「畫面沒動」不能推論程式壞了** — **已移入 diagnosis.md 環境事實表**
- **`launch.json` 經 `cmd /c set` 傳的環境變數會多一個尾空白** — **已移入 diagnosis.md 環境事實表**

### 2026-08-27 精簡（15 條；多數升格為 JUDG-2／5／7／8 的正式規則）

- **「不含惡意字串」是錯的 XSS 斷言** — **已升格為 JUDG-8**（證據要有鑑別力）。轉義後的 payload 本來就會原樣保留惡意「文字」；斷言要針對結構（數開閉標籤、取出屬性值再驗），不要用 `not.toContain('<惡意字串>')`
- **用自己的錯誤假設寫測試，等於沒測——Sanity 時間戳是毫秒不是秒** — **已併入 JUDG-5**（安全修正另加一關）。驗第三方 webhook／簽章時，測試資料必須來自該服務的實際請求，不能憑格式慣例自己產生
- **eslint-config-next 帶進的 react-hooks 規則抓到 tsc 抓不到的 bug** — **已升格為 JUDG-5 第 2 點**（lint 可用且要跑，門檻 0 error）。用 effect + setState 修正另一個 state 之前，先問能不能在 render 時推導
- **「測試全綠」不等於「符合規格」——我寫的測試把違規釘成了正確** — **已併入 JUDG-8**。寫測試前先讀規格原文那一段；禁止類斷言（`not.toMatch`）必須在註解寫出規格出處，並優先寫成雙向斷言
- **使用者的現場經驗與 API 行為衝突時，先確認是不是兩種不同服務** — **已併入 JUDG-7**（引用外部規範前先查證）
- **派出 checker 之後又改檔，換來一個假 FAIL** — 派出獨立驗證後在它回報前不要再動那些檔；要改就等結果、或重派
- **catch 裡沒印 response body，401 就被我腦補成「金鑰失效」** — **已併入 JUDG-8**（沒報錯 ≠ 有做到的反面：報了錯也要看清楚報什麼）。catch 一律印出 response body 再歸因
- **驗證器讀錯目錄，回報「11 個 token 全部沒生成」** — **已併入 JUDG-8 第 1 點**（對照組要有鑑別力）。驗證腳本要先斷言「我讀的路徑存在且非空」
- **`${x}` 落在普通字串裡不會報錯——用「把來源改名」反向驗證插值真的被解析** — **已併入 JUDG-8**。驗插值用「改來源、看產物跟著變」，不要只看有沒有報錯
- **mock 回傳 select 沒要求的欄位，讓「忘了 select 主鍵」的 bug 綠燈上線** — **已併入 JUDG-8**。mock 只能回傳該次 select 真正要求的欄位，多給就是製造假綠燈
- **反向驗證用 `git checkout --` 還原，把同一個檔案未 commit 的工作一起洗掉** — **已落地於 `.claude/skills/reverse-verify/SKILL.md` 的「壞的退回點」**（2026-09-04 補；此前這行寫「已併入 JUDG-2」是**假指標**，JUDG-2 只講 commit 前 `git status -sb`，規則從未真的落地，而且這行原本建議的 `git stash` 正好是該 skill 列為壞退回點的做法——兩處互相矛盾了七天）
- **`git add -A` 把前一個 session 遺留的未追蹤檔一起提交了** — **已升格為 JUDG-2**（commit 前先 `git status -sb`）。commit 一律列明確路徑
- **供應商下架模型，聊天小幫手全站掛掉——而健康檢查一路回綠燈** — **已升格為 JUDG-8 第 4 判準**（監控本身也要能變紅）。Groq 下架 `llama-3.3-70b-versatile`，硬編的 model ID 打回 404 被 catch 吞成 503；健康檢查回的是硬編 `{ok:true}`，從沒真的碰過 Groq
- **往 template literal 裡加字串，反引號把整個字串截斷，lint 全綠只有 tsc 會紅** — **已併入 JUDG-5**（四件套不可省 tsc）。在 template literal 內新增文字時內容不得含反引號，要標示程式符號改用「」或直接寫成文字
- **hook 擋掉整條複合命令，前半段的 `git checkout -b` 也沒跑，commit 落到 main** — **已升格為 JUDG-2**（commit 前先 `git status -sb`）。中斷的複合命令是「全部沒做」不是「做到一半」；切分支與提交不要串在同一條命令裡
