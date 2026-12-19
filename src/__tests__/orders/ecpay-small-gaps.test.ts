/**
 * 綠界付款通知與取號的四個既有小缺口（openspec: ecpay-small-gaps）。
 *
 * ① 付款通知寫入失敗時請綠界重送（以前只記 log 就回 1|OK，綠界不再送，這筆付款從此沒紀錄）
 * ② 體驗預約結帳先鎖定交易編號才扣點數（以前先扣點，鎖定落空回 404 時點數已經扣了）
 * ③ 建立訂單失敗時不發付款代碼（以前照樣回傳參數，客人繳了找不到訂單）
 * ④ 重新付款的回傳網址用 ecpayCallbackBase()，不採用用戶端送來的 Origin header
 *
 * 與 ecpay-retry-old-code.test.ts 同一套：記憶體假資料庫跑真的路由，付款通知用與綠界同一套演算法簽章。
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
  validate:      vi.fn(),
  deduct:        vi.fn(),
  resolveCoupon: vi.fn(),
  recordCoupon:  vi.fn(),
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
vi.mock("@/lib/points", () => ({ validateRedemption: h.validate, deductPoints: h.deduct }));
vi.mock("@/lib/coupons", () => ({ resolveCouponCode: h.resolveCoupon, recordCouponUsage: h.recordCoupon }));
vi.mock("@/lib/experience-request-review", () => ({ convertRequestOnPayment: h.convert }));
vi.mock("@/lib/ecpay-env", () => ({
  ECPAY_CHECKOUT_URL: "https://payment-stage.ecpay.com.tw/Cashier/AioCheckout/index",
  ECPAY_MERCHANT_ID:  "3002607",
  ECPAY_HASH_KEY:     "testHashKey12345",
  ECPAY_HASH_IV:      "testHashIv123456",
  ecpayCallbackBase:  () => "https://taiwantea.store",
}));

import { POST as ecpayCheckout } from "@/app/api/ecpay/checkout/route";
import { POST as ecpayRetry } from "@/app/api/ecpay/retry/route";
import { POST as experienceCheckout } from "@/app/api/ecpay/experience-checkout/route";
import { POST as ecpayReturn } from "@/app/api/ecpay/return/route";
import { fakeDb } from "../helpers/fake-supabase";

// ─── 假資料 ────────────────────────────────────────────────────────────────

const ORDER_ID   = "6f1c2d3e-4a5b-4c6d-8e7f-001122334455";
const BOOKING_ID = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f00112233";
const OLD  = "T1766100000000";   // 重新付款前的舊代碼
const NEW  = "T1766200000000";   // 目前的代碼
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

// ─── 綠界簽章（與路由同一套）──────────────────────────────────────────────────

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

/** 綠界付款成功通知（CustomField1～4 綠界一律會帶，沒設定就是空字串） */
function ecpayPaid(tradeNo: string, amount: number, customField1 = "") {
  const fields: Record<string, string> = {
    CustomField1: customField1, CustomField2: "", CustomField3: "", CustomField4: "",
    MerchantID: "3002607", MerchantTradeNo: tradeNo, PaymentDate: "2026/12/20 10:00:00",
    PaymentType: "CVS_CVS", RtnCode: "1", RtnMsg: "交易成功", SimulatePaid: "0",
    TradeAmt: String(amount), TradeDate: "2026/12/13 09:00:00", TradeNo: "2412200000001",
  };
  const body = new URLSearchParams({ ...fields, CheckMacValue: macOf(fields) });
  return new NextRequest("https://taiwantea.store/api/ecpay/return", { method: "POST", body });
}

const json = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

/** 第 n 次 from(table) 被呼叫時（那個查詢還沒執行）先跑 fn：模擬讀與寫之間發生的事 */
function beforeNthQuery(table: string, n: number, fn: () => void) {
  const original = fakeDb.client.from;
  let count = 0;
  vi.spyOn(fakeDb.client, "from").mockImplementation((t: string) => {
    if (t === table && ++count === n) fn();
    return original(t);
  });
}

