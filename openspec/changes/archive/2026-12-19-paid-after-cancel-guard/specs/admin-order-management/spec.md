## MODIFIED Requirements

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
