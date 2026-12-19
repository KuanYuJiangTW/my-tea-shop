/**
 * 已取消的訂單／預約不得照常收款，收到了要如實記錄並通知業主（openspec: paid-after-cancel-guard）。
 *
 * 2026-12-19 查出的兩個洞：
 * 1. 四條收款路徑（PayPal capture、PayPal webhook、綠界回傳、Stripe webhook）都只看
 *    payment_status，不看 order_status。客人在本站取消後回 PayPal 視窗按付款、或過幾天才去
 *    超商繳費，錢照收、庫存照扣、確認信照寄——訂單卻是已取消，點數折價券也退回去了。
 *    預約更糟：綠界回傳只認 pending_payment，已取消的預約收到錢會整筆漏掉，系統毫無紀錄。
 * 2. 後台取消的回補庫存條件寫 payment_method !== "ecpay"，但 enum 裡沒有 "ecpay"
 *    （綠界記為 online），條件恆為真：取消從沒付款、從沒扣庫存的線上單也照樣回補 → 庫存虛增。
 *    而且整段包在會員判斷裡，訪客貨到付款單取消時反而沒回補。
 *
 * 這裡用記憶體假資料庫跑真的路由與真的 processPayPalCapture——條件式更新
 * （.eq("payment_status","pending") 之類）會真的過濾，「只通知一次」才驗得出來。
 */
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_fake";

  type Row = Record<string, unknown>;
  type Err = { code: string; message: string } | null;
  type Result<T> = { data: T; error: Err; count?: number };

  const state = {
    tables: {} as Record<string, Row[]>,
    rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
    user: { id: "user-1" } as { id: string } | null,
  };

  // 只實作路由用得到的 PostgREST 子集合：select / update / delete + eq / is + single / maybeSingle / await
  function from(table: string) {
    const rows = (state.tables[table] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "update" | "delete" = "select";
    let patch: Row = {};
    const run = (): Row[] => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (op === "delete") hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      return hit.map((r) => ({ ...r }));
    };
    const q = {
      select: () => q,
      update: (p: Row) => { op = "update"; patch = p; return q; },
      delete: () => { op = "delete"; return q; },
      eq: (col: string, v: unknown) => { filters.push((r) => r[col] === v); return q; },
      is: (col: string, v: unknown) => { filters.push((r) => (r[col] ?? null) === v); return q; },
      single: async (): Promise<Result<Row | null>> => {
        const hit = run();
        return hit.length === 1
          ? { data: hit[0], error: null }
          : { data: null, error: { code: "PGRST116", message: `expected 1 row, got ${hit.length}` } };
      },
      maybeSingle: async (): Promise<Result<Row | null>> => ({ data: run()[0] ?? null, error: null }),
      then<A = Result<Row[]>, B = never>(
        onOk?: ((v: Result<Row[]>) => A | PromiseLike<A>) | null,
        onErr?: ((e: unknown) => B | PromiseLike<B>) | null,
      ): Promise<A | B> {
        return Promise.resolve()
          .then((): Result<Row[]> => { const hit = run(); return { data: hit, error: null, count: hit.length }; })
          .then(onOk, onErr);
      },
    };
    return q;
  }

  const client = {
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args });
      return { data: true, error: null };
    },
  };

  return {
    state,
    client,
    alert:         vi.fn(),
    orderEmails:   vi.fn(),
    bookingEmails: vi.fn(),
    refundPoints:  vi.fn(),
    decrement:     vi.fn(),
    convert:       vi.fn(),
    fetch:         vi.fn(),
  };
});

vi.mock("@/lib/supabase", () => ({ supabase: h.client }));
vi.mock("@/lib/supabase-server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.state.user } }) },
  }),
}));
vi.mock("@/lib/email", () => ({
  sendAdminPaidAfterCancelAlert: h.alert,
  sendOrderEmails:               h.orderEmails,
  sendBookingEmails:             h.bookingEmails,
  sendShippingEmail:             vi.fn(),
}));
vi.mock("@/lib/points", () => ({ issuePoints: vi.fn(), refundOrderPoints: h.refundPoints }));
vi.mock("@/lib/order-bundles", () => ({
  decrementOrderItems: h.decrement,
  isBundleOrderItem:   () => false,
  restoreBundleStock:  vi.fn(),
}));
vi.mock("@/lib/admin-auth-guard", () => ({ withAdminAuth: (handler: unknown) => handler }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => true, getClientIp: () => "127.0.0.1" }));
vi.mock("@/lib/experience-request-review", () => ({ convertRequestOnPayment: h.convert }));
vi.mock("@/lib/ecpay-env", () => ({ ECPAY_HASH_KEY: "testHashKey12345", ECPAY_HASH_IV: "testHashIv123456" }));
// 驗章換掉（那是打 PayPal 的網路呼叫）；processPayPalCapture 用真的，PayPal API 由 fetch stub 回應
vi.mock("@/lib/paypal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/paypal")>()),
  verifyPayPalWebhook: async () => true,
}));
vi.mock("stripe", () => ({
  default: class {
    webhooks = { constructEvent: (body: string) => JSON.parse(body) };
  },
}));