// ─── Setup ─────────────────────────────────────────────────────────────────

let clock = 1766200000000;

beforeEach(() => {
  fakeDb.reset();
  h.user = { id: "user-1", email: "guest@example.com" };
  for (const m of [h.alert, h.dupAlert, h.orderEmails, h.bookingEmails, h.convert, h.deduct]) m.mockReset();
  h.alert.mockResolvedValue(undefined);
  h.dupAlert.mockResolvedValue(undefined);
  h.deduct.mockResolvedValue(undefined);
  h.decrement.mockReset().mockResolvedValue(true);
  h.recordCoupon.mockReset();
  h.validate.mockReset().mockResolvedValue({ valid: true, pointsUsed: 100, pointsDiscount: 100 });
  clock = 1766200000000;
  vi.spyOn(Date, "now").mockImplementation(() => (clock += 60_000));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── ① 付款通知寫入失敗時請綠界重送 ───────────────────────────────────────────

describe("① 付款通知寫入失敗時請綠界重送", () => {
  it("商品訂單標記已付款失敗 → 回非 1|OK、不扣庫存不寄信；重送時資料庫恢復就照常入帳一次", async () => {
    fakeDb.state.tables.orders = [order()];
    fakeDb.state.failUpdatesOn.add("orders");

    const res = await ecpayReturn(ecpayPaid(NEW, 1260, ORDER_ID));
    expect(await res.text()).toBe("0|Update Error");
    expect(orderRow().payment_status).toBe("pending");
    expect(h.decrement).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();

    fakeDb.state.failUpdatesOn.clear();
    const resend = await ecpayReturn(ecpayPaid(NEW, 1260, ORDER_ID));
    expect(await resend.text()).toBe("1|OK");
    expect(orderRow().payment_status).toBe("paid");
    expect(h.decrement).toHaveBeenCalledTimes(1);
    expect(h.orderEmails).toHaveBeenCalledTimes(1);
  });

  it("舊代碼以 CustomField1 備援入帳時寫入失敗 → 回非 1|OK、訂單不變、不寄重複付款警示", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: NEW })];
    // 第 1 次 from("orders") 主路徑對不到、第 2 次用 CustomField1 讀到、第 3 次備援入帳（這次失敗）
    beforeNthQuery("orders", 3, () => fakeDb.state.failUpdatesOn.add("orders"));

    const res = await ecpayReturn(ecpayPaid(OLD, 1260, ORDER_ID));
    expect(await res.text()).toBe("0|Update Error");
    expect(orderRow()).toMatchObject({ payment_status: "pending", ecpay_trade_no: NEW });
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(h.orderEmails).not.toHaveBeenCalled();
  });

  it("體驗預約確認失敗 → 回非 1|OK、預約維持待付款、不寄確認信；重送時照常確認一次", async () => {
    fakeDb.state.tables.experience_bookings = [booking()];
    fakeDb.state.failUpdatesOn.add("experience_bookings");

    const res = await ecpayReturn(ecpayPaid(BNEW, 1600, BOOKING_ID));
    expect(await res.text()).toBe("0|Update Error");
    expect(bookingRow()).toMatchObject({ status: "pending_payment", paid_at: null });
    expect(h.bookingEmails).not.toHaveBeenCalled();

    fakeDb.state.failUpdatesOn.clear();
    const resend = await ecpayReturn(ecpayPaid(BNEW, 1600, BOOKING_ID));
    expect(await resend.text()).toBe("1|OK");
    expect(bookingRow().status).toBe("confirmed");
    expect(h.bookingEmails).toHaveBeenCalledTimes(1);
  });

  it("已取消預約轉待退款失敗 → 回非 1|OK、不寄取消後收款通知；重送時照常轉待退款、通知一次", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ status: "cancelled" })];
    // 第 1 次用交易編號找到、第 2 次確認（已取消，沒命中）、第 3 次轉待退款（這次失敗）
    beforeNthQuery("experience_bookings", 3, () => fakeDb.state.failUpdatesOn.add("experience_bookings"));

    const res = await ecpayReturn(ecpayPaid(BNEW, 1600, BOOKING_ID));
    expect(await res.text()).toBe("0|Update Error");
    expect(bookingRow()).toMatchObject({ status: "cancelled", paid_at: null, refund_status: "none" });
    expect(h.alert).not.toHaveBeenCalled();

    fakeDb.state.failUpdatesOn.clear();
    const resend = await ecpayReturn(ecpayPaid(BNEW, 1600, BOOKING_ID));
    expect(await resend.text()).toBe("1|OK");
    expect(bookingRow()).toMatchObject({ status: "cancelled", refund_status: "pending" });
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it("已取消預約、客人用舊代碼繳，轉待退款失敗 → 不可誤寄重複付款警示（那筆其實是取消後收款）", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ status: "cancelled", ecpay_trade_no: BNEW })];
    // 第 1 次用交易編號找（無）、第 2 次用 CustomField1 找到、第 3 次確認（沒命中）、第 4 次轉待退款（這次失敗）
    beforeNthQuery("experience_bookings", 4, () => fakeDb.state.failUpdatesOn.add("experience_bookings"));

    const res = await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(await res.text()).toBe("0|Update Error");
    expect(h.dupAlert).not.toHaveBeenCalled();
    expect(h.alert).not.toHaveBeenCalled();
    expect(bookingRow()).toMatchObject({ status: "cancelled", paid_at: null, ecpay_trade_no: BNEW });

    fakeDb.state.failUpdatesOn.clear();
    const resend = await ecpayReturn(ecpayPaid(BOLD, 1600, BOOKING_ID));
    expect(await resend.text()).toBe("1|OK");
    expect(bookingRow()).toMatchObject({ refund_status: "pending", ecpay_trade_no: BOLD });
    expect(h.alert).toHaveBeenCalledTimes(1);
    expect(h.dupAlert).not.toHaveBeenCalled();
  });
});

