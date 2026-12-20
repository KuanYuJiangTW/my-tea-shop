/**
 * 重新取號之後，舊繳費代碼繳的錢要對得到訂單／預約（openspec: ecpay-retry-old-code）。
 *
 * 會員中心「重新付款」與體驗預約每次結帳都會產生新的 MerchantTradeNo 並覆寫 ecpay_trade_no，
 * 但客人手上（或印出來的）前一組超商代碼／ATM 帳號在綠界那邊仍然有效。以前拿它去繳，
 * /api/ecpay/return 用 ecpay_trade_no 找不到就什麼都不做：錢進了綠界、系統毫無紀錄，
 * 訂單第 8 天還會被自動取消。現在取號時在 CustomField1 帶訂單／預約 id，通知對不到編號時用它找回。
 *
 * 用記憶體假資料庫跑真的路由（取號三支＋付款通知），條件式更新會真的過濾；
 * 重複付款警示的去重走真的 rateLimit → 假資料庫裡有計數的 check_rate_limit，
 * 「重送只寄一封」才驗得出來。付款通知用與綠界同一套演算法簽章。
 */
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user:          { id: "user-1", email: "guest@example.com" } as { id: string; email?: string } | null,
  alert:         vi.fn(),
  dupAlert:      vi.fn(),
  orderEmails:   vi.fn(),
  bookingEmails: vi.fn(),
  decrement:     vi.fn(),
  convert:       vi.fn(),
}));

vi.mock("@/lib/supabase", async () => ({ supabase: (await import("../helpers/fake-supabase")).fakeDb.client }));
vi.mock("@/lib/supabase-server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("@/lib/email", () => ({
  sendAdminPaidAfterCancelAlert:  h.alert,
  sendAdminDuplicatePaymentAlert: h.dupAlert,
  sendOrderEmails:                h.orderEmails,
  sendBookingEmails:              h.bookingEmails,
}));
vi.mock("@/lib/order-bundles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/order-bundles")>()),
  decrementOrderItems: h.decrement,
}));
vi.mock("@/lib/points", () => ({ validateRedemption: vi.fn(), deductPoints: vi.fn() }));
vi.mock("@/lib/coupons", () => ({ resolveCouponCode: vi.fn(), recordCouponUsage: vi.fn() }));
vi.mock("@/lib/experience-request-review", () => ({ convertRequestOnPayment: h.convert }));
vi.mock("@/lib/ecpay-env", () => ({
  ECPAY_CHECKOUT_URL: "https://payment-stage.ecpay.com.tw/Cashier/AioCheckout/index",
  ECPAY_MERCHANT_ID:  "3002607",
  ECPAY_HASH_KEY:     "testHashKey12345",
  ECPAY_HASH_IV:      "testHashIv123456",
  ecpayCallbackBase:  () => "https://taiwantea.store",
}));
// @/lib/rate-limit 刻意不 mock：重複付款警示的去重就是靠它

import { POST as ecpayCheckout } from "@/app/api/ecpay/checkout/route";
import { POST as ecpayRetry } from "@/app/api/ecpay/retry/route";
import { POST as experienceCheckout } from "@/app/api/ecpay/experience-checkout/route";
import { POST as ecpayReturn } from "@/app/api/ecpay/return/route";
import { fakeDb } from "../helpers/fake-supabase";

// ─── 假資料 ────────────────────────────────────────────────────────────────

const ORDER_ID   = "6f1c2d3e-4a5b-4c6d-8e7f-001122334455";
const BOOKING_ID = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f00112233";
const OLD  = "T1766100000000";   // 第一次取號（客人手上那張）
const NEW  = "T1766200000000";   // 重新付款
const BOLD = "B1766100000000";
const BNEW = "B1766200000000";

const ITEMS = [{ productId: 7, name: "高山烏龍", quantity: 2, spec: "150g", unitPrice: 600, subtotal: 1200 }];

function order(over: Record<string, unknown> = {}) {
  return {
    id:               ORDER_ID,
    user_id:          "user-1",
    order_status:     "new",
    payment_status:   "pending",
    payment_method:   "online",
    ecpay_trade_no:   NEW,
    items:            ITEMS,
    total_amount:     1260,
    shipping_fee:     60,
    customer_name:    "測試客人",
    customer_email:   "guest@example.com",
    shipping_address: { type: "home", city: "嘉義市", address: "測試路 1 號" },
    ...over,
  };
}

