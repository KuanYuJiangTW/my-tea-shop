import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { supabase } from "@/lib/supabase";
import { processPayPalCapture } from "@/lib/paypal";
import { OrderCancelledError, PAID_AFTER_CANCEL_CODE, isDeadOrderStatus } from "@/lib/order-payment-state";
import { getClientIp, rateLimit } from "@/lib/rate-limit";

const RL_KEY = (ip: string) => `paypal-capture:${ip}`;

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!(await rateLimit(RL_KEY(ip), 20, 60_000))) {
    return NextResponse.json({ error: "請求過於頻繁，請稍後再試。" }, { status: 429 });
  }

  // Auth
  const authClient = await createSupabaseServerClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please log in first" }, { status: 401 });

  const body = await req.json();
  const paypalOrderId = body.paypalOrderId as string;
  if (!paypalOrderId) {
    return NextResponse.json({ error: "Missing paypalOrderId" }, { status: 400 });
  }

  // Find order by paypal_order_id and verify ownership
  const { data: order, error } = await supabase
    .from("orders")
    .select("id, user_id, payment_status, order_status, paypal_order_id")
    .eq("paypal_order_id", paypalOrderId)
    .single();

  if (error || !order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  if (order.user_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Already paid — idempotent
  if (order.payment_status === "paid") {
    // 已付款但訂單已取消＝先前已經走過 paid-after-cancel（業主已收到警示信）。
    // 客人重新整理結果頁時會再打一次這支，不能讓他看到「付款成功」
    if (isDeadOrderStatus(order.order_status)) {
      return NextResponse.json(
        { error: "Payment received for a cancelled order", code: PAID_AFTER_CANCEL_CODE },
        { status: 409 },
      );
    }
    return NextResponse.json({ success: true, dbOrderId: order.id });
  }

  try {
    const result = await processPayPalCapture(order.id, paypalOrderId);
    if (result.paidAfterCancel) {
      // 錢已收到但訂單已取消（業主已收到警示信）。結果頁依 code 顯示「我們會聯絡您退款」
      return NextResponse.json(
        { error: "Payment received for a cancelled order", code: PAID_AFTER_CANCEL_CODE },
        { status: 409 },
      );
    }
    return NextResponse.json({ success: true, dbOrderId: order.id, alreadyProcessed: result.alreadyProcessed });
  } catch (err) {
    if (err instanceof OrderCancelledError) {
      // 沒有請款，客人沒被扣錢。結果頁依 code 顯示「訂單已取消，PayPal 沒有扣款」
      return NextResponse.json(
        { error: "This order has been cancelled. PayPal was not charged.", code: err.code },
        { status: 409 },
      );
    }
    console.error("PayPal capture failed:", err);
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
