# ecpay-checkout Specification

## Purpose
綠界金流結帳：來源驗證、訂單編號前綴規則、callback 簽章驗證、庫存扣減失敗的標記，以及結果頁轉址。
## Requirements
### Requirement: ECPay 結帳只接受來自本站的請求
系統 SHALL 驗證 `Origin` header，拒絕非本站來源的請求。

#### Scenario: 跨站請求被拒
- **WHEN** `Origin` header 不符合 `NEXT_PUBLIC_BASE_URL`
- **THEN** 系統回傳 HTTP 403

### Requirement: ECPay 建立訂單後回傳表單參數供前端送出
系統 SHALL 產生含 `CheckMacValue` 的 ECPay 表單參數，由前端以 POST 送至 ECPay。

#### Scenario: ECPay 結帳成功建立
- **WHEN** 所有驗證通過（與 COD 相同驗證邏輯）
- **THEN** 系統建立 `payment_status: "pending"` 訂單，回傳 `{ ecpayUrl, params }`，其中 `params` 含 `CheckMacValue`

### Requirement: ECPay MerchantTradeNo 以前綴區分訂單類型
系統 SHALL 使用 `T{timestamp}` 作為商品訂單的 MerchantTradeNo，`B{timestamp}` 作為體驗預約。

#### Scenario: 商品訂單 TradeNo 格式
- **WHEN** 建立 ECPay 商品訂單
- **THEN** `MerchantTradeNo` 為 `T` 開頭，最長 20 字元

### Requirement: ECPay return callback 驗證簽章後更新付款狀態
系統 SHALL 驗證 ECPay 的 `CheckMacValue`，通過後才更新訂單付款狀態。

#### Scenario: 付款成功 callback（商品訂單）
- **WHEN** `POST /api/ecpay/return` 收到 `RtnCode = "1"`，`MerchantTradeNo` 為 `T` 開頭
- **THEN** 更新 `payment_status = "paid"`，扣減庫存，寄出訂單確認信

#### Scenario: 簽章驗證失敗
- **WHEN** `CheckMacValue` 不符
- **THEN** 系統回傳 `0|CheckMacValue Error`，不更新任何資料

### Requirement: ECPay 付款成功後庫存扣減失敗時標記 stock_issue
系統 SHALL 在付款成功但庫存扣減失敗時，將訂單狀態更新為 `stock_issue` 供人工處理。

#### Scenario: 極端競態導致庫存不足
- **WHEN** 付款成功後 `decrement_stock` RPC 回傳 false
- **THEN** 訂單 `order_status` 更新為 `stock_issue`，記錄 error log

### Requirement: ECPay result 端點轉址至前台結果頁
系統 SHALL 將 ECPay POST 回的表單資料，以 302 轉址至 `/order/result?...`。

#### Scenario: 付款完成轉址
- **WHEN** `POST /api/ecpay/result` 收到 ECPay 表單資料
- **THEN** 302 轉址至 `${BASE_URL}/order/result?{params}`

### Requirement: Idempotent payment notification processing

ECPay server 端付款通知（`/api/ecpay/return`）SHALL 以冪等方式處理：對同一筆交易的重複或重放的合法通知，付款後處理（扣庫存、確認預約、寄送通知信）SHALL 至多執行一次（exactly-once）。

#### Scenario: 重放一般商品訂單通知

- **WHEN** 收到簽章合法、`RtnCode=1` 的訂單付款通知，但該訂單的 `payment_status` 已非 `pending`
- **THEN** 系統 SHALL 不再扣減庫存、不再寄送訂單確認信，並仍回應 `1|OK`

#### Scenario: 重放體驗預約通知

- **WHEN** 收到簽章合法、`RtnCode=1` 的體驗預約付款通知，但該預約的 `status` 已非 `pending_payment`
- **THEN** 系統 SHALL 不再重複確認預約、不再寄送預約確認信，並仍回應 `1|OK`

#### Scenario: 首次合法通知

- **WHEN** 收到簽章合法、`RtnCode=1` 的通知，且訂單/預約仍為待付款狀態
- **THEN** 系統 SHALL 將其標記為已付款/已確認，並執行扣庫存與寄信各一次

### Requirement: 綠界交易帶上訂單或預約 id 作為備援識別

系統 SHALL 在每次產生綠界付款參數時，帶入 `CustomField1` 為該筆訂單或預約的 id，並納入 `CheckMacValue` 計算。
適用：下單（`/api/ecpay/checkout`）、會員中心重新付款（`/api/ecpay/retry`）、體驗預約結帳（`/api/ecpay/experience-checkout`）。
重新付款與體驗預約結帳覆寫 `ecpay_trade_no` 時 SHALL 以該筆仍待付款為條件；寫入當下已不是待付款時 SHALL NOT 覆寫、SHALL NOT 回傳付款參數。

#### Scenario: 重新付款的參數帶訂單 id
- **WHEN** 客人在會員中心對未付款的綠界訂單按「重新付款」
- **THEN** 回傳的參數含 `CustomField1` 等於訂單 id，`MerchantTradeNo` 為新的 `T` 開頭編號
- **THEN** `CheckMacValue` 以含 `CustomField1` 的全部參數計算