function booking(over: Record<string, unknown> = {}) {
  return {
    id:                BOOKING_ID,
    user_id:           "user-1",
    session_id:        "session-1",
    status:            "pending_payment",
    ecpay_trade_no:    BNEW,
    paid_at:           null,
    refund_status:     "none",
    refund_amount:     null,
    booker_name:       "預約客人",
    booker_email:      "booker@example.com",
    total_price:       1600,
    participant_count: 2,
    points_used:       0,
    points_discount:   0,
    ...over,
  };
}

const orderRow   = () => fakeDb.state.tables.orders[0];
const bookingRow = () => fakeDb.state.tables.experience_bookings[0];
const dedupeCalls = () => fakeDb.state.rpcCalls.filter(
  (c) => c.fn === "check_rate_limit" && String(c.args.p_key).startsWith("ecpay-duplicate-alert:"),
);

// ─── 綠界簽章（與路由同一套：參數排序、PHP urlencode、轉小寫、SHA256、轉大寫）──────

function phpUrlencode(input: string): string {
  let out = "";
  for (const ch of input) {
    if (ch === " ") out += "+";
    else if (/^[A-Za-z0-9\-_.]$/.test(ch)) out += ch;
    else out += encodeURIComponent(ch);
  }
  return out;
}
function macOf(fields: Record<string, string>): string {
  const chain = Object.keys(fields)
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
    .map((k) => `${k}=${fields[k]}`)
    .join("&");
  const raw = `HashKey=testHashKey12345&${chain}&HashIV=testHashIv123456`;
  return createHash("sha256").update(phpUrlencode(raw).toLowerCase()).digest("hex").toUpperCase();
}

/** 綠界付款成功通知。CustomField1～4 綠界一律會帶（沒設定就是空字串），這裡照實模擬 */
function ecpayPaid(tradeNo: string, amount: number, customField1 = "", tamper: Record<string, string> = {}) {
  const fields: Record<string, string> = {
    CustomField1: customField1, CustomField2: "", CustomField3: "", CustomField4: "",
    MerchantID: "3002607", MerchantTradeNo: tradeNo, PaymentDate: "2026/12/19 10:00:00",
    PaymentType: "CVS_CVS", RtnCode: "1", RtnMsg: "交易成功", SimulatePaid: "0",
    TradeAmt: String(amount), TradeDate: "2026/12/12 09:00:00", TradeNo: "2412190000001",
  };
  const body = new URLSearchParams({ ...fields, CheckMacValue: macOf(fields), ...tamper });
  return new NextRequest("https://taiwantea.store/api/ecpay/return", { method: "POST", body });
}

