# 任務：已取消的訂單／預約收到付款、後台取消多回補庫存

## ① 共用規則
- [x] 1.1 `src/lib/order-payment-state.ts`：`isDeadOrderStatus()`（cancelled／failed）、
      `shouldRestoreStockOnCancel()`（cod 或 paid）
- [x] 1.2 `email.ts` 新增 `sendAdminPaidAfterCancelAlert()`（訂單與預約共用）

## ② PayPal
- [x] 2.1 `processPayPalCapture`：請款前讀 `order_status`，已取消丟 `OrderCancelledError`，不呼叫 capture
- [x] 2.2 請款成功後才發現已取消（競態）：如實標 paid、不扣庫存、不寄客人信、寄警示信
- [x] 2.3 `/api/paypal/capture`：`OrderCancelledError` 回 409＋`ORDER_CANCELLED`；競態回 409＋`PAID_AFTER_CANCEL`
- [x] 2.4 `/api/paypal/webhook`：`PAYMENT.CAPTURE.COMPLETED` 對應已取消訂單時記錄＋警示，不再請款
- [x] 2.5 結果頁依代碼顯示中英文說明（`messages/` 兩份）

## ③ 綠界與 Stripe
- [x] 3.1 `/api/ecpay/return` 商品訂單：已取消 → 標 paid、不扣庫存、不寄客人信、寄警示信
- [x] 3.2 `/api/ecpay/return` 體驗預約：已取消 → `paid_at`、`refund_status = pending`、`refund_amount = TradeAmt`、寄警示信
- [x] 3.3 `/api/stripe/webhook`：同 3.1

## ④ 後台取消回補庫存
- [x] 4.1 `PATCH /api/admin/orders/[id]`：改用 `shouldRestoreStockOnCancel`，移出 `user_id` 條件
- [x] 4.2 `/api/orders/[id]/cancel`：改用同一個函式（行為不變）

## 驗收
- [x] 5.1 每條路徑各有測試：已取消 → 擋下或記錄＋警示；正常訂單照舊；重送不重複警示
- [x] 5.2 後台取消：未付款 PayPal／online 不回補；COD 與已付款回補；非會員 COD 回補
- [x] 5.3 反向驗證：逐一拿掉防護，對應測試要紅
- [x] 5.4 `/verify` 四項全過；lockfile 沒動就不需 npm 10 檢查
- [x] 5.5 `npx openspec validate paid-after-cancel-guard`
