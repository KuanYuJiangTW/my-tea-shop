# 提案：重新取號之後，舊繳費代碼繳的錢要對得到訂單／預約

2026-12-19 做 `unpaid-order-expiry` 時發現的既有缺口（該提案「不在範圍」第一條）。
當時只在付款提醒信裡勸客人「有代碼就直接繳，不要再按重新付款」，修正留到這裡做。

## 問題

綠界的超商代碼、ATM、超商條碼都是「先取號、之後再繳」。每次取號，本站都產生一個新的
`MerchantTradeNo`（`T`／`B`＋毫秒時間戳），並**覆寫**該筆的 `ecpay_trade_no`：

| 入口 | 檔案 | 覆寫什麼 |
|---|---|---|
| 會員中心「重新付款」（商品訂單） | `src/app/api/ecpay/retry/route.ts` | `orders.ecpay_trade_no` |
| 體驗預約結帳（首次、會員中心「前往付款」、候補轉正） | `src/app/api/ecpay/experience-checkout/route.ts` | `experience_bookings.ecpay_trade_no` |

客人如果先取得一組代碼，又重新取號，再拿**第一組**去繳，綠界的付款通知帶的是第一組的
`MerchantTradeNo`。`/api/ecpay/return` 只用 `.eq("ecpay_trade_no", tradeNo)` 找，找不到就
什麼都不做、回 `1|OK`：

- 錢進了綠界，本站沒有任何紀錄，也沒有人被通知
- 商品訂單停在待付款，第 8 天會被 `expire-unpaid-orders` 自動取消；客人收到「逾期未付款已取消」
- 體驗預約 24 小時就被 `expire-pending-bookings` 取消，名額釋出

**截至 2026-12-19 查正式資料庫**（唯讀）：
- 商品訂單用過重新付款的只有 1 筆（5/7，測試單，已取消）
- 體驗預約重新結帳過的有 3 筆真實預約（4/7、8/1、8/4 建立），最後都是「未付款、已取消」。
  舊代碼已被覆寫，從本站資料**分辨不出客人有沒有繳過舊的那組**——要確認只能到綠界後台，
  用那幾天的 `B` 開頭交易與金額比對

## 做法

### 1. 每次取號都在 `CustomField1` 帶上訂單／預約 id

`/api/ecpay/checkout`、`/api/ecpay/retry` 帶訂單 id，`/api/ecpay/experience-checkout` 帶預約 id。
`CustomField1` 是綠界給特店自用的欄位（String(50)，UUID 是 36 字元），付款通知會回傳。

**簽章**：本站驗章（`verifyCheckMacValue`）一直是把收到的**所有**參數一起算——現在的通知本來就帶
空白的 `CustomField1`～`4`，正式站驗章一直正常，代表綠界的檢查碼有把它們算進去。所以
`CustomField1` 的值無法被偽造，拿它找訂單跟拿 `MerchantTradeNo` 找一樣可靠。

### 2. 付款通知：交易編號對不到時，用 `CustomField1` 找回該筆

只有在「用交易編號找不到可處理的那筆」時才走備援，正常流程一行不變。

找到的那筆，看它目前的 `ecpay_trade_no`：

| 狀況 | 判定 | 處理 |
|---|---|---|
| 等於通知的交易編號 | 已入帳那組的**重送** | 不動（與現在相同） |
| 不等於，且仍待付款 | **舊代碼付款** | 條件式更新成已付款／已確認，並把 `ecpay_trade_no` 改成**實際入帳的那組**，之後照首次付款流程（扣庫存、寄確認信）；已取消的沿用 `paid-after-cancel-guard` 的處理 |
| 不等於，且已付款（或預約已有 `paid_at`） | **重複付款**（兩組都繳了） | 不動資料，寄警示信請業主退款 |

**為什麼要把 `ecpay_trade_no` 改成實際入帳的那組**：
- 後台「綠界編號」顯示的就是綠界後台查得到、真的有錢的那筆，對帳不會對錯
- 舊代碼的通知重送時，會走回一般路徑被當成重送（第一列），不會被誤判成重複付款
- 之後若另一組也繳了，因為編號不同，才會被正確判定為重複付款
- `unpaid-order-expiry` 用 `ecpay_trade_no` 算期限，但只看待付款的訂單；改寫只發生在標成已付款的同一次更新裡，不影響

`/api/ecpay/retry` 與 `experience-checkout` **照舊覆寫** `ecpay_trade_no`——`unpaid-order-expiry`
靠它知道最後一次取號時間。

### 3. 重複付款的警示信只寄一次

新增 `sendAdminDuplicatePaymentAlert()`：列出訂單／預約、這筆的交易編號與金額（退款時用它在綠界後台找）、
已入帳的交易編號、客人聯絡方式。訂單或預約本身照常處理，只退多收的那筆。

「重送不重複寄」需要一個跨請求的紀錄。`orders` 沒有可用的欄位，加欄位或建表都要業主手動跑
migration、而且程式必須等 migration 跑完才能上線（`unpaid-order-expiry` 同樣因此避開 migration）。
這裡改用既有的 `rate_limits` 表與 `check_rate_limit` RPC（單一 upsert，併發安全）：
key `ecpay-duplicate-alert:<交易編號>`、上限 1、視窗一年——「同一組交易編號的重複付款警示，一年最多一封」。
已查證正式資料庫的函式內容與 repo 相同，且 `rate_limits` 沒有清理排程（6 月的列還在）。

代價：
- 資料庫故障時 `rateLimit` 會 fail-open（放行），可能多寄一封——多一封無害，漏寄才有害
- 若有人手動清空 `rate_limits`，重送可能再寄一封

## 不在範圍

- **本修正上線前就取好的代碼**：那組交易沒帶 `CustomField1`，舊代碼付款仍然對不到。
  影響只在上線當下「已取號、尚未繳、又重新取號」的單；付款提醒信勸客人不要重新取號的那段照舊保留
- 自動退款：要動綠界退款 API 與手續費判斷，照舊由業主人工處理
- 付款金額與訂單金額的比對：兩組代碼都是用同一個訂單金額產生的，現行正常路徑也沒有比對，維持一致
- 上述 3 筆體驗預約要不要到綠界後台核對：資料查得到，處理與否由業主決定
- `/api/ecpay/checkout` 建立訂單失敗（`dbError`）時仍回傳付款參數讓客人付款：既有問題，另案

## 未驗證（誠實條款）

綠界文件沒有明寫 `CustomField1` 會**原值**回傳、也沒明寫通知的檢查碼涵蓋它（上面的簽章推論來自本站驗章的實際行為）。
上線前用綠界測試站與官方公開測試帳號確認「帶 `CustomField1` 的建立交易參數被接受」；付款通知那一端
要等第一筆實際的重新付款才看得到，屆時用 `/admin/orders/<id>` 的「綠界編號」與綠界後台核對。

## 影響

- `src/app/api/ecpay/checkout/route.ts`、`retry/route.ts`、`experience-checkout/route.ts`：參數加 `CustomField1`
- `src/app/api/ecpay/return/route.ts`：商品訂單與體驗預約兩個分支加備援比對與重複付款處理
- `src/lib/email.ts`：`sendAdminDuplicatePaymentAlert()`
- 沒有 migration、沒有新環境變數