const json = (url: string, body: unknown) =>
  new NextRequest(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/**
 * 第 n 次 from(table) 被呼叫時（那個查詢還沒執行）先跑 fn——
 * 模擬另一個請求剛好在這個請求的「讀」與「寫」之間完成寫入
 */
function beforeNthQuery(table: string, n: number, fn: () => void) {
  const original = fakeDb.client.from;
  let count = 0;
  vi.spyOn(fakeDb.client, "from").mockImplementation((t: string) => {
    if (t === table && ++count === n) fn();
    return original(t);
  });
}

/** 取號端點回傳的參數：簽章要涵蓋全部參數（含 CustomField1），送到綠界才不會被拒 */
function expectSignedParams(params: Record<string, string>) {
  const { CheckMacValue, ...rest } = params;
  expect(CheckMacValue).toBe(macOf(rest));
}

// ─── Setup ─────────────────────────────────────────────────────────────────

let clock = 1766100000000;

beforeEach(() => {
  fakeDb.reset();
  h.user = { id: "user-1", email: "guest@example.com" };
  for (const m of [h.alert, h.dupAlert, h.orderEmails, h.bookingEmails, h.convert]) m.mockReset();
  h.alert.mockResolvedValue(undefined);
  h.dupAlert.mockResolvedValue(undefined);
  h.decrement.mockReset().mockResolvedValue(true);
  // 每次取號的 `T${Date.now()}` 要不同，才分得出新舊代碼
  clock = 1766100000000;
  vi.spyOn(Date, "now").mockImplementation(() => (clock += 60_000));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── 取號端點 ──────────────────────────────────────────────────────────────

describe("取號：三個端點都在 CustomField1 帶訂單／預約 id，且納入簽章", () => {
  it("下單（/api/ecpay/checkout）帶新建訂單的 id", async () => {
    fakeDb.state.tables.products = [{
      id: 7, name: "高山烏龍", price: 600, price_75g: null, price_tea_bag: null,
      stock_quantity: 10, stock_75g: null, stock_tea_bag: null,
    }];
    const res = await ecpayCheckout(json("https://taiwantea.store/api/ecpay/checkout", {
      items: [{ productId: 7, quantity: 2, spec: "150g" }],
      customer: { name: "測試客人", phone: "0912345678", email: "guest@example.com" },
      deliveryType: "home",
      shippingAddress: { city: "嘉義市", address: "測試路 1 號" },
    }));
    expect(res.status).toBe(200);
    const { params } = await res.json();
    expect(fakeDb.state.tables.orders).toHaveLength(1);
    expect(params.CustomField1).toBe(orderRow().id);
    expect(params.MerchantTradeNo).toBe(orderRow().ecpay_trade_no);
    expectSignedParams(params);
  });

  it("會員中心重新付款（/api/ecpay/retry）帶訂單 id；ecpay_trade_no 照舊換成新編號（期限計算要用）", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: OLD })];
    const res = await ecpayRetry(json("https://taiwantea.store/api/ecpay/retry", { orderId: ORDER_ID }));
    expect(res.status).toBe(200);
    const { params } = await res.json();
    expect(params.CustomField1).toBe(ORDER_ID);
    expect(params.MerchantTradeNo).not.toBe(OLD);
    expect(orderRow().ecpay_trade_no).toBe(params.MerchantTradeNo);
    expectSignedParams(params);
  });

  it("體驗預約結帳（/api/ecpay/experience-checkout）帶預約 id", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BOLD })];
    const res = await experienceCheckout(json("https://taiwantea.store/api/ecpay/experience-checkout", { bookingId: BOOKING_ID }));
    expect(res.status).toBe(200);
    const { params } = await res.json();
    expect(params.CustomField1).toBe(BOOKING_ID);
    expect(bookingRow().ecpay_trade_no).toBe(params.MerchantTradeNo);
    expect(params.MerchantTradeNo).not.toBe(BOLD);
    expectSignedParams(params);
  });

  it("重新付款讀到未付款之後、寫入之前，舊代碼的付款剛好入帳 → 不覆寫編號、回 400（不發新代碼）", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: OLD })];
    // retry 第 1 次 from("orders") 是讀訂單、第 2 次是覆寫編號；中間舊代碼的通知把它入帳
    beforeNthQuery("orders", 2, () => Object.assign(orderRow(), { payment_status: "paid", ecpay_trade_no: OLD }));

    const res = await ecpayRetry(json("https://taiwantea.store/api/ecpay/retry", { orderId: ORDER_ID }));
    expect(res.status).toBe(400);
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: OLD });
  });

  it("體驗預約再結帳時，前一組代碼的付款剛好先到 → 不覆寫編號、不發新代碼", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BOLD })];
    beforeNthQuery("experience_bookings", 2, () =>
      Object.assign(bookingRow(), { status: "confirmed", paid_at: "2026-12-19T01:00:00Z", ecpay_trade_no: BOLD }));

    const res = await experienceCheckout(json("https://taiwantea.store/api/ecpay/experience-checkout", { bookingId: BOOKING_ID }));
    expect(res.status).toBe(404);
    expect(bookingRow()).toMatchObject({ status: "confirmed", ecpay_trade_no: BOLD });
  });
});

// ─── 付款通知：商品訂單 ────────────────────────────────────────────────────