import { POST as paypalCapture } from "@/app/api/paypal/capture/route";
import { POST as paypalWebhook } from "@/app/api/paypal/webhook/route";
import { POST as ecpayReturn } from "@/app/api/ecpay/return/route";
import { POST as stripeWebhook } from "@/app/api/stripe/webhook/route";
import { POST as customerCancel } from "@/app/api/orders/[id]/cancel/route";
import { PATCH as adminPatch } from "@/app/api/admin/orders/[id]/route";
import { processPayPalCapture } from "@/lib/paypal";

// ─── 假資料 ────────────────────────────────────────────────────────────────

const ITEMS = [{ productId: 7, name: "高山烏龍", quantity: 2, spec: "150g", unitPrice: 600, subtotal: 1200 }];

function order(over: Record<string, unknown> = {}) {
  return {
    id:               "order-1",
    user_id:          "user-1",
    order_status:     "new",
    payment_status:   "pending",
    payment_method:   "paypal",
    paypal_order_id:  "PP-1",
    ecpay_trade_no:   "T20261219001",
    items:            ITEMS,
    total_amount:     1260,
    shipping_fee:     60,
    customer_name:    "測試客人",
    customer_email:   "guest@example.com",
    shipping_address: { type: "home", city: "嘉義市", address: "測試路 1 號" },
    coupon_id:        null,
    ...over,
  };
}

function booking(over: Record<string, unknown> = {}) {
  return {
    id:             "booking-1",
    status:         "pending_payment",
    ecpay_trade_no: "B20261219001",
    paid_at:        null,
    cancelled_at:   null,
    refund_status:  "none",
    refund_amount:  null,
    booker_name:    "預約客人",
    booker_email:   "booker@example.com",
    total_price:    1600,
    participant_count: 2,
    session_id:     "session-1",
    ...over,
  };
}

const orderRow   = () => h.state.tables.orders[0];
const bookingRow = () => h.state.tables.experience_bookings[0];
const stockRestores = () => h.state.rpcCalls.filter((c) => c.fn === "increment_stock");
const paypalCaptureCalls = () =>
  h.fetch.mock.calls.filter(([url]) => String(url).includes("/capture"));

// ─── 請求產生器 ────────────────────────────────────────────────────────────

const json = (url: string, body: unknown, method = "POST") =>
  new NextRequest(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });

// 與 ecpay/return 的驗章同一套演算法（綠界規格：參數排序、PHP urlencode、轉小寫、SHA256、轉大寫）
function phpUrlencode(input: string): string {
  let out = "";
  for (const ch of input) {
    if (ch === " ") out += "+";
    else if (/^[A-Za-z0-9\-_.]$/.test(ch)) out += ch;
    else out += encodeURIComponent(ch);
  }
  return out;
}
function ecpayRequest(fields: Record<string, string>, opts: { badMac?: boolean } = {}) {
  const chain = Object.keys(fields)
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
    .map((k) => `${k}=${fields[k]}`)
    .join("&");
  const raw = `HashKey=testHashKey12345&${chain}&HashIV=testHashIv123456`;
  const mac = createHash("sha256").update(phpUrlencode(raw).toLowerCase()).digest("hex").toUpperCase();
  const body = new URLSearchParams({ ...fields, CheckMacValue: opts.badMac ? "0".repeat(64) : mac });
  return new NextRequest("https://taiwantea.store/api/ecpay/return", { method: "POST", body });
}
const ecpayPaid = (tradeNo: string, amount: number) => ecpayRequest({
  MerchantID: "3002607", MerchantTradeNo: tradeNo, RtnCode: "1", RtnMsg: "交易成功",
  TradeAmt: String(amount), PaymentType: "CVS_CVS", TradeNo: "2412190000001",
});

const paypalEvent = (event_type: string, paypalOrderId = "PP-1") => json(
  "https://taiwantea.store/api/paypal/webhook",
  event_type === "CHECKOUT.ORDER.APPROVED"
    ? { event_type, resource: { id: paypalOrderId } }
    : { event_type, resource: { supplementary_data: { related_ids: { order_id: paypalOrderId } } } },
);