#### Scenario: 體驗預約結帳帶預約 id
- **WHEN** 客人對待付款的體驗預約結帳（首次、會員中心前往付款、候補轉正）
- **THEN** 回傳的參數含 `CustomField1` 等於預約 id

#### Scenario: 重新取號時舊代碼的付款剛好入帳
- **WHEN** 重新付款讀到訂單未付款之後、寫入新編號之前，舊代碼的付款通知已把訂單入帳
- **THEN** `ecpay_trade_no` 維持實際入帳的那組，回應 400，不回傳新的付款參數

### Requirement: 重新取號前的舊繳費代碼付款仍要入帳

系統 SHALL 在 `/api/ecpay/return` 收到合法的付款成功通知、但 `MerchantTradeNo` 不是任何訂單或預約目前的 `ecpay_trade_no` 時，
以通知中的 `CustomField1` 找回該筆。找到且仍待付款時，系統 SHALL 照首次付款流程處理
（訂單標為 `paid`、扣庫存、寄確認信；預約轉為 `confirmed`、寄確認信），並 SHALL 把該筆的 `ecpay_trade_no` 更新為實際入帳的交易編號。
找到的訂單或預約已取消時，SHALL 沿用取消後才收到付款的處理。`CustomField1` 為空時，行為與修正前相同。
查詢訂單或預約時資料庫出錯，SHALL NOT 當成找不到，SHALL 回應非 `1|OK` 讓綠界稍後重送。

#### Scenario: 查詢出錯時請綠界重送
- **WHEN** 用交易編號或 `CustomField1` 查詢訂單或預約時資料庫回傳錯誤
- **THEN** 不更新任何資料，回應非 `1|OK`

#### Scenario: 客人用重新付款前的超商代碼繳費
- **WHEN** 訂單目前的 `ecpay_trade_no` 是重新付款產生的新編號、`payment_status = pending`，綠界通知帶舊編號與 `CustomField1` 等於訂單 id
- **THEN** 訂單 `payment_status = paid`、`ecpay_trade_no` 改為舊編號
- **THEN** 扣庫存一次、寄訂單確認信一次，不寄警示信
- **THEN** 回應 `1|OK`

#### Scenario: 舊代碼的通知重送
- **WHEN** 上一個情境之後，綠界重送同一筆舊編號的通知
- **THEN** 不再扣庫存、不再寄任何信

#### Scenario: 舊代碼付款時訂單已取消
- **WHEN** 透過 `CustomField1` 找到的訂單 `order_status = cancelled`、`payment_status = pending`
- **THEN** 訂單標為 `paid`、不扣庫存、不寄確認信，寄取消後收款警示信給業主

#### Scenario: 體驗預約用舊代碼繳費
- **WHEN** 預約重新結帳後 `ecpay_trade_no` 已換新、`status = pending_payment`，綠界通知帶舊編號與 `CustomField1` 等於預約 id
- **THEN** 預約轉為 `confirmed`、寄預約確認信一次、`ecpay_trade_no` 改為舊編號

#### Scenario: 體驗預約逾期取消後才用舊代碼繳費
- **WHEN** 透過 `CustomField1` 找到的預約 `status = cancelled`、`paid_at` 為空
- **THEN** 記錄 `paid_at`、`refund_status = pending`、`refund_amount` 為實收金額，寄取消後收款警示信給業主

#### Scenario: 沒有 CustomField1 的交易
- **WHEN** 通知的 `MerchantTradeNo` 對不到任何一筆，且 `CustomField1` 為空
- **THEN** 不更新任何資料，回應 `1|OK`

### Requirement: 同一筆訂單或預約收到第二筆付款要通知業主退款

系統 SHALL 在透過 `CustomField1` 找到的訂單已付款（或預約已確認、已有 `paid_at`），且通知的交易編號不是它目前的 `ecpay_trade_no` 時，判定為重複付款：
SHALL NOT 改動該筆資料、SHALL NOT 扣庫存或寄信給客人，並 SHALL 寄警示信給業主，
內容含訂單或預約編號、這筆的交易編號與金額、已入帳的交易編號、客人聯絡方式與退款方式。
寄信前 SHALL 重讀該筆：其 `ecpay_trade_no` 已等於這組交易編號時（同一筆通知併發、另一個請求剛把它入帳），SHALL NOT 寄警示信。
重讀時資料庫出錯，SHALL NOT 寄警示信，SHALL 回應非 `1|OK` 讓綠界稍後重送。
同一組交易編號的通知重送 SHALL 至多觸發一封警示信；警示信寄送失敗時 SHALL 回應非 `1|OK`，使綠界重送時能再寄。

#### Scenario: 同一筆舊代碼通知併發兩次
- **WHEN** 兩個請求同時處理同一組舊代碼的付款通知，其中一個先把訂單入帳並記下這組編號
- **THEN** 另一個請求不寄重複付款警示信

#### Scenario: 警示信寄送失敗
- **WHEN** 判定為重複付款，但警示信寄送失敗
- **THEN** 回應非 `1|OK`；綠界重送時再寄一次，寄成功之後的重送不再寄

