import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { verifyPayPalWebhook, processPayPalCapture } from "@/lib/paypal";
import { sendAdminPaidAfterCancelAlert } from "@/lib/email";
import { isDeadOrderStatus } from "@/lib/order-payment-state";

export async function POST(req: NextRequest) {
  const body = await req.text();

  // Collect PayPal headers
  const headers: Record<string, string> = {};
  for (const key of [
    "paypal-auth-algo",
    "paypal-cert-url",
    "paypal-transmission-id",
    "paypal-transmission-sig",
    "paypal-transmission-time",
  ]) {
    headers[key] = req.headers.get(key) ?? "";
  }

  // Verify signature
  const verified = await verifyPayPalWebhook(headers, body);
  if (!verified) {
    console.error("PayPal webhook signature verification failed");
    return new Response("Invalid signature", { status: 401 });
  }

  const event = JSON.parse(body);
  const eventType = event.event_type as string;

  if (eventType === "CHECKOUT.ORDER.APPROVED" || eventType === "PAYMENT.CAPTURE.COMPLETED") {
    // Extract PayPal Order ID
    let paypalOrderId: string | null = null;

    if (eventType === "CHECKOUT.ORDER.APPROVED") {
      paypalOrderId = event.resource?.id;
    } else {
      // PAYMENT.CAPTURE.COMPLETED — find from supplementary_data or parent
      paypalOrderId = event.resource?.supplementary_data?.related_ids?.order_id ?? null;
    }

    if (!paypalOrderId) {
      console.error("PayPal webhook: cannot extract order ID from event", eventType);
      return new Response("OK", { status: 200 });
    }

    // Find DB order
    const { data: order } = await supabase
      .from("orders")
      .select("id, payment_status, order_status, paypal_order_id, total_amount, customer_name, customer_email")
      .eq("paypal_order_id", paypalOrderId)
      .single();

    if (!order) {
      console.error("PayPal webhook: order not found for PayPal Order ID:", paypalOrderId);
      return new Response("OK", { status: 200 });
    }

    // Idempotency: already paid
    if (order.payment_status === "paid") {
      return new Response("OK", { status: 200 });
    }

    // 訂單已取消（openspec: paid-after-cancel-guard）
    if (isDeadOrderStatus(order.order_status)) {
      // APPROVED：還沒請款，不請就不會扣到客人的錢——直接略過。
      // CAPTURE.COMPLETED：錢已經被請走了（只有本站會請款，代表請款後訂單才被取消，
      // 或請款流程中途失敗沒記到）。不能再呼叫 capture，如實記為 paid 並通知業主退款。
      if (eventType === "PAYMENT.CAPTURE.COMPLETED") {
        const { data: marked } = await supabase
          .from("orders")
          .update({ payment_status: "paid" })
          .eq("id", order.id)
          .eq("payment_status", "pending") // 重送的通知不會再寄第二封
          .select("id")
          .maybeSingle();
        if (marked) {
          console.error("PayPal 已請款但訂單已取消，需人工退款:", order.id);
          await sendAdminPaidAfterCancelAlert({
            kind:          "order",
            id:            order.id,
            provider:      "PayPal",
            amount:        order.total_amount,
            customerName:  order.customer_name,
            customerEmail: order.customer_email,
          }).catch(console.error);
        }
      }
      return new Response("OK", { status: 200 });
    }

    try {
      await processPayPalCapture(order.id, paypalOrderId);
    } catch (err) {
      console.error("PayPal webhook capture failed:", err);
    }
  }

  return new Response("OK", { status: 200 });
}
