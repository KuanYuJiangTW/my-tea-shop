## ADDED Requirements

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
