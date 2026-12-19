# 任務：重新取號之後，舊繳費代碼繳的錢要對得到訂單／預約

## ① 取號帶 CustomField1
- [x] 1.1 `/api/ecpay/checkout`：訂單建立成功時參數加 `CustomField1 = 訂單 id`
- [x] 1.2 `/api/ecpay/retry`：參數加 `CustomField1 = 訂單 id`（`ecpay_trade_no` 照舊覆寫，期限計算要用）
- [x] 1.3 `/api/ecpay/experience-checkout`：參數加 `CustomField1 = 預約 id`

## ② 付款通知備援比對
- [x] 2.1 `/api/ecpay/return` 商品訂單：交易編號對不到時用 `CustomField1` 找訂單；
      待付款 → 條件式更新為 paid 並改寫 `ecpay_trade_no`，沿用既有流程（含已取消的處理）
- [x] 2.2 `/api/ecpay/return` 體驗預約：同上，確認／逾期取消後收款兩條路徑都改用找到的預約 id
- [x] 2.3 已付款（或預約已確認、已有 `paid_at`）且編號不同 → 重複付款警示，
      以 `check_rate_limit`（key `ecpay-duplicate-alert:<交易編號>`、上限 1、一年）確保只寄一封

## ③ 信件
- [x] 3.1 `email.ts`：`sendAdminDuplicatePaymentAlert()`（訂單與預約共用）

## ④ 審查後補強（judge 第二意見＋自查）
- [x] 5.1 重複付款警示寄信前重讀該筆：編號已是這組（併發的同一筆通知）就不寄；已入帳編號用重讀值
- [x] 5.2 `retry`／`experience-checkout` 覆寫編號改條件式（仍待付款才寫），否則回錯誤、不發新代碼
- [x] 5.3 警示信寄送失敗：退回去重名額、回非 1|OK 讓綠界重送（`sendAdminDuplicatePaymentAlert` 遇 Resend 錯誤丟例外）
- [x] 5.4 預約查詢、用 CustomField1 查訂單出錯 → 回非 1|OK 讓綠界重送，不當成找不到
- [x] 5.5 信件措辭：已取消的單另有取消後收款通知，兩筆都要退
- [x] 5.6 以上各有測試，並逐一反向驗證
- [x] 5.7 judge 複核建議 1：寄警示前重讀失敗 → 不寄、回非 1|OK 讓綠界重送（有測試、反向驗證轉紅）

## 驗收
- [x] 4.1 測試（記憶體假資料庫＋真實驗章）：舊代碼付款入帳、重送不重複處理、已取消沿用取消後收款、
      重複付款通知一次、已入帳那組重送不算重複、沒有 CustomField1 維持原行為、正常流程不變；
      三個取號端點的參數含 `CustomField1` 且簽章涵蓋它
- [x] 4.2 反向驗證：逐一拿掉備援、改寫編號、去重，對應測試要紅
- [x] 4.3 綠界測試站：帶 `CustomField1` 的建立交易參數被接受（官方公開測試帳號）
- [x] 4.4 `/verify` 四項全過（2026-12-19，於 e9ed90b＋本次文件：測試 1420/1420、tsc 0、lint 0 error、build 114 頁）
- [x] 4.5 `npx openspec validate ecpay-retry-old-code`