const stripePaid = (orderId: string) => new NextRequest("https://taiwantea.store/api/stripe/webhook", {
  method: "POST",
  headers: { "stripe-signature": "t=1,v1=fake" },
  body: JSON.stringify({
    type: "checkout.session.completed",
    data: { object: { id: "cs_1", payment_status: "paid", metadata: { orderId, tradeNo: "T20261219001" } } },
  }),
});

// ─── Setup ─────────────────────────────────────────────────────────────────

let onPayPalCapture: () => void = () => {};

beforeEach(() => {
  h.state.tables = {};
  h.state.rpcCalls = [];
  h.state.user = { id: "user-1" };
  for (const m of [h.alert, h.orderEmails, h.bookingEmails, h.refundPoints, h.convert, h.fetch]) {
    m.mockReset();
  }
  h.alert.mockResolvedValue(undefined);
  h.decrement.mockReset().mockResolvedValue(true);
  onPayPalCapture = () => {};
  h.fetch.mockImplementation(async (url: string) => {
    if (url.includes("/v1/oauth2/token")) {
      return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    }
    if (url.includes("/capture")) {
      onPayPalCapture();
      return new Response(JSON.stringify({ status: "COMPLETED" }), { status: 200 });
    }
    return new Response("unexpected", { status: 500 });
  });
  vi.stubGlobal("fetch", h.fetch);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// ─── PayPal ────────────────────────────────────────────────────────────────

describe("PayPal：已取消的訂單不請款", () => {
  it("客人在本站取消後回 PayPal 按付款 → capture 被拒（409 ORDER_CANCELLED），PayPal 沒被請款", async () => {
    h.state.tables.orders = [order()];

    const cancelRes = await customerCancel(json("https://taiwantea.store/api/orders/order-1/cancel", {}), idCtx("order-1"));
    expect(cancelRes.status).toBe(200);
    expect(orderRow().order_status).toBe("cancelled");

    const res = await paypalCapture(json("https://taiwantea.store/api/paypal/capture", { paypalOrderId: "PP-1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("ORDER_CANCELLED");

    expect(paypalCaptureCalls()).toHaveLength(0);       // 沒打 PayPal capture＝客人沒被扣款
    expect(orderRow().payment_status).toBe("pending");
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(h.alert).not.toHaveBeenCalled();             // 沒收到錢，不必通知業主
  });

  it("正常訂單照常請款、扣庫存、寄確認信（防護沒有誤傷）", async () => {
    h.state.tables.orders = [order()];

    const res = await paypalCapture(json("https://taiwantea.store/api/paypal/capture", { paypalOrderId: "PP-1" }));
    expect(res.status).toBe(200);
    expect(paypalCaptureCalls()).toHaveLength(1);
    expect(orderRow().payment_status).toBe("paid");
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
    expect(h.alert).not.toHaveBeenCalled();
  });

  it("請款途中訂單被取消（競態）→ 記為 paid、不扣庫存不寄信、通知業主一次；重新整理結果頁仍顯示已取消", async () => {
    h.state.tables.orders = [order()];
    // 檢查時還沒取消，PayPal 回應前一刻客人在另一個分頁按了取消
    onPayPalCapture = () => { orderRow().order_status = "cancelled"; };

    const res = await paypalCapture(json("https://taiwantea.store/api/paypal/capture", { paypalOrderId: "PP-1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("PAID_AFTER_CANCEL");
    expect(orderRow().payment_status).toBe("paid");     // 錢確實進來了，如實記錄
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({
      kind: "order", id: "order-1", provider: "PayPal", amount: 1260, customerEmail: "guest@example.com",
    }));

    // 客人重新整理結果頁：不能變成「付款成功」，也不能再寄一封警示
    const again = await paypalCapture(json("https://taiwantea.store/api/paypal/capture", { paypalOrderId: "PP-1" }));
    expect(again.status).toBe(409);
    expect((await again.json()).code).toBe("PAID_AFTER_CANCEL");
    expect(paypalCaptureCalls()).toHaveLength(1);
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it("processPayPalCapture 本身遇到「已付款但已取消」→ 回 paidAfterCancel，不請款、不重寄警示（路由外的最後一道防線）", async () => {
    h.state.tables.orders = [order({ order_status: "cancelled", payment_status: "paid" })];

    const result = await processPayPalCapture("order-1", "PP-1");
    expect(result).toEqual({ success: false, paidAfterCancel: true });
    expect(paypalCaptureCalls()).toHaveLength(0);
    expect(h.alert).not.toHaveBeenCalled();
  });

  it("webhook CHECKOUT.ORDER.APPROVED 遇到已取消訂單 → 不請款", async () => {
    h.state.tables.orders = [order({ order_status: "cancelled" })];

    const res = await paypalWebhook(paypalEvent("CHECKOUT.ORDER.APPROVED"));
    expect(res.status).toBe(200);
    expect(paypalCaptureCalls()).toHaveLength(0);
    expect(orderRow().payment_status).toBe("pending");
    expect(h.alert).not.toHaveBeenCalled();
  });

  it("webhook PAYMENT.CAPTURE.COMPLETED 遇到已取消訂單 → 記為 paid、通知業主；重送不再通知", async () => {
    h.state.tables.orders = [order({ order_status: "cancelled" })];

    const res = await paypalWebhook(paypalEvent("PAYMENT.CAPTURE.COMPLETED"));
    expect(res.status).toBe(200);
    expect(orderRow().payment_status).toBe("paid");
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ kind: "order", provider: "PayPal", amount: 1260 }));
    expect(paypalCaptureCalls()).toHaveLength(0);       // 不再呼叫 capture
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();

    await paypalWebhook(paypalEvent("PAYMENT.CAPTURE.COMPLETED"));
    expect(h.alert).toHaveBeenCalledTimes(1);
  });
});

// ─── 綠界：訂單 ────────────────────────────────────────────────────────────

describe("綠界：已取消的訂單收到付款", () => {
  it("簽章不對的通知照樣被拒（確認下面的測試真的有通過驗章，不是空轉）", async () => {
    h.state.tables.orders = [order({ payment_method: "online" })];
    const res = await ecpayReturn(ecpayRequest({ MerchantTradeNo: "T20261219001", RtnCode: "1" }, { badMac: true }));
    expect(await res.text()).toBe("0|CheckMacValue Error");
    expect(orderRow().payment_status).toBe("pending");
  });

  it("訂單已取消 → 記為 paid、不扣庫存不寄確認信、通知業主；重送不再通知", async () => {
    h.state.tables.orders = [order({ payment_method: "online", order_status: "cancelled" })];

    const res = await ecpayReturn(ecpayPaid("T20261219001", 1260));
    expect(await res.text()).toBe("1|OK");
    expect(orderRow().payment_status).toBe("paid");
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({
      kind: "order", id: "order-1", provider: "綠界", amount: 1260,
    }));

    const replay = await ecpayReturn(ecpayPaid("T20261219001", 1260));
    expect(await replay.text()).toBe("1|OK");
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it("系統判定失敗的訂單（failed）比照已取消處理", async () => {
    h.state.tables.orders = [order({ payment_method: "online", order_status: "failed" })];
    await ecpayReturn(ecpayPaid("T20261219001", 1260));
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it("正常訂單照常扣庫存、寄確認信", async () => {
    h.state.tables.orders = [order({ payment_method: "online" })];

    const res = await ecpayReturn(ecpayPaid("T20261219001", 1260));
    expect(await res.text()).toBe("1|OK");
    expect(orderRow().payment_status).toBe("paid");
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
    expect(h.alert).not.toHaveBeenCalled();
  });
});

// ─── 綠界：體驗預約 ────────────────────────────────────────────────────────

describe("綠界：已取消的預約收到付款", () => {
  it("逾期自動取消後才繳費 → 記 paid_at、轉待退款（金額＝實收）、狀態維持已取消、通知業主；重送不再通知", async () => {
    h.state.tables.experience_bookings = [booking({
      status: "cancelled", cancelled_at: "2026-12-18T00:00:00Z", refund_status: "none", refund_amount: 0,
    })];

    const res = await ecpayReturn(ecpayPaid("B20261219001", 1600));
    expect(await res.text()).toBe("1|OK");
    expect(bookingRow()).toMatchObject({ status: "cancelled", refund_status: "pending", refund_amount: 1600 });
    expect(bookingRow().paid_at).toEqual(expect.any(String));
    expect(h.bookingEmails).not.toHaveBeenCalled();     // 不寄「預約成功」給客人
    expect(h.convert).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({
      kind: "booking", id: "booking-1", provider: "綠界", amount: 1600, customerEmail: "booker@example.com",
    }));

    const replay = await ecpayReturn(ecpayPaid("B20261219001", 1600));
    expect(await replay.text()).toBe("1|OK");
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it("通知裡金額是空的 → 待退款金額記 null（＝全額），不是 0", async () => {
    h.state.tables.experience_bookings = [booking({ status: "cancelled", refund_amount: 0 })];
    await ecpayReturn(ecpayRequest({ MerchantTradeNo: "B20261219001", RtnCode: "1", TradeAmt: "" }));
    expect(bookingRow()).toMatchObject({ refund_status: "pending", refund_amount: null });
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ amount: null }));
  });

  it("付款後才取消的預約（本來就有 paid_at）收到重送通知 → 不動、不通知", async () => {
    h.state.tables.experience_bookings = [booking({
      status: "cancelled", paid_at: "2026-12-10T00:00:00Z", refund_status: "pending", refund_amount: 800,
    })];

    await ecpayReturn(ecpayPaid("B20261219001", 1600));
    expect(bookingRow()).toMatchObject({ paid_at: "2026-12-10T00:00:00Z", refund_amount: 800 });
    expect(h.alert).not.toHaveBeenCalled();
  });

  it("正常待付款預約照常確認、寄信", async () => {
    h.state.tables.experience_bookings = [booking()];

    const res = await ecpayReturn(ecpayPaid("B20261219001", 1600));
    expect(await res.text()).toBe("1|OK");
    expect(bookingRow().status).toBe("confirmed");
    expect(bookingRow().refund_status).toBe("none");
    expect(h.bookingEmails).toHaveBeenCalledTimes(1);
    expect(h.alert).not.toHaveBeenCalled();
  });
});

// ─── Stripe ────────────────────────────────────────────────────────────────

describe("Stripe：已取消的訂單收到付款", () => {
  it("訂單已取消 → 記為 paid、不扣庫存不寄信、通知業主；重送不再通知", async () => {
    h.state.tables.orders = [order({ payment_method: "online", order_status: "cancelled" })];

    const res = await stripeWebhook(stripePaid("order-1"));
    expect(res.status).toBe(200);
    expect(orderRow().payment_status).toBe("paid");
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ kind: "order", provider: "Stripe", amount: 1260 }));

    await stripeWebhook(stripePaid("order-1"));
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it("正常訂單照常扣庫存、寄信", async () => {
    h.state.tables.orders = [order({ payment_method: "online" })];
    await stripeWebhook(stripePaid("order-1"));
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
    expect(h.alert).not.toHaveBeenCalled();
  });
});

// ─── 後台取消的庫存回補 ────────────────────────────────────────────────────

describe("後台取消：只有真的扣過庫存的訂單才回補", () => {
  const adminCancel = () =>
    adminPatch(json("https://taiwantea.store/api/admin/orders/order-1", { orderStatus: "cancelled" }, "PATCH"), idCtx("order-1"));

  it.each([
    ["PayPal", "paypal"],
    ["綠界（enum 記為 online）", "online"],
  ])("未付款的 %s 訂單 → 不回補（從沒扣過）", async (_label, method) => {
    h.state.tables.orders = [order({ payment_method: method, payment_status: "pending" })];

    const res = await adminCancel();
    expect(res.status).toBe(200);
    expect(orderRow().order_status).toBe("cancelled");
    expect(stockRestores()).toHaveLength(0);
    expect(h.refundPoints).toHaveBeenCalledTimes(1);   // 點數照退（下單時就預扣了）
  });

  it("已付款的線上訂單 → 回補", async () => {
    h.state.tables.orders = [order({ payment_method: "online", payment_status: "paid" })];
    await adminCancel();
    expect(stockRestores()).toEqual([{ fn: "increment_stock", args: { p_id: 7, qty: 2, spec: "150g" } }]);
  });

  it("會員的貨到付款訂單 → 回補", async () => {
    h.state.tables.orders = [order({ payment_method: "cod", payment_status: "pending" })];
    await adminCancel();
    expect(stockRestores()).toHaveLength(1);
  });

  it("訪客的貨到付款訂單 → 也要回補（以前包在會員判斷裡而漏掉）；訪客沒有點數可退", async () => {
    h.state.tables.orders = [order({ user_id: null, payment_method: "cod", payment_status: "pending" })];
    await adminCancel();
    expect(stockRestores()).toHaveLength(1);
    expect(h.refundPoints).not.toHaveBeenCalled();
  });

  it("已經是取消狀態再按一次 → 不重複回補", async () => {
    h.state.tables.orders = [order({ payment_method: "cod", order_status: "cancelled" })];
    await adminCancel();
    expect(stockRestores()).toHaveLength(0);
  });
});
