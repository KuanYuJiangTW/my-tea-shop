import { supabase } from "@/lib/supabase";
import { sendOrderEmails, sendAdminPaidAfterCancelAlert, type EmailOrderData } from "@/lib/email";
import { decrementOrderItems } from "@/lib/order-bundles";
import { isDeadOrderStatus, OrderCancelledError } from "@/lib/order-payment-state";

// ─── PayPal 環境設定 ────────────────────────────────────────────────────────

const PAYPAL_BASE_URL =
  process.env.PAYPAL_MODE === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";

// ─── Access Token 快取 ──────────────────────────────────────────────────────

let cachedToken: string | null = null;
let tokenExpiresAt = 0;

export async function getPayPalAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiresAt) return cachedToken;

  const clientId = process.env.PAYPAL_CLIENT_ID!;
  const secret = process.env.PAYPAL_CLIENT_SECRET!;

  const res = await fetch(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal auth failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + (data.expires_in - 60) * 1000; // 提前 60 秒過期
  return cachedToken!;
}

// ─── PayPal API 呼叫 ────────────────────────────────────────────────────────

export async function paypalFetch(path: string, options: RequestInit = {}) {
  const token = await getPayPalAccessToken();
  const res = await fetch(`${PAYPAL_BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  return res;
}

// ─── 建立 PayPal Order ──────────────────────────────────────────────────────

interface PayPalShippingAddress {
  fullName: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
}

export async function createPayPalOrder(
  totalAmount: number,
  orderId: string,
  returnUrl: string,
  cancelUrl: string,
  shippingAddress?: PayPalShippingAddress,
): Promise<{ paypalOrderId: string; approveUrl: string }> {
  const purchaseUnit: Record<string, unknown> = {
    reference_id: orderId,
    amount: {
      currency_code: "TWD",
      value: totalAmount.toString(),
    },
  };

  if (shippingAddress) {
    purchaseUnit.shipping = {
      name: { full_name: shippingAddress.fullName },
      address: {
        address_line_1: shippingAddress.addressLine1,
        ...(shippingAddress.addressLine2 ? { address_line_2: shippingAddress.addressLine2 } : {}),
        admin_area_2: shippingAddress.city,
        admin_area_1: shippingAddress.state,
        postal_code: shippingAddress.postalCode,
        country_code: shippingAddress.countryCode,
      },
    };
  }

  const res = await paypalFetch("/v2/checkout/orders", {
    method: "POST",
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [purchaseUnit],
      payment_source: {
        paypal: {
          experience_context: {
            return_url: returnUrl,
            cancel_url: cancelUrl,
            user_action: "PAY_NOW",
            // **一定要明寫**。預設值是 GET_FROM_FILE，那會讓 PayPal 忽略上面
            // purchase_unit.shipping 傳過去的地址，改叫客人在 PayPal 端自己挑一個。
            // 兩個後果：多一個結帳步驟（國際客人的流失點），以及客人在 PayPal 選的
            // 地址與我們實際據以出貨的 orders.shipping_address 可能不一致。
            //
            // 國內單則是 NO_SHIPPING——地址在本站結帳頁就收好了，沒有理由讓 PayPal
            // 再問一次。
            shipping_preference: shippingAddress ? "SET_PROVIDED_ADDRESS" : "NO_SHIPPING",
          },
        },
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal create order failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  const approveLink = data.links?.find(
    (l: { rel: string; href: string }) => l.rel === "payer-action",
  );

  if (!approveLink) {
    throw new Error("PayPal approve URL not found in response");
  }

  return { paypalOrderId: data.id, approveUrl: approveLink.href };
}

// ─── Capture PayPal Order ───────────────────────────────────────────────────

export async function capturePayPalOrder(paypalOrderId: string) {
  const res = await paypalFetch(`/v2/checkout/orders/${paypalOrderId}/capture`, {
    method: "POST",
  });

  if (!res.ok) {
    const text = await res.text();
    // 競態：已被另一方 capture（Result 頁 vs Webhook），視為成功
    if (res.status === 422 && text.includes("ORDER_ALREADY_CAPTURED")) {
      return { status: "COMPLETED", alreadyCaptured: true };
    }
    throw new Error(`PayPal capture failed: ${res.status} ${text}`);
  }

  return await res.json();
}

// ─── Webhook 簽章驗證 ───────────────────────────────────────────────────────

export async function verifyPayPalWebhook(
  headers: Record<string, string>,
  body: string,
): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) return false;

  const res = await paypalFetch("/v1/notifications/verify-webhook-signature", {
    method: "POST",
    body: JSON.stringify({
      auth_algo: headers["paypal-auth-algo"],
      cert_url: headers["paypal-cert-url"],
      transmission_id: headers["paypal-transmission-id"],
      transmission_sig: headers["paypal-transmission-sig"],
      transmission_time: headers["paypal-transmission-time"],
      webhook_id: webhookId,
      webhook_event: JSON.parse(body),
    }),
  });

  if (!res.ok) return false;
  const data = await res.json();
  return data.verification_status === "SUCCESS";
}

// ─── 共用 Capture 處理函式（冪等） ──────────────────────────────────────────

export async function processPayPalCapture(
  dbOrderId: string,
  paypalOrderId: string,
): Promise<{ success: boolean; alreadyProcessed?: boolean; paidAfterCancel?: boolean }> {
  // 1. 檢查訂單狀態（冪等：已 paid 直接回傳成功）
  const { data: order, error: fetchErr } = await supabase
    .from("orders")
    .select("id, payment_status, order_status, items, customer_name, customer_email, shipping_address, shipping_fee, total_amount, note")
    .eq("id", dbOrderId)
    .single();

  if (fetchErr || !order) {
    throw new Error(`Order not found: ${dbOrderId}`);
  }

  if (order.payment_status === "paid") {
    // 已付款但訂單已取消＝先前已經走過下面的 paid-after-cancel（警示信寄過了，不再寄）
    if (isDeadOrderStatus(order.order_status)) return { success: false, paidAfterCancel: true };
    return { success: true, alreadyProcessed: true };
  }

  // 已取消的訂單不請款（openspec: paid-after-cancel-guard）。
  // 客人在本站按了取消，但 PayPal 付款視窗還開著、回頭按了付款——這時若照常 capture，
  // 錢會被扣走，訂單卻是已取消、點數與折價券也已經退回。在 capture 之前丟出，客人就不會被扣款。
  if (isDeadOrderStatus(order.order_status)) {
    throw new OrderCancelledError(dbOrderId);
  }

  // 2. Capture PayPal Order
  const captureData = await capturePayPalOrder(paypalOrderId);
  const captureStatus = captureData.status;

  if (captureStatus !== "COMPLETED") {
    throw new Error(`PayPal capture status: ${captureStatus}`);
  }

  // 3. 更新訂單狀態（用 payment_status = "pending" 條件確保冪等）
  const { data: updated, error: updateErr } = await supabase
    .from("orders")
    .update({ payment_status: "paid" })
    .eq("id", dbOrderId)
    .eq("payment_status", "pending")
    .select("*")
    .single();

  if (updateErr || !updated) {
    // 可能是競態已被另一方處理
    return { success: true, alreadyProcessed: true };
  }

  // 請款前檢查過還沒取消，請款完成時卻已經取消（兩者相隔不到一秒的競態）。
  // 錢已經進來，退不回去：如實記為 paid，但不扣庫存、不寄確認信，改通知業主處理退款。
  if (isDeadOrderStatus(updated.order_status)) {
    console.error("PayPal 請款完成時訂單已取消，需人工退款:", dbOrderId);
    await sendAdminPaidAfterCancelAlert({
      kind:          "order",
      id:            updated.id,
      provider:      "PayPal",
      amount:        updated.total_amount,
      customerName:  updated.customer_name,
      customerEmail: updated.customer_email,
    }).catch(console.error);
    return { success: false, paidAfterCancel: true };
  }

  // 4. 扣庫存（原子性）
  const orderItems = updated.items as { productId: number; quantity: number; spec: string }[];
  // 組合走 decrement_bundle_stock（單一交易），單品走 decrement_stock
      const stockFailed = !(await decrementOrderItems(orderItems));
  if (stockFailed) {
    await supabase.from("orders").update({ order_status: "stock_issue" }).eq("id", dbOrderId);
    console.error("PayPal capture succeeded but stock deduction failed, order needs manual review:", dbOrderId);
  }

  // 5. 寄送訂單確認信
  const emailData: EmailOrderData = {
    orderId: updated.id,
    customerName: updated.customer_name,
    customerEmail: updated.customer_email,
    paymentMethod: "paypal",
    shippingAddress: updated.shipping_address,
    items: updated.items,
    shippingFee: updated.shipping_fee,
    totalAmount: updated.total_amount,
    note: updated.note ?? undefined,
  };
  await sendOrderEmails(emailData);

  return { success: true };
}
