import { NextRequest } from "next/server";
import Stripe from "stripe";
import { supabase } from "@/lib/supabase";
import { sendOrderEmails, sendAdminPaidAfterCancelAlert, type EmailOrderData } from "@/lib/email";
import { isDeadOrderStatus } from "@/lib/order-payment-state";
import { decrementOrderItems } from "@/lib/order-bundles";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET!;

export async function POST(req: NextRequest) {
  const body = await req.text();
  const sig  = req.headers.get("stripe-signature");

  if (!sig || !WEBHOOK_SECRET) {
    return new Response("Missing signature or webhook secret", { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, WEBHOOK_SECRET);
  } catch (err) {
    console.error("Stripe webhook signature verification failed:", err);
    return new Response("Invalid signature", { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;

    if (session.payment_status !== "paid") {
      return new Response("OK", { status: 200 });
    }

    const orderId = session.metadata?.orderId;
    const tradeNo = session.metadata?.tradeNo;

    if (!orderId || !tradeNo) {
      console.error("Stripe webhook: missing metadata", session.id);
      return new Response("OK", { status: 200 });
    }

    // Update order payment status
    const { data: order, error } = await supabase
      .from("orders")
      .update({ payment_status: "paid" })
      .eq("id", orderId)
      .eq("payment_status", "pending")
      .select("*")
      .single();

    if (error) {
      console.error("Failed to update order payment status:", error);
      return new Response("OK", { status: 200 });
    }

    if (order) {
      // 訂單已取消（openspec: paid-after-cancel-guard）：錢已經進來、擋不下來。
      // 上面已如實記為 paid（重送的通知因此不會再進到這裡），但不扣庫存、不寄確認信，改通知業主退款。
      if (isDeadOrderStatus(order.order_status)) {
        console.error("Stripe 付款完成時訂單已取消，需人工退款:", order.id);
        await sendAdminPaidAfterCancelAlert({
          kind:          "order",
          id:            order.id,
          provider:      "Stripe",
          amount:        order.total_amount,
          customerName:  order.customer_name,
          customerEmail: order.customer_email,
        }).catch(console.error);
        return new Response("OK", { status: 200 });
      }

      // Deduct stock (atomic)
      const orderItems = order.items as { productId: number; quantity: number; spec: string }[];
      // 組合走 decrement_bundle_stock（單一交易），單品走 decrement_stock
      const stockFailed = !(await decrementOrderItems(orderItems));
      if (stockFailed) {
        await supabase
          .from("orders")
          .update({ order_status: "stock_issue" })
          .eq("id", order.id);
        console.error("Stripe payment succeeded but stock deduction failed, order needs manual review:", order.id);
      }

      // Send order confirmation email
      const emailData: EmailOrderData = {
        orderId:         order.id,
        customerName:    order.customer_name,
        customerEmail:   order.customer_email,
        paymentMethod:   "online",
        shippingAddress: order.shipping_address,
        items:           order.items,
        shippingFee:     order.shipping_fee,
        totalAmount:     order.total_amount,
        note:            order.note ?? undefined,
      };
      await sendOrderEmails(emailData);
    }
  }

  return new Response("OK", { status: 200 });
}
