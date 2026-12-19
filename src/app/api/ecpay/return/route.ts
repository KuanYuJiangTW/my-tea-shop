import { createHash } from "crypto";
import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { convertRequestOnPayment } from "@/lib/experience-request-review";
import { sendOrderEmails, sendBookingEmails, sendAdminPaidAfterCancelAlert, type EmailOrderData, type BookingEmailData } from "@/lib/email";
import { isDeadOrderStatus } from "@/lib/order-payment-state";
import { decrementOrderItems } from "@/lib/order-bundles";
import { ECPAY_HASH_KEY, ECPAY_HASH_IV } from "@/lib/ecpay-env";

const HASH_KEY = ECPAY_HASH_KEY;
const HASH_IV = ECPAY_HASH_IV;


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

  if (rtnCode === "1" && tradeNo) {

    // ── B 前綴：體驗預約付款 ─────────────────────────────────────────────────
    if (tradeNo.startsWith("B")) {
      // 計算 participants_due_at（session_date - 5 天）需先知道場次日期
      const { data: sessionInfo } = await supabase
        .from("experience_bookings")
        .select("session:experience_sessions(session_date)")
        .eq("ecpay_trade_no", tradeNo)
        .single();

      const rawDate = (sessionInfo?.session as { session_date?: string } | null)?.session_date;
      let participantsDueAt: string | null = null;
      if (rawDate) {
        const d = new Date(`${rawDate}T00:00:00`);
        d.setDate(d.getDate() - 5);
        participantsDueAt = d.toISOString();
      }

      // 冪等性：僅當預約仍為 pending_payment 時才確認，避免綠界重送通知導致重複寄信
      const { data: booking, error: bookingError } = await supabase
        .from("experience_bookings")
        .update({
          status:              "confirmed",
          paid_at:             new Date().toISOString(),
          ...(participantsDueAt ? { participants_due_at: participantsDueAt } : {}),
        })
        .eq("ecpay_trade_no", tradeNo)
        .eq("status", "pending_payment")
        .select("*, session:experience_sessions(session_date, start_time, experience_types(name))")
        .maybeSingle();

      if (bookingError) {
        console.error("更新體驗預約付款狀態失敗:", bookingError);
      } else if (booking) {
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
        // parseInt 而非 Number：Number("") 是 0，會把「金額不明」誤記成「退 0 元」；NaN 才會落到 null（＝全額）
        const tradeAmt = Number.parseInt(params["TradeAmt"] ?? "", 10);
        const { data: lateBooking } = await supabase
          .from("experience_bookings")
          .update({
            paid_at:       new Date().toISOString(),
            refund_status: "pending",
            refund_amount: Number.isFinite(tradeAmt) ? tradeAmt : null, // null＝全額
          })
          .eq("ecpay_trade_no", tradeNo)
          .eq("status", "cancelled")
          .is("paid_at", null)
          .select("id, booker_name, booker_email")
          .maybeSingle();

        if (lateBooking) {
          console.error("綠界付款完成時預約已取消，需人工退款:", lateBooking.id);
          await sendAdminPaidAfterCancelAlert({
            kind:          "booking",
            id:            lateBooking.id,
            provider:      "綠界",
            amount:        Number.isFinite(tradeAmt) ? tradeAmt : null,
            customerName:  lateBooking.booker_name,
            customerEmail: lateBooking.booker_email,
          }).catch(console.error);
        }
      }

      return new Response("1|OK", { headers: { "Content-Type": "text/plain" } });
    }

    // ── T 前綴：一般商品訂單付款 ─────────────────────────────────────────────
    // 冪等性：僅當訂單仍為 pending 時才標記 paid，避免綠界重送通知導致重複扣庫存/寄信
    const { data: order, error } = await supabase
      .from("orders")
      .update({ payment_status: "paid" })
      .eq("ecpay_trade_no", tradeNo)
      .eq("payment_status", "pending")
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("更新訂單付款狀態失敗:", error);
    } else if (order) {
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
