# 任務：未付款的線上訂單第 1 天提醒、第 8 天自動取消

## ① 期限計算
- [ ] 1.1 `src/lib/unpaid-order-expiry.ts`：`lastEcpayAttemptAt()`（解析 `T`＋13 位毫秒）、
      `expiryClockStart()`（建立時間與取號時間取較晚）、`isInReminderWindow()`、`isExpired()`

## ② 信件
- [ ] 2.1 `email.ts`：`sendOrderPaymentReminderEmail()`——綠界／PayPal 不同說明，中英兩版
- [ ] 2.2 `email.ts`：`sendOrderAutoCancelledEmail()`——中英兩版

## ③ 排程
- [ ] 3.1 `src/app/api/cron/expire-unpaid-orders/route.ts`：CRON_SECRET 驗證、撈未付款線上訂單、
      提醒、條件式取消、退折價券與點數、庫存依 `shouldRestoreStockOnCancel`、寄取消信
- [ ] 3.2 `vercel.json` 加排程 `45 2 * * *`

## 驗收
- [ ] 4.1 期限計算單元測試：重新付款延後起算、格式不符退回建立時間、時間窗邊界
- [ ] 4.2 排程測試：401；提醒只寄時間窗內；國際單英文；滿 8 天取消並退券退點、不回補庫存；
      重新付款未滿 8 天不取消；更新前已付款跳過；貨到付款與已付款不動
- [ ] 4.3 反向驗證：逐一拿掉條件，對應測試要紅
- [ ] 4.4 `/verify` 四項全過
- [ ] 4.5 `npx openspec validate unpaid-order-expiry`
