/**
 * 訂單「付款狀態 × 訂單狀態」的共用判斷（openspec: paid-after-cancel-guard）。
 *
 * 這兩件事原本散在各支路由裡各寫各的，結果寫歪了兩次：
 *
 * 1. 四條「標記已付款」的路徑（PayPal 請款、綠界通知、Stripe webhook、綠界預約通知）
 *    都只看付款狀態，沒有一條看訂單是不是已經取消。客人取消後才在 PayPal 按付款、
 *    或過幾天才去超商繳費，錢照收、庫存照扣、確認信照寄，訂單卻顯示已取消。
 * 2. 後台取消用 `payment_method !== "ecpay"` 判斷要不要回補庫存，但資料庫的
 *    payment_method 根本沒有 "ecpay"（綠界存成 "online"），條件恆真，
 *    每一筆從後台取消的未付款訂單都把從沒扣過的庫存加了回去。
 *
 * 所以規則集中在這裡，路由只呼叫。
 */

/** 訂單已經不會再出貨的狀態：這時進來的錢不能當成正常訂單處理 */
const DEAD_ORDER_STATUSES: readonly string[] = ["cancelled", "failed"];

export function isDeadOrderStatus(orderStatus: string | null | undefined): boolean {
  return orderStatus != null && DEAD_ORDER_STATUSES.includes(orderStatus);
}

/**
 * 取消訂單時要不要把庫存加回去——只有「真的扣過」才加。
 *
 * - 貨到付款：下單當下就扣庫存
 * - 線上金流（綠界 online、PayPal、Stripe）：付款成功才扣庫存，所以只有 paid 才回補
 *
 * 客人自行取消與後台取消都必須用這一個函式，不要各寫一份。
 */
export function shouldRestoreStockOnCancel(
  paymentMethod: string | null | undefined,
  paymentStatus: string | null | undefined,
): boolean {
  return paymentMethod === "cod" || paymentStatus === "paid";
}

/** 結果頁靠這兩個代碼顯示對應的說明（messages/ 的 orderResult.paypalOrderCancelled 等） */
export const ORDER_CANCELLED_CODE = "ORDER_CANCELLED";
export const PAID_AFTER_CANCEL_CODE = "PAID_AFTER_CANCEL";

/**
 * 訂單已取消，拒絕向 PayPal 請款。
 * 在呼叫 capture **之前**丟出，所以客人不會被扣款。
 */
export class OrderCancelledError extends Error {
  readonly code = ORDER_CANCELLED_CODE;
  constructor(orderId: string) {
    super(`Order ${orderId} is cancelled; PayPal capture refused`);
    this.name = "OrderCancelledError";
  }
}