// ─── ② 體驗預約結帳先鎖定交易編號才扣點數 ─────────────────────────────────────

describe("② 體驗預約結帳先鎖定交易編號才扣點數", () => {
  const checkout = () =>
    experienceCheckout(json("https://taiwantea.store/api/ecpay/experience-checkout", { bookingId: BOOKING_ID, pointsToUse: 100 }));

  it("讀到待付款之後、鎖定之前，前一組代碼的付款已把預約確認 → 回錯誤，點數沒扣、點數欄位與編號不變", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BOLD })];
    // 第 1 次 from("experience_bookings") 讀預約；第 2 次就是本次的寫入。寫入前預約已被確認
    beforeNthQuery("experience_bookings", 2, () =>
      Object.assign(bookingRow(), { status: "confirmed", paid_at: "2026-12-20T01:00:00Z" }));

    const res = await checkout();
    expect(res.status).toBe(404);
    expect(h.deduct).not.toHaveBeenCalled();
    expect(bookingRow()).toMatchObject({ points_used: 0, points_discount: 0, ecpay_trade_no: BOLD });
  });

  it("正常以點數折抵結帳 → 點數扣一次，預約記下折抵與新編號，金額為折後價", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BOLD })];

    const res = await checkout();
    expect(res.status).toBe(200);
    const { params } = await res.json();
    expect(h.deduct).toHaveBeenCalledTimes(1);
    expect(h.deduct).toHaveBeenCalledWith(expect.objectContaining({ points: 100, bookingId: BOOKING_ID }));
    expect(bookingRow()).toMatchObject({ points_used: 100, points_discount: 100, ecpay_trade_no: params.MerchantTradeNo });
    expect(params.TotalAmount).toBe("1500");
  });

  it("鎖定時資料庫出錯 → 回 500，點數沒扣", async () => {
    fakeDb.state.tables.experience_bookings = [booking({ ecpay_trade_no: BOLD })];
    fakeDb.state.failUpdatesOn.add("experience_bookings");

    const res = await checkout();
    expect(res.status).toBe(500);
    expect(h.deduct).not.toHaveBeenCalled();
    expect(bookingRow()).toMatchObject({ points_used: 0, ecpay_trade_no: BOLD });
  });
});

