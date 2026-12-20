import { createHash } from "crypto";
import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { convertRequestOnPayment } from "@/lib/experience-request-review";
import {
  sendOrderEmails, sendBookingEmails, sendAdminPaidAfterCancelAlert, sendAdminDuplicatePaymentAlert,
  type EmailOrderData, type BookingEmailData,
} from "@/lib/email";
import { isDeadOrderStatus } from "@/lib/order-payment-state";
import { decrementOrderItems } from "@/lib/order-bundles";
import { rateLimit, rateLimitReset } from "@/lib/rate-limit";
import { ECPAY_HASH_KEY, ECPAY_HASH_IV } from "@/lib/ecpay-env";

const HASH_KEY = ECPAY_HASH_KEY;
const HASH_IV = ECPAY_HASH_IV;

// ── 重新取號前的舊代碼（openspec: ecpay-retry-old-code）────────────────────────
// 會員中心「重新付款」與體驗預約每次結帳都會產生新的 MerchantTradeNo 並覆寫 ecpay_trade_no，
// 但客人手上（或印出來的）前一組超商代碼／ATM 帳號在綠界那邊仍然有效。拿它去繳，通知帶的是
// 舊編號，用 ecpay_trade_no 找不到。取號時在 CustomField1 帶了訂單／預約 id（納入 CheckMacValue，
// 上面驗過章就不可能是偽造的），這裡用它找回那一筆。

const DUPLICATE_ALERT_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;

const ok = () => new Response("1|OK", { headers: { "Content-Type": "text/plain" } });
// 非 1|OK：綠界會隔 5～15 分鐘重送（當天最多四次）。只用在「這次沒處理完、重送才救得回來」的情況
const retryLater = (reason: string) => new Response(`0|${reason}`, { headers: { "Content-Type": "text/plain" } });

/**
 * 兩組都繳了（重複付款）：通知業主退款。三道關：
 * 1. 重讀該筆：ecpay_trade_no 已經是這組＝同一筆通知併發的另一個請求剛把它入帳，不是重複付款。
 *    不擋的話會寄出「多收這組」，業主照做就是退掉唯一的一筆錢。已入帳編號也用重讀到的值。
 *    重讀失敗就判斷不了：不寄、請綠界重送（這時還沒寫入任何東西，重送是安全的）
 * 2. 去重：綠界重送同一筆通知時不能再寄。orders 沒有欄位可以記「這封寄過了」，加欄位要先跑
 *    migration，所以借用 rate_limits 的原子遞增：同一組交易編號一年最多一封。資料庫故障時
 *    rateLimit 會放行——多寄一封無害，漏寄才有害
 * 3. 寄信失敗：退回去重名額並回報失敗，讓呼叫端回非 1|OK、綠界重送時再寄一次
 *    （這筆多收的錢除了這封信沒有任何紀錄）
 * @returns null＝處理完畢；字串＝沒處理完，呼叫端以它回 retryLater
 */
async function alertDuplicatePayment(d: {
  table:         "orders" | "experience_bookings";
  id:            string;
  tradeNo:       string;
  amount:        number | null;
  customerName:  string;
  customerEmail: string;
}): Promise<string | null> {
  const { data: fresh, error: freshError } = await supabase
    .from(d.table).select("ecpay_trade_no").eq("id", d.id).maybeSingle();
  if (freshError) {
    console.error("重複付款判斷：重讀失敗，請綠界重送:", freshError);
    return "Lookup Error";
  }
  if (fresh?.ecpay_trade_no === d.tradeNo) return null;

  const key = `ecpay-duplicate-alert:${d.tradeNo}`;
  if (!(await rateLimit(key, 1, DUPLICATE_ALERT_WINDOW_MS))) return null;

  const kind = d.table === "orders" ? "order" : "booking";
  console.error(`綠界重複付款（${kind}），需人工退款:`, d.id, d.tradeNo);
  try {
    await sendAdminDuplicatePaymentAlert({
      kind,
      id:            d.id,
      tradeNo:       d.tradeNo,
      paidTradeNo:   fresh?.ecpay_trade_no ?? null,
      amount:        d.amount,
      customerName:  d.customerName,
      customerEmail: d.customerEmail,
    });
    return null;
  } catch (e) {
    console.error("重複付款警示寄送失敗，退回去重名額、請綠界重送:", e);
    await rateLimitReset(key);
    return "Alert Error";
  }
}


