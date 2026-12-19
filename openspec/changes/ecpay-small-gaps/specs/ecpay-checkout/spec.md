## ADDED Requirements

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