// ─── ③ 建立訂單失敗時不發付款代碼 ─────────────────────────────────────────────

describe("③ 建立訂單失敗時不發付款代碼", () => {
  const PRODUCT = {
    id: 7, name: "高山烏龍", price: 600, price_75g: null, price_tea_bag: null,
    stock_quantity: 10, stock_75g: null, stock_tea_bag: null,
  };
  const checkout = () => ecpayCheckout(json("https://taiwantea.store/api/ecpay/checkout", {
    items: [{ productId: 7, quantity: 2, spec: "150g" }],
    customer: { name: "測試客人", phone: "0912345678", email: "guest@example.com" },
    deliveryType: "home",
    shippingAddress: { city: "嘉義市", address: "測試路 1 號" },
    pointsToUse: 100,
    couponCode: "TEA50",
  }));

  it.each(["batch", "universal"] as const)("寫入訂單失敗（%s 折價券）→ 回 500、沒有付款參數；沒有訂單、沒扣點數、沒核銷折價券", async (type) => {
    fakeDb.state.tables.coupons = [{ id: "coupon-1", used_at: null, order_id: null }];
    h.resolveCoupon.mockResolvedValue({ valid: true, coupon: { id: "coupon-1", type, discount_amount: 50, min_order_amount: 0 } });
    fakeDb.state.tables.products = [PRODUCT];
    fakeDb.state.failInsertsOn.add("orders");

    const res = await checkout();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("建立訂單失敗，請稍後再試");
    expect(body.params).toBeUndefined();
    expect(body.ecpayUrl).toBeUndefined();
    expect(fakeDb.state.tables.orders ?? []).toHaveLength(0);
    expect(h.deduct).not.toHaveBeenCalled();
    expect(h.recordCoupon).not.toHaveBeenCalled();
    expect(fakeDb.state.tables.coupons[0]).toMatchObject({ used_at: null, order_id: null });
  });

  it("建單成功 → 照常回傳參數，CustomField1 為新訂單 id、點數扣一次、折價券核銷", async () => {
    fakeDb.state.tables.products = [PRODUCT];
    fakeDb.state.tables.coupons = [{ id: "coupon-1", used_at: null, order_id: null }];
    h.resolveCoupon.mockResolvedValue({ valid: true, coupon: { id: "coupon-1", type: "batch", discount_amount: 50, min_order_amount: 0 } });

    const res = await checkout();
    expect(res.status).toBe(200);
    const { params } = await res.json();
    expect(params.CustomField1).toBe(orderRow().id);
    expect(h.deduct).toHaveBeenCalledTimes(1);
    expect(fakeDb.state.tables.coupons[0].order_id).toBe(orderRow().id);
  });
});

// ─── ④ 重新付款的回傳網址 ─────────────────────────────────────────────────────

describe("④ 重新付款的回傳網址與下單一致", () => {
  it("請求帶了站外的 Origin → 回傳網址仍用 ecpayCallbackBase()", async () => {
    fakeDb.state.tables.orders = [order({ ecpay_trade_no: OLD })];

    const res = await ecpayRetry(json("https://taiwantea.store/api/ecpay/retry", { orderId: ORDER_ID }, {
      Origin: "https://evil.example",
    }));
    expect(res.status).toBe(200);
    const { params } = await res.json();
    expect(params.ReturnURL).toBe("https://taiwantea.store/api/ecpay/return");
    expect(params.OrderResultURL).toBe("https://taiwantea.store/api/ecpay/result");
  });
});
