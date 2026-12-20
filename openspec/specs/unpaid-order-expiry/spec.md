# unpaid-order-expiry Specification

## Purpose
建單當下就扣掉的點數與折價券，不能因為客人沒付款、也沒手動取消而永久卡住。未付款的綠界與 PayPal 訂單第 1 天寄付款提醒，第 8 天自動取消並退回點數與折價券。8 天依綠界預設繳費期限（超商代碼與條碼 7 天、ATM 3 天）再多留一天，確保取消時客人手上的代碼都已失效。

## Requirements
### Requirement: 未付款線上訂單的付款期限起算點
系統 SHALL 以「訂單建立時間」與「最後一次綠界取號時間」兩者較晚者，作為未付款線上訂單（`payment_method` 為 `online` 或 `paypal`，`payment_status = pending`，`order_status = new`）的付款期限起算點。最後一次綠界取號時間取自 `ecpay_trade_no`（格式 `T` 加 13 位毫秒時間戳，下單與重新付款共用）；格式不符或為空時，以訂單建立時間為準。

#### Scenario: 會員中心重新付款後延後起算
- **WHEN** 訂單 12/1 建立，客人 12/6 在會員中心按「重新付款」重新取得綠界代碼
- **THEN** 起算點為 12/6 取號時間，而不是 12/1

#### Scenario: 交易編號格式不符
- **WHEN** `ecpay_trade_no` 為空、或不是 `T` 加 13 位數字
- **THEN** 起算點為訂單建立時間

### Requirement: 第 1 天寄付款提醒
系統 SHALL 每天執行一次排程，對起算點滿 24 小時、未滿 48 小時的未付款線上訂單寄出付款提醒信給下單客人。綠界訂單的提醒 SHALL 告知「已取得超商代碼或 ATM 帳號者請直接繳費，不要再按重新付款」，並註明綠界預設繳費期限（超商代碼與條碼 7 天、ATM 3 天）；PayPal 訂單的提醒 SHALL 引導客人到會員中心訂單頁重新付款。國際訂單（`shipping_address.type = "international"`）SHALL 寄英文信，其餘寄中文信。

#### Scenario: 下單 30 小時未付款
- **WHEN** 排程執行時，一筆綠界訂單起算點已過 30 小時，仍未付款也未取消
- **THEN** 系統寄一封中文付款提醒信給客人，信中含會員中心訂單頁連結

#### Scenario: 已過提醒時間窗
- **WHEN** 起算點已過 50 小時
- **THEN** 本次排程不寄提醒（前一天的排程已寄過）

#### Scenario: 國際 PayPal 訂單
- **WHEN** 需要提醒的訂單是 PayPal 國際訂單
- **THEN** 提醒信為英文，連結指向英文版會員中心訂單頁

#### Scenario: 貨到付款與已付款不提醒
- **WHEN** 訂單為貨到付款，或已付款，或已取消
- **THEN** 不寄提醒

### Requirement: 第 8 天自動取消
系統 SHALL 在排程執行時，把起算點滿 8 天的未付款線上訂單改為 `order_status = cancelled`。更新 MUST 以 `payment_status = pending` 且 `order_status = new` 為條件，期間內已付款或已被取消的訂單 SHALL 跳過。取消成功後，系統 SHALL 退回該訂單使用的折價券與點數；庫存 SHALL 依與客人自助取消相同的判準處理（未付款的線上訂單從未扣庫存，不回補）；並寄取消通知信給客人（語言規則同提醒信），說明逾期未付款、點數與折價券已退回（退回失敗時不得如此宣稱，並記為錯誤）、可重新下單、若已付款請來電或透過聯絡頁告知（寄件人為 noreply，回信收不到）。取消之後才收到的付款，依 paid-after-cancellation 能力處理。

#### Scenario: 9 天未付款
- **WHEN** 一筆用了折價券與 100 點的綠界訂單，起算點已過 9 天仍未付款
- **THEN** 訂單變為已取消，折價券恢復可用，100 點退回，不呼叫 `increment_stock`，客人收到取消通知信

#### Scenario: 重新付款後未滿 8 天
- **WHEN** 訂單建立已 9 天，但客人 3 天前在會員中心重新取號
- **THEN** 本次不取消

#### Scenario: 取消前一刻付款完成
- **WHEN** 排程查出訂單後、更新之前，綠界付款通知已把訂單標為已付款
- **THEN** 條件式更新影響 0 列，訂單維持已付款，不退點數、不寄取消信

#### Scenario: PayPal 訂單逾期
- **WHEN** 一筆 PayPal 國際訂單起算點已過 8 天仍未付款
- **THEN** 訂單變為已取消，客人收到英文取消通知信

### Requirement: 排程端點授權
未付款訂單排程端點 SHALL 只接受帶有 `Authorization: Bearer <CRON_SECRET>` 的請求，其餘一律回 401，且不讀寫任何訂單。

#### Scenario: 沒帶授權
- **WHEN** 有人直接 GET `/api/cron/expire-unpaid-orders` 而沒有正確的 Bearer token
- **THEN** 回 401，不寄信、不取消任何訂單