#### Scenario: 寄警示信前重讀失敗
- **WHEN** 判定為可能的重複付款，但寄信前重讀該筆時資料庫回傳錯誤
- **THEN** 不寄警示信，回應非 `1|OK`；綠界重送時資料庫已恢復，照常判斷並寄出

#### Scenario: 兩組代碼都繳了
- **WHEN** 訂單已用新編號付款完成，之後收到舊編號的付款成功通知（`CustomField1` 等於訂單 id）
- **THEN** 訂單資料不變、不扣庫存、不寄客人信
- **THEN** 寄一封重複付款警示信給業主，列出舊編號、金額與已入帳的編號
- **THEN** 回應 `1|OK`

#### Scenario: 重複付款的通知重送
- **WHEN** 上一個情境之後，綠界重送同一筆舊編號的通知
- **THEN** 不再寄警示信

#### Scenario: 已入帳那組的通知重送不算重複付款
- **WHEN** 訂單已付款，收到的通知交易編號正是它目前的 `ecpay_trade_no`
- **THEN** 視為重送：不寄任何信、不改任何資料

#### Scenario: 體驗預約兩組代碼都繳了
- **WHEN** 預約已確認，之後收到舊編號的付款成功通知（`CustomField1` 等於預約 id）
- **THEN** 預約資料不變、不寄客人信，寄一封重複付款警示信給業主

### Requirement: 付款通知寫入失敗時請綠界重送
`/api/ecpay/return` 在下列寫入回傳錯誤時，SHALL 回應非 `1|OK` 讓綠界稍後重送，SHALL NOT 扣庫存、SHALL NOT 寄任何信：
體驗預約確認、體驗預約取消後收款轉待退款、商品訂單以交易編號標記已付款、商品訂單以 `CustomField1` 標記已付款。

#### Scenario: 商品訂單標記已付款失敗
- **WHEN** 收到待付款訂單的付款成功通知，但標記已付款的寫入回傳錯誤
- **THEN** 回應非 `1|OK`，訂單維持待付款，不扣庫存、不寄確認信
- **THEN** 綠界重送時資料庫已恢復，照常入帳、扣庫存與寄信各一次

#### Scenario: 舊代碼備援入帳失敗
- **WHEN** 通知的交易編號對不到、以 `CustomField1` 找到待付款訂單，但標記已付款的寫入回傳錯誤
- **THEN** 回應非 `1|OK`，訂單不變，不寄重複付款警示

#### Scenario: 體驗預約確認失敗
- **WHEN** 收到待付款預約的付款成功通知，但確認預約的寫入回傳錯誤
- **THEN** 回應非 `1|OK`，預約維持待付款，不寄預約確認信

#### Scenario: 已取消預約轉待退款失敗
- **WHEN** 已取消的預約收到付款成功通知（含重新結帳前的舊代碼），但轉待退款的寫入回傳錯誤
- **THEN** 回應非 `1|OK`，不寄取消後收款通知，也不寄重複付款警示

### Requirement: 體驗預約結帳先鎖定交易編號才扣點數
`/api/ecpay/experience-checkout` SHALL 把本次的點數折抵欄位與新交易編號放在同一次條件式寫入（預約仍為 `pending_payment` 才寫），
寫入成功之後才扣點數。條件式寫入落空或出錯時，SHALL NOT 扣點數、SHALL NOT 改動點數欄位、SHALL NOT 回傳付款參數。

#### Scenario: 結帳途中預約已被付款確認
- **WHEN** 客人以點數折抵結帳，系統讀到預約待付款之後、寫入新交易編號之前，前一組代碼的付款已把預約確認
- **THEN** 回應錯誤，點數沒有被扣、預約的點數欄位與交易編號不變

#### Scenario: 正常以點數折抵結帳
- **WHEN** 客人對待付款預約以點數折抵結帳
- **THEN** 點數扣一次，預約記下折抵點數與新交易編號，付款金額為折後價

### Requirement: 建立訂單失敗時不發付款代碼
`/api/ecpay/checkout` 寫入訂單失敗時，SHALL 回應錯誤，SHALL NOT 回傳綠界付款參數，SHALL NOT 核銷折價券或扣點數。
建單成功時，付款參數 SHALL 帶 `CustomField1` 為該訂單 id。

#### Scenario: 寫入訂單失敗
- **WHEN** 客人送出綠界結帳，但寫入訂單回傳錯誤
- **THEN** 回應 500 與錯誤訊息，回應中沒有付款參數；沒有訂單、沒有扣點數、沒有核銷折價券

### Requirement: 重新付款的回傳網址與下單一致
`/api/ecpay/retry` 產生的 `ReturnURL` 與 `OrderResultURL` SHALL 以 `ecpayCallbackBase()` 組成（與下單、體驗預約結帳相同），
SHALL NOT 採用請求的 `Origin` header。

#### Scenario: 請求帶了別的 Origin
- **WHEN** 重新付款請求的 `Origin` header 是站外網域
- **THEN** `ReturnURL` 與 `OrderResultURL` 仍指向 `ecpayCallbackBase()` 回傳的網域

