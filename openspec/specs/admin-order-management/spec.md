# admin-order-management Specification

## Purpose
後台訂單管理：訂單查詢、狀態更新的白名單驗證、完成時發放點數的防重複，以及取消訂單時還原庫存、折價券與點數。
## Requirements
### Requirement: 後台可查詢所有訂單列表
系統 SHALL 提供 `GET /api/admin/orders`，回傳所有訂單依 `created_at` 降序排列。

#### Scenario: 查詢訂單列表
- **WHEN** 管理員呼叫 `GET /api/admin/orders`
- **THEN** 回傳所有訂單完整資料

### Requirement: 後台可查詢單筆訂單詳情
系統 SHALL 提供 `GET /api/admin/orders/[id]`，回傳單筆訂單完整資料。

#### Scenario: 查詢存在的訂單
- **WHEN** 管理員呼叫 `GET /api/admin/orders/[id]`
- **THEN** 回傳訂單完整資料

### Requirement: 後台可更新訂單狀態與付款狀態（白名單驗證）
系統 SHALL 僅接受白名單內的狀態值，拒絕其他值。

有效訂單狀態：`new`、`preparing`、`shipped`、`delivered`、`completed`、`cancelled`
有效付款狀態：`pending`、`paid`、`failed`

#### Scenario: 更新為有效狀態
- **WHEN** `PATCH /api/admin/orders/[id]` 傳入白名單內的狀態
- **THEN** 訂單狀態更新成功

#### Scenario: 傳入無效狀態
- **WHEN** `orderStatus` 或 `paymentStatus` 不在白名單內
- **THEN** 系統回傳 HTTP 400

### Requirement: 訂單完成時自動發放點數（防重複）
系統 SHALL 在 `order_status` 首次變為 `completed` 時，為訂單用戶發放回饋點數。

點數 = `max(floor(商品小計 - couponDiscount - pointsDiscount), 0)`

發放前先確認該訂單無 `type: "earn"` 記錄，防止重複發放。

#### Scenario: 首次標記完成，發放點數
- **WHEN** 前一狀態非 `completed`，新狀態為 `completed`，且訂單有 `user_id`
- **THEN** 查詢確認無 `earn` 記錄後，插入點數發放記錄（`expires_at` = 1年後）

#### Scenario: 重複標記完成，不重複發放
- **WHEN** 訂單已有 `type: "earn"` 記錄
- **THEN** 不插入新記錄

### Requirement: 後台取消訂單時還原庫存、折價券、點數
系統 SHALL 在 `order_status` 首次變為 `cancelled` 時，自動執行還原。庫存 SHALL 只回補實際扣過的部分：
貨到付款（下單即扣）或已付款的線上金流（付款成功才扣）才回補；未付款的線上金流訂單從未扣過庫存，SHALL NOT 回補。
回補庫存的判斷 SHALL 與客人自行取消（`/api/orders/[id]/cancel`）使用同一套規則，且不論是否為會員訂單。

#### Scenario: 後台取消訂單
- **WHEN** 前一狀態非 `cancelled`，新狀態為 `cancelled`
- **THEN** 還原折價券（`used_at = null`）、還原已扣點數（插入正值記錄）、依付款方式還原庫存（COD 或已付款才還原）

#### Scenario: 後台取消未付款的 PayPal／綠界訂單
- **WHEN** `payment_method` 為 `paypal` 或 `online`、`payment_status = pending`，後台改為 `cancelled`
- **THEN** 不呼叫 `increment_stock`，庫存不變

#### Scenario: 後台取消非會員的貨到付款訂單
- **WHEN** `user_id` 為空、`payment_method = cod`，後台改為 `cancelled`
- **THEN** 回補庫存（折價券與點數沒有可還原的對象，略過）

### Requirement: 後台可手動觸發出貨通知 Email
系統 SHALL 在 `sendShippingEmail: true` 時，寄送出貨通知給客戶，失敗不影響狀態更新。

#### Scenario: 觸發出貨通知
- **WHEN** `PATCH /api/admin/orders/[id]` 帶有 `sendShippingEmail: true` 及必要欄位
- **THEN** 寄送出貨通知 Email，即使寄送失敗也回傳 `{ ok: true }`

### Requirement: 線上金流未付款不得推進訂單狀態

系統 SHALL 拒絕推進未付款線上金流訂單的 `order_status`。具體而言，`payment_method`
不等於 `cod` 且 `payment_status` 不為 `paid` 時，不得轉為 `preparing`、`shipped`、
`delivered` 或 `completed`。

限制的理由是兩件事同時成立：線上金流是**付款成功才扣庫存**，未付款就出貨會讓帳面
與實體同時錯；而 `preparing` 之後客人失去自助取消能力（`CANCELLABLE_STATUSES`
只含 `new`），等於把未完成付款的客人鎖住。

`cancelled` 不受此限制——取消未付款訂單是正常且應該保留的操作。

貨到付款（`payment_method = "cod"`）不受此限制，COD 本來就是先出貨後收款。

#### Scenario: 未付款的 PayPal 訂單嘗試出貨
- **WHEN** `PATCH /api/admin/orders/[id]` 對 `payment_method = "paypal"` 且
  `payment_status = "pending"` 的訂單傳入 `orderStatus: "shipped"`
- **THEN** 回傳 HTTP 409 與錯誤訊息，說明此訂單尚未付款
- **THEN** SHALL NOT 更新訂單狀態
- **THEN** SHALL NOT 寄送出貨通知 Email

#### Scenario: 未付款的線上訂單嘗試備貨
- **WHEN** 對 `payment_status = "pending"` 的非 COD 訂單傳入 `orderStatus: "preparing"`
- **THEN** 回傳 HTTP 409，不更新狀態

#### Scenario: 同一請求同時標記已付款
- **WHEN** 請求同時傳入 `paymentStatus: "paid"` 與 `orderStatus: "shipped"`
- **THEN** 以請求中的付款狀態為準，允許推進

#### Scenario: 貨到付款不受限制
- **WHEN** 對 `payment_method = "cod"` 且 `payment_status = "pending"` 的訂單
  傳入 `orderStatus: "shipped"`
- **THEN** 正常更新狀態並寄送出貨通知

#### Scenario: 取消未付款訂單不受限制
- **WHEN** 對未付款的線上訂單傳入 `orderStatus: "cancelled"`
- **THEN** 正常取消並執行既有的還原流程

### Requirement: 後台對未付款線上訂單只顯示取消動作

訂單詳情頁 SHALL 依付款狀態決定可用動作。線上金流訂單未付款時，SHALL NOT 顯示
任何推進狀態的按鈕（「開始備貨」「確認出貨」「標記完成」），SHALL 顯示說明文字
告知尚未收到付款，並 SHALL 保留「取消訂單」。

#### Scenario: 未付款的 PayPal 訂單
- **WHEN** 檢視 `payment_method = "paypal"`、`payment_status = "pending"` 的訂單
- **THEN** 只顯示「取消訂單」與尚未收到付款的說明，不顯示推進按鈕

#### Scenario: 已付款的 PayPal 訂單
- **WHEN** 檢視 `payment_status = "paid"` 的訂單
- **THEN** 依 `order_status` 顯示既有的推進按鈕

#### Scenario: 未付款的貨到付款訂單
- **WHEN** 檢視 `payment_method = "cod"`、`payment_status = "pending"` 的訂單
- **THEN** 顯示既有的推進按鈕（COD 先出貨後收款）

