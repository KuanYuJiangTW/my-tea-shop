import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { refundOrderPoints } from "@/lib/points";
import { sendOrderPaymentReminderEmail, sendOrderAutoCancelledEmail } from "@/lib/email";
import { isExpired, isInReminderWindow } from "@/lib/unpaid-order-expiry";

// Vercel Cron：每天 02:45 UTC（台灣 10:45）執行（openspec: unpaid-order-expiry）
//
// 線上付款（綠界 online、PayPal）的訂單客人放棄付款後，會永遠停在 pending／new：
// 下單時預扣的點數與折價券卡著，後台也一直掛著待付款。這支 cron 做兩件事：
//   1. 起算點滿 24 小時、未滿 48 小時 → 寄付款提醒（每筆只會落在某一天的時間窗裡）
//   2. 起算點滿 8 天 → 自動取消、退回折價券與點數、寄取消通知
// 起算點與 8 天的由來見 src/lib/unpaid-order-expiry.ts。
//
// 庫存不回補：線上付款是付款成功才扣庫存，未付款的訂單從沒扣過
// （與客人自助取消、後台取消共用的 shouldRestoreStockOnCancel 判準，對 pending 的線上單恆為 false）。
// 取消之後才進來的錢，由各金流回傳路徑的 paid-after-cancel-guard 記錄並通知業主退款。

type UnpaidOrder = {
  id:               string;
  user_id:          string | null;
  created_at:       string;
  ecpay_trade_no:   string | null;
  payment_method:   "online" | "paypal";
  coupon_id:        string | null;
  points_used:      number | null;
  total_amount:     number;
  customer_name:    string;
  customer_email:   string;
  shipping_address: { type?: string } | null;
};

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("orders")
    .select("id, user_id, created_at, ecpay_trade_no, payment_method, coupon_id, points_used, total_amount, customer_name, customer_email, shipping_address")
    .in("payment_method", ["online", "paypal"])
    .eq("payment_status", "pending")
    .eq("order_status", "new");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const now = new Date();
  const results = { reminded: 0, cancelled: 0, pointsRefunded: 0, errors: 0 };

  for (const order of (data ?? []) as UnpaidOrder[]) {
    const emailBase = {
      orderId:       order.id,
      customerName:  order.customer_name,
      customerEmail: order.customer_email,
      paymentMethod: order.payment_method,
      totalAmount:   order.total_amount,
      isEn:          order.shipping_address?.type === "international",
    };

    if (isExpired(order, now)) {
      // 併發保護：查詢之後若剛好付款完成或被取消，這裡影響 0 列就跳過
      const { data: cancelled, error: updateError } = await supabase
        .from("orders")
        .update({ order_status: "cancelled" })
        .eq("id", order.id)
        .eq("payment_status", "pending")
        .eq("order_status", "new")
        .select("id")
        .maybeSingle();

      if (updateError) {
        console.error(`[cron] 取消逾期未付款訂單 ${order.id} 失敗:`, updateError.message);
        results.errors++;
        continue;
      }
      if (!cancelled) continue;
      results.cancelled++;

      // 訂單已經取消，之後的排程不會再撈到它——退券退點若失敗不會自動重試，
      // 只能記錯誤讓人工補；取消信也就不能宣稱「已經退回」
      let releaseFailed = false;

      // 退回折價券：批次券靠 coupons.id、通用碼靠 coupon_usages.order_id（同客人自助取消）
      if (order.coupon_id) {
        const { error: couponError } = await supabase
          .from("coupons").update({ used_at: null, order_id: null }).eq("id", order.coupon_id);
        if (couponError) {
          console.error(`[cron] 退回折價券失敗 order ${order.id}:`, couponError.message);
          releaseFailed = true;
        }
      }
      const { error: usageError } = await supabase.from("coupon_usages").delete().eq("order_id", order.id);
      if (usageError) {
        console.error(`[cron] 刪除折價券使用紀錄失敗 order ${order.id}:`, usageError.message);
        releaseFailed = true;
      }

      // 退回點數。退還量以 point_transactions 為準（見 refundOrderPoints）
      if (order.user_id) {
        try {
          const refunded = await refundOrderPoints({
            userId:      order.user_id,
            orderId:     order.id,
            description: "逾期未付款取消退還點數",
          });
          if (refunded > 0) results.pointsRefunded++;
        } catch (err) {
          console.error(`[cron] 退點失敗 order ${order.id}:`, err);
          releaseFailed = true;
        }
      }
      if (releaseFailed) results.errors++;

      try {
        await sendOrderAutoCancelledEmail({
          ...emailBase,
          returnedPointsOrCoupon: !releaseFailed && (Boolean(order.coupon_id) || (order.points_used ?? 0) > 0),
        });
      } catch (err) {
        console.error(`[cron] 取消通知信寄送失敗 order ${order.id}:`, err);
        results.errors++;
      }
      continue;
    }

    if (isInReminderWindow(order, now)) {
      try {
        await sendOrderPaymentReminderEmail(emailBase);
        results.reminded++;
      } catch (err) {
        console.error(`[cron] 付款提醒信寄送失敗 order ${order.id}:`, err);
        results.errors++;
      }
    }
  }

  return NextResponse.json({ ok: true, ...results });
}
