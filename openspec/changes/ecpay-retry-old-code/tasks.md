# 任務：重新取號之後，舊繳費代碼繳的錢要對得到訂單／預約

## ① 取號帶 CustomField1
- [ ] 1.1 `/api/ecpay/checkout`：訂單建立成功時參數加 `CustomField1 = 訂單 id`
- [ ] 1.2 `/api/ecpay/retry`：參數加 `CustomField1 = 訂單 id`（`ecpay_trade_no` 照舊覆寫，期限計算要用）
- [ ] 1.3 `/api/ecpay/experience-checkout`：參數加 `CustomField1 = 預約 id`

## ② 付款通知備援比對
- [ ] 2.1 `/api/ecpay/return` 商品訂單：交易編號對不到時用 `CustomField1` 找訂單；
      待付款 → 條件式更新為 paid 並改寫 `ecpay_trade_no`，沿用既有流程（含已取消的處理）
- [ ] 2.2 `/api/ecpay/return` 體驗預約：同上，確認／逾期取消後收款兩條路徑都改用找到的預約 id
- [ ] 2.3 已付款（或預約已確認、已有 `paid_at`）且編號不同 → 重複付款警示，
      以 `check_rate_limit`（key `ecpay-duplicate-alert:<交易編號>`、上限 1、一年）確保只寄一封

## ③ 信件
- [ ] 3.1 `email.ts`：`sendAdminDuplicatePaymentAlert()`（訂單與預約共用）

## 驗收
- [ ] 4.1 測試（記憶體假資料庫＋真實驗章）：舊代碼付款入帳、重送不重複處理、已取消沿用取消後收款、
      重複付款通知一次、已入帳那組重送不算重複、沒有 CustomField1 維持原行為、正常流程不變；
      三個取號端點的參數含 `CustomField1` 且簽章涵蓋它
- [ ] 4.2 反向驗證：逐一拿掉備援、改寫編號、去重，對應測試要紅
- [ ] 4.3 綠界測試站：帶 `CustomField1` 的建立交易參數被接受（官方公開測試帳號）
- [ ] 4.4 `/verify` 四項全過
- [ ] 4.5 `npx openspec validate ecpay-retry-old-code`
