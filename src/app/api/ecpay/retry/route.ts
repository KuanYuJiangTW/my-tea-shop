import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { supabase } from "@/lib/supabase";
import { ECPAY_CHECKOUT_URL , ECPAY_MERCHANT_ID, ECPAY_HASH_KEY, ECPAY_HASH_IV, ecpayCallbackBase } from "@/lib/ecpay-env";

const MERCHANT = ECPAY_MERCHANT_ID;
const HASH_KEY = ECPAY_HASH_KEY;
const HASH_IV = ECPAY_HASH_IV;

const ECPAY_URL = ECPAY_CHECKOUT_URL;

function phpUrlencode(input: string): string {
  const SAFE = /^[A-Za-z0-9\-_.]$/;
  let out = "";
  for (const char of input) {
    if (char === " ")        out += "+";
    else if (SAFE.test(char)) out += char;
    else                      out += encodeURIComponent(char);
  }
  return out;
}

function buildCheckMacValue(params: Record<string, string>): string {
  const chain = Object.keys(params)
    .sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1)
    .map(k => `${k}=${params[k]}`)
    .join("&");
  const raw     = `HashKey=${HASH_KEY}&${chain}&HashIV=${HASH_IV}`;
  const encoded = phpUrlencode(raw).toLowerCase();
  return createHash("sha256").update(encoded).digest("hex").toUpperCase();
}

export async function POST(req: NextRequest) {
  // Auth
  const authClient = await createSupabaseServerClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const body = await req.json();
  const orderId = body.orderId as string;
  if (!orderId) {
    return NextResponse.json({ error: "Missing orderId" }, { status: 400 });
  }

  // Find order and verify ownership
  const { data: order, error } = await supabase
    .from("orders")
    .select("id, user_id, payment_status, order_status, payment_method, total_amount, items")
    .eq("id", orderId)
    .single();

  if (error || !order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  if (order.user_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (order.payment_status === "paid") {
    return NextResponse.json({ error: "訂單已完成付款" }, { status: 400 });
  }

  if (order.order_status === "cancelled" || order.order_status === "failed") {
    return NextResponse.json({ error: "此訂單無法重新付款" }, { status: 400 });
  }

  if (order.payment_method !== "online") {
    return NextResponse.json({ error: "此訂單不是線上付款" }, { status: 400 });
  }

  // Generate new trade number
  const pad  = (n: number) => String(n).padStart(2, "0");
  const now  = new Date();
  const date = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())} ` +
               `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  const tradeNo = `T${Date.now()}`.slice(0, 20);
  const orderItems = order.items as { name: string; quantity: number }[];
  const itemName = orderItems.map(i => `${i.name} x${i.quantity}`).join("#").slice(0, 200);

  // Update trade number on the order
  // 照舊覆寫：unpaid-order-expiry 靠它知道最後一次取號時間。舊代碼仍可能被繳，
  // 所以下面的參數帶 CustomField1＝訂單 id，付款通知對不到編號時用它找回（openspec: ecpay-retry-old-code）。
  // 條件式覆寫：上面讀到「未付款」之後，舊代碼的付款通知可能剛好先到、把訂單入帳並記下那組編號；
  // 這時再蓋成新編號，之後的重送會被誤判成重複付款，客人還會拿到一組不該繳的新代碼
  const { data: claimed, error: claimError } = await supabase
    .from("orders")
    .update({ ecpay_trade_no: tradeNo })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .select("id")
    .maybeSingle();
  if (claimError) {
    return NextResponse.json({ error: "重新付款失敗，請稍後再試" }, { status: 500 });
  }
  if (!claimed) {
    return NextResponse.json({ error: "訂單已完成付款" }, { status: 400 });
  }

  // 與下單、體驗結帳同一套（正式站用 NEXT_PUBLIC_BASE_URL，測試模式用請求實際的網域）。
  // 以前用 Origin header：它由用戶端決定，帶錯時綠界會把付款通知送到別的網域（openspec: ecpay-small-gaps）
  const base = ecpayCallbackBase(req);

  const params: Record<string, string> = {
    ChoosePayment:     "ALL",
    CustomField1:      order.id,
    EncryptType:       "1",
    ItemName:          itemName,
    MerchantID:        MERCHANT,
    MerchantTradeDate: date,
    MerchantTradeNo:   tradeNo,
    OrderResultURL:    `${base}/api/ecpay/result`,
    PaymentType:       "aio",
    ReturnURL:         `${base}/api/ecpay/return`,
    TotalAmount:       String(Math.round(order.total_amount)),
    TradeDesc:         "WuJueTea",
  };

  params.CheckMacValue = buildCheckMacValue(params);

  return NextResponse.json({ ecpayUrl: ECPAY_URL, params });
}