describe("付款通知：重新付款前的舊代碼（商品訂單）", () => {
  it("下單 → 重新付款 → 客人拿第一組代碼去繳：訂單入帳、扣庫存與寄確認信各一次，綠界編號改成實際入帳的那組；重送不再處理", async () => {
    fakeDb.state.tables.products = [{
      id: 7, name: "高山烏龍", price: 600, price_75g: null, price_tea_bag: null,
      stock_quantity: 10, stock_75g: null, stock_tea_bag: null,
    }];
    const first = (await (await ecpayCheckout(json("https://taiwantea.store/api/ecpay/checkout", {
      items: [{ productId: 7, quantity: 2, spec: "150g" }],
      customer: { name: "測試客人", phone: "0912345678", email: "guest@example.com" },
      deliveryType: "home",
      shippingAddress: { city: "嘉義市", address: "測試路 1 號" },
    }))).json()).params as Record<string, string>;
    const orderId = orderRow().id as string;

    const second = (await (await ecpayRetry(json("https://taiwantea.store/api/ecpay/retry", { orderId }))).json())
      .params as Record<string, string>;
    expect(second.MerchantTradeNo).not.toBe(first.MerchantTradeNo);
    expect(orderRow().ecpay_trade_no).toBe(second.MerchantTradeNo);

    // 綠界把第一組交易的 CustomField1 原值帶回來
    const res = await ecpayReturn(ecpayPaid(first.MerchantTradeNo, 1260, first.CustomField1));
    expect(await res.text()).toBe("1|OK");
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: first.MerchantTradeNo });
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
    expect(h.alert).not.toHaveBeenCalled();
    expect(h.dupAlert).not.toHaveBeenCalled();

    const replay = await ecpayReturn(ecpayPaid(first.MerchantTradeNo, 1260, first.CustomField1));
    expect(await replay.text()).toBe("1|OK");
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).not.toHaveBeenCalled();
  });

  it("舊代碼付款時訂單已取消 → 沿用取消後收款：標 paid、不扣庫存、不寄確認信、通知業主退款", async () => {
    fakeDb.state.tables.orders = [order({ order_status: "cancelled" })];

    await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(orderRow()).toMatchObject({ payment_status: "paid", order_status: "cancelled", ecpay_trade_no: OLD });
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ kind: "order", id: ORDER_ID, provider: "綠界" }));
    expect(h.dupAlert).not.toHaveBeenCalled();
  });

  it("兩組都繳了（先繳新的、再繳舊的）→ 訂單不動、不扣庫存不寄客人信，通知業主重複付款一次；重送不再通知", async () => {
    fakeDb.state.tables.orders = [order({ payment_status: "paid", ecpay_trade_no: NEW })];

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await res.text()).toBe("1|OK");
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: NEW });
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(h.alert).not.toHaveBeenCalled();
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).toHaveBeenCalledWith({
      kind: "order", id: ORDER_ID, tradeNo: OLD, paidTradeNo: NEW, amount: 1260,
      customerName: "測試客人", customerEmail: "guest@example.com",
    });

    const replay = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await replay.text()).toBe("1|OK");
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
  });

  it("兩組都繳了（先繳舊的、再繳新的）→ 第二筆判為重複；之後兩組各自重送都不再寄任何信", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];

    await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));       // 舊代碼先入帳
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: OLD });

    await ecpayReturn(ecpayPaid(NEW, 1260, ORDER_ID));       // 新代碼也繳了
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).toHaveBeenCalledWith(expect.objectContaining({ tradeNo: NEW, paidTradeNo: OLD }));
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: OLD });

    await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    await ecpayReturn(ecpayPaid(NEW, 1260, ORDER_ID));
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
  });

  it("已入帳那組的通知重送 → 不算重複付款，什麼都不做", async () => {
    fakeDb.state.tables.orders = [order({ payment_status: "paid", ecpay_trade_no: NEW })];

    await ecpayReturn(ecpayPaid(NEW, 1260, ORDER_ID));
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
    expect(dedupeCalls()).toHaveLength(0);
  });

  it("通知沒有 CustomField1（修正上線前取的號）→ 與修正前相同：對不到就不動", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ""));
    expect(await res.text()).toBe("1|OK");
    expect(orderRow()).toMatchObject({ payment_status: "pending", ecpay_trade_no: NEW });
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.dupAlert).not.toHaveBeenCalled();
  });

  it("CustomField1 被竄改 → 驗章失敗，不會被拿來找別人的訂單", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, "", { CustomField1: ORDER_ID }));
    expect(await res.text()).toBe("0|CheckMacValue Error");
    expect(orderRow().payment_status).toBe("pending");
  });

  it("正常流程：用目前的編號繳費 → 照舊入帳，備援與去重都不介入", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];

    await ecpayReturn(ecpayPaid(NEW, 1260, ORDER_ID));
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: NEW });
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(dedupeCalls()).toHaveLength(0);
  });

  it("去重的紀錄寫不進去（rate_limits 故障）→ 照樣寄重複付款警示：寧可多寄，不可漏寄", async () => {
    fakeDb.state.tables.orders = [order({ payment_status: "paid", ecpay_trade_no: NEW })];
    vi.spyOn(fakeDb.client, "rpc").mockResolvedValue({ data: null, error: { code: "XX000", message: "db down" } } as never);

    await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
  });

  it("同一組舊代碼的通知併發兩次：另一個請求剛把它入帳 → 不是重複付款，不寄警示（否則業主會退掉唯一一筆）", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];
    // 本請求：第 1 次 from("orders") 主路徑對不到、第 2 次用 CustomField1 讀到「待付款、編號 NEW」、
    // 第 3 次條件式入帳。第 2、3 次之間，另一個請求（同一筆通知）已經把它入帳並記下 OLD
    beforeNthQuery("orders", 3, () => Object.assign(orderRow(), { payment_status: "paid", ecpay_trade_no: OLD }));

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await res.text()).toBe("1|OK");
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: OLD });
  });

  it("重複付款警示寄送失敗 → 回非 1|OK 讓綠界重送，並退回去重名額；重送時補寄成功", async () => {
    fakeDb.state.tables.orders = [order({ payment_status: "paid", ecpay_trade_no: NEW })];
    h.dupAlert.mockRejectedValueOnce(new Error("resend down"));

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await res.text()).toBe("0|Alert Error");
    expect(h.dupAlert).toHaveBeenCalledTimes(1);

    const resend = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await resend.text()).toBe("1|OK");
    expect(h.dupAlert).toHaveBeenCalledTimes(2);

    await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));   // 寄成功之後的重送：不再寄
    expect(h.dupAlert).toHaveBeenCalledTimes(2);
  });

  it("寄重複付款警示前重讀失敗 → 判斷不了是不是併發的同一筆，不寄、回非 1|OK；重送時資料庫恢復就補寄", async () => {
    fakeDb.state.tables.orders = [order({ payment_status: "paid", ecpay_trade_no: NEW })];
    // 第 1 次 from("orders") 主路徑對不到、第 2 次用 CustomField1 讀到、第 3 次條件式入帳落空、第 4 次重讀
    beforeNthQuery("orders", 4, () => fakeDb.state.failSelectsOn.add("orders"));

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await res.text()).toBe("0|Lookup Error");
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(orderRow()).toMatchObject({ payment_status: "paid", ecpay_trade_no: NEW });

    fakeDb.state.failSelectsOn.clear();
    const resend = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await resend.text()).toBe("1|OK");
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
  });

  it("用 CustomField1 查訂單時資料庫出錯 → 回非 1|OK 讓綠界重送，不當成找不到", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];
    fakeDb.state.failSelectsOn.add("orders");

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await res.text()).toBe("0|Lookup Error");
    expect(orderRow()).toMatchObject({ payment_status: "pending", ecpay_trade_no: NEW });
  });
});

