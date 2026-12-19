# paid-after-cancellation Specification

## Purpose
已取消（或失敗）的訂單與體驗預約，不能再當成正常交易收款。客人取消後回 PayPal 視窗按付款、或過幾天才拿綠界代碼去繳費，錢一旦進來就要如實記錄，但不扣庫存、不寄確認信，改通知業主退款；擋得住的（PayPal 請款前）就不讓客人被扣款。

## Requirements
### Requirement: 已取消的商品訂單不得向 PayPal 請款

系統 SHALL 在呼叫 PayPal capture 之前確認訂單的 `order_status`；為 `cancelled` 或 `failed` 時
SHALL NOT 請款，客人的 PayPal 不會被扣款。

#### Scenario: 客人取消後才在 PayPal 按付款
- **WHEN** 訂單 `order_status = cancelled`、`payment_status = pending`，客人從 PayPal 返回結果頁觸發請款
- **THEN** 系統不呼叫 PayPal capture，`/api/paypal/capture` 回 409 與代碼 `ORDER_CANCELLED`
- **THEN** 結果頁顯示「這筆訂單已經取消，PayPal 沒有向您扣款」（中英文）
- **THEN** 不扣庫存、不寄訂單確認信

#### Scenario: PayPal 通知已取消訂單的授權
- **WHEN** 收到 `CHECKOUT.ORDER.APPROVED`，對應訂單已取消
- **THEN** 系統不請款，回 200

### Requirement: 取消後才收到的商品訂單付款要記錄並通知業主

系統 SHALL 在金流通知付款已完成（錢已入帳，無法拒收），而訂單 `order_status` 為 `cancelled` 或 `failed` 時，
將 `payment_status` 標為 `paid`（如實記錄收到錢），SHALL NOT 扣庫存、SHALL NOT 寄訂單確認信給客人，
並 SHALL 寄警示信給業主，內容含訂單、金額、金流、客人聯絡方式與處理方式。
重複的通知 SHALL 至多觸發一次警示信。

適用：綠界商品訂單通知、Stripe `checkout.session.completed`、PayPal 請款成功後才發現訂單已取消的競態、
以及 PayPal `PAYMENT.CAPTURE.COMPLETED` 對應的訂單已取消。

#### Scenario: 綠界超商代碼在訂單取消後才繳費
- **WHEN** `/api/ecpay/return` 收到合法的付款成功通知，訂單 `order_status = cancelled`、`payment_status = pending`
- **THEN** 訂單 `payment_status` 更新為 `paid`，`order_status` 維持 `cancelled`
- **THEN** 不扣庫存、不寄客人確認信，寄一封警示信給業主
- **THEN** 回應 `1|OK`

#### Scenario: 同一筆通知重送
- **WHEN** 上一個情境之後，綠界重送同一筆通知
- **THEN** `payment_status` 已非 `pending`，不再寄警示信

#### Scenario: 正常訂單不受影響
- **WHEN** 付款通知對應的訂單 `order_status = new`
- **THEN** 照原流程扣庫存並寄訂單確認信，不寄警示信

### Requirement: 取消後才收到的體驗預約付款要轉成待退款

系統 SHALL 在綠界通知體驗預約付款成功、而預約 `status = cancelled` 時，記錄 `paid_at`，
將 `refund_status` 設為 `pending`、`refund_amount` 設為通知中的實收金額，
SHALL NOT 恢復預約或佔用名額，並 SHALL 寄警示信給業主。重複的通知 SHALL 至多觸發一次。

#### Scenario: 預約逾期自動取消後，客人才去超商繳費
- **WHEN** 預約已被 `expire-pending-bookings` 取消（`paid_at` 為空），之後收到該筆的付款成功通知
- **THEN** 預約 `paid_at` 寫入、`refund_status = pending`、`refund_amount = TradeAmt`，`status` 維持 `cancelled`
- **THEN** 寄一封警示信給業主；之後每日的待退款提醒也會列出這筆
- **THEN** 回應 `1|OK`

#### Scenario: 已確認的預約收到重送通知
- **WHEN** 預約 `status = confirmed`，收到同一筆的重送通知
- **THEN** 不寄警示信、不改任何欄位