function phpUrlencode(input: string): string {
  const SAFE = /^[A-Za-z0-9\-_.]$/;
  let out = "";
  for (const char of input) {
    if (char === " ")         out += "+";
    else if (SAFE.test(char)) out += char;
    else                      out += encodeURIComponent(char);
  }
  return out;
}

function verifyCheckMacValue(params: Record<string, string>): boolean {
  const { CheckMacValue, ...rest } = params;
  if (!CheckMacValue) return false;

  const chain = Object.keys(rest)
    .sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1)
    .map(k => `${k}=${rest[k]}`)
    .join("&");
  const raw     = `HashKey=${HASH_KEY}&${chain}&HashIV=${HASH_IV}`;
  const encoded = phpUrlencode(raw).toLowerCase();
  const expected = createHash("sha256").update(encoded).digest("hex").toUpperCase();
  return expected === CheckMacValue;
}

// 綠界 server-side 付款通知（POST），必須回應 1|OK
export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const params: Record<string, string> = {};
  formData.forEach((value, key) => { params[key] = String(value); });

  // 驗證綠界簽章，防止偽造付款通知
  if (!verifyCheckMacValue(params)) {
    console.error("ECPay CheckMacValue 驗證失敗");
    return new Response("0|CheckMacValue Error", {
      headers: { "Content-Type": "text/plain" },
    });
  }

  const rtnCode = params["RtnCode"];
  const tradeNo = params["MerchantTradeNo"];
  // 取號時帶的訂單／預約 id；本修正上線前取的號沒有這個欄位（空字串）
  const recordId = params["CustomField1"] || null;
  // parseInt 而非 Number：Number("") 是 0，會把「金額不明」誤記成 0 元；NaN 才會落到 null
  const tradeAmtRaw = Number.parseInt(params["TradeAmt"] ?? "", 10);
  const tradeAmt = Number.isFinite(tradeAmtRaw) ? tradeAmtRaw : null;

  if (rtnCode === "1" && tradeNo) {

    // ── B 前綴：體驗預約付款 ─────────────────────────────────────────────────
    if (tradeNo.startsWith("B")) {
      // 找出這筆付款屬於哪一筆預約：先用交易編號；對不到就用 CustomField1（重新結帳前的舊代碼）。
      // 一併取場次日期：計算 participants_due_at（session_date - 5 天）要用
      const BOOKING_COLS = "id, ecpay_trade_no, booker_name, booker_email, session:experience_sessions(session_date)";
      const { data: byTradeNo, error: lookupError } = await supabase
        .from("experience_bookings")
        .select(BOOKING_COLS)
        .eq("ecpay_trade_no", tradeNo)
        .maybeSingle();
      const { data: byRecordId, error: fallbackError } = !lookupError && !byTradeNo && recordId
        ? await supabase.from("experience_bookings").select(BOOKING_COLS).eq("id", recordId).maybeSingle()
        : { data: null, error: null };
      // 查詢失敗不能當成「找不到」回 1|OK——那樣綠界不會再送，這筆付款就漏了
      if (lookupError || fallbackError) {
        console.error("綠界付款通知：查詢體驗預約失敗，請綠界重送:", lookupError ?? fallbackError);
        return retryLater("Lookup Error");
      }
      const target = byTradeNo ?? byRecordId;
      const isOldCode = !byTradeNo && !!byRecordId;

      if (!target) return ok();

      const rawDate = (target.session as { session_date?: string } | null)?.session_date;
      let participantsDueAt: string | null = null;
      if (rawDate) {
        const d = new Date(`${rawDate}T00:00:00`);
        d.setDate(d.getDate() - 5);
        participantsDueAt = d.toISOString();
      }

      // 冪等性：僅當預約仍為 pending_payment 時才確認，避免綠界重送通知導致重複寄信。
      // ecpay_trade_no 寫成實際入帳的這組：一般路徑是同值，舊代碼則改回它——
      // 之後這組的重送會走回「用交易編號找到」的路徑，不會被誤判成重複付款
      const { data: booking, error: bookingError } = await supabase
        .from("experience_bookings")
        .update({
          status:              "confirmed",
          paid_at:             new Date().toISOString(),
          ecpay_trade_no:      tradeNo,
          ...(participantsDueAt ? { participants_due_at: participantsDueAt } : {}),
        })
        .eq("id", target.id)
        .eq("status", "pending_payment")
        .select("*, session:experience_sessions(session_date, start_time, experience_types(name))")
        .maybeSingle();

      // 寫入失敗：回 1|OK 綠界就不再送，這筆付款從此沒有紀錄。這時本次請求還沒寫入任何東西，
      // 請綠界重送只會重跑同一段判斷（openspec: ecpay-small-gaps）
      if (bookingError) {
        console.error("更新體驗預約付款狀態失敗，請綠界重送:", bookingError);
        return retryLater("Update Error");
      }
      if (booking) {
        // booking 非 null 代表本次確實由 pending_payment → confirmed，才寄信（重放時 booking 為 null，跳過）
        const base = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";
        const emailData: BookingEmailData = {
          bookingId:           booking.id,
          bookerName:          booking.booker_name,
          bookerEmail:         booking.booker_email,
          experienceName:      booking.session?.experience_types?.name ?? "茶藝體驗",
          sessionDate:         booking.session?.session_date,
          startTime:           booking.session?.start_time,
          participantCount:    booking.participant_count,
          totalPrice:          booking.total_price,
          participantsFillUrl: `${base}/account/bookings/${booking.id}/participants`,
        };
        await sendBookingEmails(emailData);

        // 若這筆預約來自客製開課請求：請求轉 converted，非包場的場次轉公開
        // 開放併團。整支包在自己的 try/catch 內，**不會影響下面的 1|OK**
        await convertRequestOnPayment(booking.session_id, booking.id);
      } else {
        // 沒有從 pending_payment 轉成 confirmed：可能是重送（已 confirmed），
        // 也可能是預約已經被取消之後客人才去繳費——例如 expire-pending-bookings 24 小時就自動取消，
        // 但超商代碼可以過好幾天才繳。後者以前會整筆漏掉：錢進了綠界，系統沒有任何紀錄。
        // 現在把它轉成待退款，接上既有的待退款提醒，並立刻通知業主（openspec: paid-after-cancel-guard）。
        // 條件含 paid_at 為空：付款後才取消的預約本來就有 paid_at，重送的通知也不會再寄第二封。
        const { data: lateBooking, error: lateError } = await supabase
          .from("experience_bookings")
          .update({
            paid_at:        new Date().toISOString(),
            refund_status:  "pending",
            refund_amount:  tradeAmt, // null＝全額
            ecpay_trade_no: tradeNo,  // 同上：記下實際入帳的這組
          })
          .eq("id", target.id)
          .eq("status", "cancelled")
          .is("paid_at", null)
          .select("id, booker_name, booker_email")
          .maybeSingle();

        // 寫入失敗不能當成「沒命中」：舊代碼會因此掉進下面的重複付款警示，寄出一封內容錯誤的信
        if (lateError) {
          console.error("已取消預約轉待退款失敗，請綠界重送:", lateError);
          return retryLater("Update Error");
        }

        if (lateBooking) {
          console.error("綠界付款完成時預約已取消，需人工退款:", lateBooking.id);
          await sendAdminPaidAfterCancelAlert({
            kind:          "booking",
            id:            lateBooking.id,
            provider:      "綠界",
            amount:        tradeAmt,
            customerName:  lateBooking.booker_name,
            customerEmail: lateBooking.booker_email,
          }).catch(console.error);
        } else if (isOldCode) {
          // 舊代碼、而預約已經用另一組付過（已確認／已完成／付款後才取消）：兩組都繳了
          const retry = await alertDuplicatePayment({
            table:         "experience_bookings",
            id:            target.id,
            tradeNo,
            amount:        tradeAmt,
            customerName:  target.booker_name,
            customerEmail: target.booker_email,
          });
          if (retry) return retryLater(retry);
        }
      }

      return new Response("1|OK", { headers: { "Content-Type": "text/plain" } });
    }

    // ── T 前綴：一般商品訂單付款 ─────────────────────────────────────────────
    // 冪等性：僅當訂單仍為 pending 時才標記 paid，避免綠界重送通知導致重複扣庫存/寄信
    let { data: order, error } = await supabase
      .from("orders")
      .update({ payment_status: "paid" })
      .eq("ecpay_trade_no", tradeNo)
      .eq("payment_status", "pending")
      .select("*")
      .maybeSingle();

    // 交易編號對不到待付款的訂單：可能是客人在會員中心重新付款前取的舊代碼
    if (!error && !order && recordId) {
      const { data: owner, error: ownerError } = await supabase
        .from("orders")
        .select("id, ecpay_trade_no, customer_name, customer_email")
        .eq("id", recordId)
        .maybeSingle();
      // 查詢失敗不能當成「找不到」回 1|OK——那樣綠界不會再送，這筆付款就漏了
      if (ownerError) {
        console.error("綠界付款通知：用 CustomField1 查訂單失敗，請綠界重送:", ownerError);
        return retryLater("Lookup Error");
      }

      // 編號相同＝已入帳那組的重送，什麼都不做（與一般路徑相同）
      if (owner && owner.ecpay_trade_no !== tradeNo) {
        // 仍待付款 → 照首次付款處理（下面既有流程，含已取消的處理）。
        // ecpay_trade_no 改成實際入帳的這組：後台顯示的編號對得上綠界後台，
        // 這組的重送也會走回上面的一般路徑被當成重送，不會被誤判成重複付款
        ({ data: order, error } = await supabase
          .from("orders")
          .update({ payment_status: "paid", ecpay_trade_no: tradeNo })
          .eq("id", owner.id)
          .eq("payment_status", "pending")
          .select("*")
          .maybeSingle());

        // 已不是待付款：先前已用另一組付過，兩組都繳了
        if (!error && !order) {
          const retry = await alertDuplicatePayment({
            table:         "orders",
            id:            owner.id,
            tradeNo,
            amount:        tradeAmt,
            customerName:  owner.customer_name,
            customerEmail: owner.customer_email,
          });
          if (retry) return retryLater(retry);
        }
      }
    }

    // 標記已付款（以交易編號，或上面以 CustomField1 備援）寫入失敗：同體驗預約，請綠界重送
    if (error) {
      console.error("更新訂單付款狀態失敗，請綠界重送:", error);
      return retryLater("Update Error");
    }
    if (order) {
      // order 非 null 代表本次確實由 pending → paid，才扣庫存與寄信（重放時 order 為 null，跳過）
      // 訂單已取消（openspec: paid-after-cancel-guard）：錢已經進來、擋不下來。
      // 上面已如實記為 paid（重送的通知因此不會再進到這裡），但不扣庫存、不寄確認信，改通知業主退款。
      if (isDeadOrderStatus(order.order_status)) {
        console.error("綠界付款完成時訂單已取消，需人工退款:", order.id);
        await sendAdminPaidAfterCancelAlert({
          kind:          "order",
          id:            order.id,
          provider:      "綠界",
          amount:        order.total_amount,
          customerName:  order.customer_name,
          customerEmail: order.customer_email,
        }).catch(console.error);
        return new Response("1|OK", { headers: { "Content-Type": "text/plain" } });
      }

      // 扣除庫存（線上付款，付款成功後才扣，原子性防超賣）
      const orderItems = order.items as { productId: number; quantity: number; spec: string }[];
      // 組合走 decrement_bundle_stock（單一交易），單品走 decrement_stock
      const stockFailed = !(await decrementOrderItems(orderItems));
      if (stockFailed) {
        // 付款已成功但庫存不足（極端競態），標記訂單需人工處理
        await supabase
          .from("orders")
          .update({ order_status: "stock_issue" })
          .eq("id", order.id);
        console.error("ECPay 付款成功但庫存扣減失敗，訂單需人工處理:", order.id);
      }

      // 寄送訂單確認信
      const emailData: EmailOrderData = {
        orderId:         order.id,
        customerName:    order.customer_name,
        customerEmail:   order.customer_email,
        paymentMethod:   order.payment_method,
        shippingAddress: order.shipping_address,
        items:           order.items,
        shippingFee:     order.shipping_fee,
        totalAmount:     order.total_amount,
        note:            order.note ?? undefined,
      };
      await sendOrderEmails(emailData);
    }
  }

  return new Response("1|OK", {
    headers: { "Content-Type": "text/plain" },
  });
}
