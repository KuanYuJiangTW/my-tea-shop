## ADDED Requirements

### Requirement: 綠界交易帶上訂單或預約 id 作為備援識別

系統 SHALL 在每次產生綠界付款參數時，帶入 `CustomField1` 為該筆訂單或預約的 id，並納入 `CheckMacValue` 計算。
適用：下單（`/api/ecpay/checkout`）、會員中心重新付款（`/api/ecpay/retry`）、體驗預約結帳（`/api/ecpay/experience-checkout`）。

#### Scenario: 重新付款的參數帶訂單 id
- **WHEN** 客人在會員中心對未付款的綠界訂單按「重新付款」
- **THEN** 回傳的參數含 `CustomField1` 等於訂單 id，`MerchantTradeNo` 為新的 `T` 開頭編號
- **THEN** `CheckMacValue` 以含 `CustomField1` 的全部參數計算

#### Scenario: 體驗預約結帳帶預約 id
- **WHEN** 客人對待付款的體驗預約結帳（首次、會員中心前往付款、候補轉正）
- **THEN** 回傳的參數含 `CustomField1` 等於預約 id

### Requirement: 重新取號前的舊繳費代碼付款仍要入帳

系統 SHALL 在 `/api/ecpay/return` 收到合法的付款成功通知、但 `MerchantTradeNo` 不是任何訂單或預約目前的 `ecpay_trade_no` 時，
以通知中的 `CustomField1` 找回該筆。找到且仍待付款時，系統 SHALL 照首次付款流程處理
（訂單標為 `paid`、扣庫存、寄確認信；預約轉為 `confirmed`、寄確認信），並 SHALL 把該筆的 `ecpay_trade_no` 更新為實際入帳的交易編號。
找到的訂單或預約已取消時，SHALL 沿用取消後才收到付款的處理。`CustomField1` 為空時，行為與修正前相同。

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
同一組交易編號的通知重送 SHALL 至多觸發一封警示信。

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