// ─── 付款通知：體驗預約 ────────────────────────────────────────────────────

describe("付款通知：重新結帳前的舊代碼（體驗預約）", () => {
  it("結帳 → 會員中心再結帳一次 → 客人拿第一組代碼去繳：預約確認、寄信一次、綠界編號改成第一組；重送不再寄", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: null })];
    const checkout = () => experienceCheckout(json("https://taiwantea.store/api/ecpay/experience-checkout", { bookingId: BOOKING_ID }));

    const first = (await (await checkout()).json()).params as Record<string, string>;
    const second = (await (await checkout()).json()).params as Record<string, string>;
    expect(second.MerchantTradeNo).not.toBe(first.MerchantTradeNo);
    expect(bookingRow().ecpay_trade_no).toBe(second.MerchantTradeNo);

    const res = await ecpayReturn(ecpayPaid(first.MerchantTradeNo, 1600, first.CustomField1));
    expect(await res.text()).toBe("1|OK");
    expect(bookingRow()).toMatchObject({ status: "confirmed", ecpay_trade_no: first.MerchantTradeNo });
    expect(bookingRow().paid_at).toEqual(expect.any(String));
    expect(h.bookingEmails).toHaveBeenCalledTimes(1);
    expect(h.convert).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).not.toHaveBeenCalled();

    await ecpayReturn(ecpayPaid(first.MerchantTradeNo, 1600, first.CustomField1));
    expect(h.bookingEmails).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).not.toHaveBeenCalled();
  });

  it("逾期自動取消後才用第一組代碼繳 → 轉待退款（金額＝實收）、通知業主一次；重送不再通知", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ status: "cancelled", refund_amount: 0 })];

    await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(bookingRow()).toMatchObject({
      status: "cancelled", refund_status: "pending", refund_amount: 1600, ecpay_trade_no: BOLD,
    });
    expect(bookingRow().paid_at).toEqual(expect.any(String));
    expect(h.bookingEmails).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ kind: "booking", id: BOOKING_ID, amount: 1600 }));
    expect(h.dupAlert).not.toHaveBeenCalled();

    await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).not.toHaveBeenCalled();
  });

  it("兩組都繳了 → 預約不動、不寄客人信，通知業主重複付款一次；重送不再通知", async () => {
    fakeDb.state.tables.experience_bookings = [booking({
      status: "confirmed", paid_at: "2026-12-18T00:00:00Z", ecpay_trade_no: BNEW,
    })];

    await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(bookingRow()).toMatchObject({ status: "confirmed", paid_at: "2026-12-18T00:00:00Z", ecpay_trade_no: BNEW });
    expect(h.bookingEmails).not.toHaveBeenCalled();
    expect(h.alert).not.toHaveBeenCalled();
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).toHaveBeenCalledWith({
      kind: "booking", id: BOOKING_ID, tradeNo: BOLD, paidTradeNo: BNEW, amount: 1600,
      customerName: "預約客人", customerEmail: "booker@example.com",
    });

    await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(h.dupAlert).toHaveBeenCalledTimes(1);
  });

  it("已入帳那組的通知重送 → 不算重複付款", async () => {
    fakeDb.state.tables.experience_bookings = [booking({
      status: "confirmed", paid_at: "2026-12-18T00:00:00Z", ecpay_trade_no: BNEW,
    })];

    await ecpayReturn(ecpayPaid(BNEW, 1600, BOOKING_ID));
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(h.bookingEmails).not.toHaveBeenCalled();
    expect(dedupeCalls()).toHaveLength(0);
  });

  it("通知沒有 CustomField1 → 與修正前相同：對不到就不動", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BNEW })];

    const res = await ecpayReturn(ecpayPaid(BOLD, 1600, ""));
    expect(await res.text()).toBe("1|OK");
    expect(bookingRow()).toMatchObject({ status: "pending_payment", ecpay_trade_no: BNEW, paid_at: null });
    expect(h.bookingEmails).not.toHaveBeenCalled();
    expect(h.dupAlert).not.toHaveBeenCalled();
  });

  it("同一組舊代碼的通知併發兩次：另一個請求剛把預約確認 → 不是重複付款，不寄警示", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BNEW })];
    // 第 1 次用交易編號找（無）、第 2 次用 CustomField1 找到、第 3 次條件式確認；2、3 之間另一個請求已確認並記下 BOLD
    beforeNthQuery("experience_bookings", 3, () =>
      Object.assign(bookingRow(), { status: "confirmed", paid_at: "2026-12-19T01:00:00Z", ecpay_trade_no: BOLD }));

    const res = await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(await res.text()).toBe("1|OK");
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(h.alert).not.toHaveBeenCalled();
  });

  it("查詢預約時資料庫出錯 → 回非 1|OK 讓綠界重送（以前查不到也會照樣嘗試更新，不能因為改成先查而漏帳）", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BNEW })];
    fakeDb.state.failSelectsOn.add("experience_bookings");

    const res = await ecpayReturn(ecpayPaid(BNEW, 1600, BOOKING_ID));
    expect(await res.text()).toBe("0|Lookup Error");
    expect(bookingRow()).toMatchObject({ status: "pending_payment", paid_at: null });
    expect(h.bookingEmails).not.toHaveBeenCalled();
  });
});
