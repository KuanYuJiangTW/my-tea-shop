/**
 * 未付款線上訂單的期限計算（openspec: unpaid-order-expiry）。
 *
 * 第 1 天寄提醒、第 8 天自動取消。8 天是查過綠界官方文件訂的：本站沒帶繳費期限參數，
 * 用的是綠界預設——超商代碼 10080 分鐘（7 天）、超商條碼 7 天、ATM 3 天。第 8 天取消時
 * 所有代碼都已失效，客人不會拿著有效代碼卻發現訂單沒了。
 *
 * 起算點不能只看下單時間：會員中心的「重新付款」會重新向綠界取號，第 6 天取的超商代碼
 * 有效到第 13 天。所以起算點是「下單」與「最後一次綠界取號」取較晚者。取號時間從
 * ecpay_trade_no 解出——下單（/api/ecpay/checkout）與重新付款（/api/ecpay/retry）都用
 * `T${Date.now()}` 產生，T 後面就是 13 位毫秒時間戳。**改了交易編號格式要回來改這裡**；
 * 格式對不上時退回下單時間（偏向早取消，但取消後才到的錢有 paid-after-cancel-guard 接住）。
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS  = 24 * HOUR_MS;

export const REMIND_AFTER_MS     = 24 * HOUR_MS;
export const REMIND_WINDOW_END_MS = 48 * HOUR_MS; // 每天跑一次，每筆只落在某一天的時間窗裡
export const EXPIRE_AFTER_DAYS   = 8;

const ECPAY_TRADE_NO = /^T(\d{13})$/;

export interface UnpaidOrderClock {
  created_at:      string;
  ecpay_trade_no?: string | null;
}

/** 從綠界交易編號解出取號時間；不是 T＋13 位數字就回 null */
export function lastEcpayAttemptAt(tradeNo: string | null | undefined): Date | null {
  const m = tradeNo ? ECPAY_TRADE_NO.exec(tradeNo) : null;
  return m ? new Date(Number(m[1])) : null;
}

/** 付款期限的起算點：下單時間與最後一次綠界取號時間，取較晚者 */
export function expiryClockStart(order: UnpaidOrderClock): Date {
  const created = new Date(order.created_at);
  const attempt = lastEcpayAttemptAt(order.ecpay_trade_no);
  return attempt && attempt > created ? attempt : created;
}

function ageMs(order: UnpaidOrderClock, now: Date): number {
  return now.getTime() - expiryClockStart(order).getTime();
}

/** 起算點滿 24 小時、未滿 48 小時 → 今天這次排程要寄提醒 */
export function isInReminderWindow(order: UnpaidOrderClock, now: Date): boolean {
  const age = ageMs(order, now);
  return age >= REMIND_AFTER_MS && age < REMIND_WINDOW_END_MS;
}

/** 起算點滿 8 天 → 自動取消 */
export function isExpired(order: UnpaidOrderClock, now: Date): boolean {
  return ageMs(order, now) >= EXPIRE_AFTER_DAYS * DAY_MS;
}
