# 未付款的線上訂單：第 1 天提醒、第 8 天自動取消

## 問題

線上付款（綠界 `online`、PayPal `paypal`）的訂單在客人放棄付款後，會永遠停在
`payment_status = pending`、`order_status = new`：

- 下單時預扣的**點數與折價券**一直卡著，客人自己不進會員中心按取消就拿不回來。
- 業主後台永遠掛著一堆「待付款」，分不出哪些還會付、哪些早就放棄。
  2026-12-19 有 3 筆 PayPal 單卡著（最舊的是 8/25，已經 115 天）。
- 客人沒有收到任何提醒。PayPal 客人常常只是付款視窗被關掉，提醒一下就會回來付。

體驗預約早就有同類機制（`expire-pending-bookings`，24 小時自動取消），商品訂單沒有。
這是 `paypal-payment-guards` 查出的缺口 ④，業主 2026-12-19 決定照建議做：
第 1 天寄提醒、第 8 天自動取消、取消時寄信。

## 為什麼是 8 天（業主要求查證）

訂單走綠界 `ChoosePayment: "ALL"`，客人可以選超商代碼、ATM、超商條碼這類「先取號、之後再去繳」的方式。
程式**沒有帶**繳費期限參數，所以用綠界預設值。2026-12-19 讀綠界官方開發者文件查證：

| 方式 | 參數 | 預設 | 上限 | 出處 |
|---|---|---|---|---|
| 超商代碼 CVS | `StoreExpireDate`（分鐘） | 10080 分鐘＝7 天 | 43200 分鐘（30 天） | developers.ecpay.com.tw/16504/；2022-03-29 公告 nID=4555 |
| ATM | `ExpireDate`（天） | 3 天 | 60 天 | developers.ecpay.com.tw/16495/ |
| 超商條碼 BARCODE | `StoreExpireDate`（天） | 7 天 | 30 天 | developers.ecpay.com.tw/16510/ |

最長 7 天，第 8 天取消時所有繳費代碼都已失效，客人不會「拿著有效代碼卻發現訂單沒了」。
綠界文件只列「付款完成」會送通知，**逾期未繳不會通知**——所以本站只能靠自己計時。

**起算點不能只看下單時間**：會員中心的「重新付款」（`/api/ecpay/retry`）會重新取號，
第 6 天重新取的超商代碼有效到第 13 天。所以期限是「下單時間」與「最後一次綠界取號時間」
取較晚者再加 8 天。最後一次取號時間從 `ecpay_trade_no` 取得——下單與重新付款兩處都用
`` `T${Date.now()}` `` 產生（T＋13 位毫秒時間戳）；格式不符時退回下單時間。

PayPal 沒有取號這回事。取消之後客人若回頭在舊的 PayPal 視窗按付款，
`paid-after-cancel-guard` 會在請款前擋下（客人不會被扣款）。

## 做法

新增 cron `/api/cron/expire-unpaid-orders`（每天 02:45 UTC＝台灣 10:45），只看
`payment_method in (online, paypal)`、`payment_status = pending`、`order_status = new` 的訂單：

1. **付款提醒**：起算點滿 24 小時、未滿 48 小時的訂單寄提醒信。
   - 綠界：「如果已經取得超商代碼或 ATM 帳號，請直接用它繳費（超商 7 天、ATM 3 天內有效），
     不要再按重新付款」——重新取號會產生第二組代碼（見「不在範圍」）。
   - PayPal：請到會員中心按「重新付款」。
2. **逾期取消**：起算點滿 8 天的訂單——
   - 條件式更新 `order_status → cancelled`（`.eq("payment_status","pending").eq("order_status","new")`），
     期間內剛好付款或被取消的就跳過。
   - 退回折價券與點數（同客人自助取消的寫法）。
   - 庫存依 `shouldRestoreStockOnCancel` 判斷——未付款的線上單從沒扣過，所以不回補。
   - 寄取消通知信：說明原因、點數與折價券已退回、歡迎重新下單、若其實已付款請回信。
   - 取消後才收到的錢，由 `paid-after-cancel-guard` 記錄並通知業主退款。

信件語言：`shipping_address.type = "international"` 寄英文，其餘寄中文（網站目前只有國際單走英文介面）。

**為什麼提醒用時間窗、不加「已提醒」欄位**：加欄位要業主手動跑 migration，而且程式必須在
migration 之後才能上線，兩者綁在一起容易出錯。時間窗讓每筆訂單只落在某一天的那一次執行裡；
代價是 Vercel cron 若重跑會多寄一封、若某天漏跑就少寄一封——提醒信多一封少一封都無害，
取消是看「滿 8 天」，漏跑隔天會補上。

## 不在範圍

- **重新付款後舊代碼的錢對不到訂單**：`/api/ecpay/retry` 會覆寫 `ecpay_trade_no`，客人若拿舊的
  超商代碼去繳，綠界通知帶的是舊編號，`/api/ecpay/return` 找不到訂單，錢就靜靜漏掉（既有問題，
  本次只在提醒信裡勸客人不要重新取號）。修法（在綠界的 `CustomField1` 帶訂單 id 做備援比對）
  另案處理，因為同樣要動 `/api/ecpay/return`。
- 體驗預約：已有 `expire-pending-bookings`。
- 貨到付款：下單即成立，不適用。

## 影響

- 新檔：`src/lib/unpaid-order-expiry.ts`（期限計算，純函式）、`src/app/api/cron/expire-unpaid-orders/route.ts`
- `src/lib/email.ts`：`sendOrderPaymentReminderEmail`、`sendOrderAutoCancelledEmail`（中英）
- `vercel.json`：新增 cron
- **上線後第一次執行**：8/25 那筆 PayPal 單（已 115 天）會立刻被取消並寄英文取消信；
  12/15 兩筆會在 12/23 取消。三筆都沒用點數或折價券。
