# 任務：綠界付款通知與取號的四個既有小缺口

## ① 付款通知寫入失敗時請綠界重送
- [ ] 1.1 `return/route.ts`：體驗預約確認、取消後收款轉待退款、訂單標記已付款（兩處）寫入出錯 → `retryLater("Update Error")`
- [ ] 1.2 取消後收款那處先檢查錯誤，再判斷是否重複付款（避免錯誤被當成沒命中而誤寄重複付款警示）

## ② 體驗預約結帳先鎖定交易編號才扣點數
- [ ] 2.1 `experience-checkout/route.ts`：點數欄位併入條件式寫入；`deductPoints()` 移到寫入成功之後

## ③ 建立訂單失敗時不發付款代碼
- [ ] 3.1 `checkout/route.ts`：建單出錯或沒回傳列 → 500、不回傳參數；`CustomField1` 改成必帶

## ④ 重新付款的回傳網址
- [ ] 4.1 `retry/route.ts`：改用 `ecpayCallbackBase(req)`

## 驗收
- [ ] 5.1 測試：每個 Scenario 一條以上（記憶體假資料庫＋真實驗章）；`fake-supabase` 加 `failInsertsOn`
- [ ] 5.2 反向驗證：逐一退回四項修正，對應測試要紅
- [ ] 5.3 `/verify` 四項全過
- [ ] 5.4 checker 驗收
- [ ] 5.5 `npx openspec validate ecpay-small-gaps`
