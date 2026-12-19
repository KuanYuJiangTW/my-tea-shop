/**
 * 未付款線上訂單：第 1 天提醒、第 8 天自動取消（openspec: unpaid-order-expiry）。
 *
 * 8 天是查過綠界官方文件訂的（超商代碼預設 7 天、ATM 3 天），起算點是「下單」與
 * 「最後一次綠界取號」取較晚者——會員中心重新付款會重新取號，代碼有效期跟著往後推。
 * 這裡釘住：時間窗邊界、重新付款延後起算、取消時退券退點但不回補庫存、
 * 取消前一刻已付款就跳過、貨到付款與已付款完全不動。
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  reminder:     vi.fn(),
  cancelEmail:  vi.fn(),
  refundPoints: vi.fn(),
}));

vi.mock("@/lib/supabase", async () => ({ supabase: (await import("../helpers/fake-supabase")).fakeDb.client }));
vi.mock("@/lib/email", () => ({
  sendOrderPaymentReminderEmail: h.reminder,
  sendOrderAutoCancelledEmail:   h.cancelEmail,
}));
vi.mock("@/lib/points", () => ({ refundOrderPoints: h.refundPoints }));

import { GET } from "@/app/api/cron/expire-unpaid-orders/route";
import {
  expiryClockStart, isExpired, isInReminderWindow, lastEcpayAttemptAt,
} from "@/lib/unpaid-order-expiry";
import { fakeDb } from "../helpers/fake-supabase";

const HOUR = 60 * 60 * 1000;
const DAY  = 24 * HOUR;
const ago  = (ms: number) => new Date(Date.now() - ms).toISOString();
const tradeNoAgo = (ms: number) => `T${Date.now() - ms}`; // 同 /api/ecpay/checkout、/api/ecpay/retry 的格式

// ─── 期限計算 ──────────────────────────────────────────────────────────────

describe("期限計算", () => {
  const NOW = new Date("2026-12-20T02:45:00Z");
  const at  = (iso: string) => new Date(iso).getTime();

  it("從 T＋13 位毫秒的交易編號解出取號時間；其他格式一律 null", () => {
    expect(lastEcpayAttemptAt(`T${at("2026-12-06T08:00:00Z")}`)?.toISOString()).toBe("2026-12-06T08:00:00.000Z");
    for (const bad of [null, undefined, "", "T123", "X1734567890123", "T17345678901234", "B1734567890123"]) {
      expect(lastEcpayAttemptAt(bad)).toBeNull();
    }
  });

  it("重新付款（較晚的取號）會把起算點往後推；取號早於下單或格式不符時用下單時間", () => {
    const created = "2026-12-01T00:00:00Z";
    expect(expiryClockStart({ created_at: created, ecpay_trade_no: `T${at("2026-12-06T08:00:00Z")}` }).toISOString())
      .toBe("2026-12-06T08:00:00.000Z");
    // 下單時先產生交易編號、才寫入資料庫，編號時間會比 created_at 早幾毫秒
    expect(expiryClockStart({ created_at: created, ecpay_trade_no: `T${at(created) - 5}` }).toISOString())
      .toBe("2026-12-01T00:00:00.000Z");
    expect(expiryClockStart({ created_at: created, ecpay_trade_no: "PAYPAL-XYZ" }).toISOString())
      .toBe("2026-12-01T00:00:00.000Z");
    expect(expiryClockStart({ created_at: created, ecpay_trade_no: null }).toISOString())
      .toBe("2026-12-01T00:00:00.000Z");
  });

  it("提醒時間窗是 [24 小時, 48 小時)", () => {
    const o = (msAgo: number) => ({ created_at: new Date(NOW.getTime() - msAgo).toISOString() });
    expect(isInReminderWindow(o(24 * HOUR - 1), NOW)).toBe(false);
    expect(isInReminderWindow(o(24 * HOUR), NOW)).toBe(true);
    expect(isInReminderWindow(o(48 * HOUR - 1), NOW)).toBe(true);
    expect(isInReminderWindow(o(48 * HOUR), NOW)).toBe(false);
  });

  it("滿 8 天才算逾期", () => {
    const o = (msAgo: number) => ({ created_at: new Date(NOW.getTime() - msAgo).toISOString() });
    expect(isExpired(o(8 * DAY - 1), NOW)).toBe(false);
    expect(isExpired(o(8 * DAY), NOW)).toBe(true);
  });
});

// ─── 排程 ──────────────────────────────────────────────────────────────────

function order(over: Record<string, unknown> = {}) {
  return {
    id:               "order-1",
    user_id:          "user-1",
    created_at:       ago(30 * HOUR),
    ecpay_trade_no:   null,
    payment_method:   "online",
    payment_status:   "pending",
    order_status:     "new",
    coupon_id:        null,
    points_used:      0,
    items:            [{ productId: 7, name: "高山烏龍", quantity: 2, spec: "150g", unitPrice: 600, subtotal: 1200 }],
    total_amount:     1260,
    customer_name:    "測試客人",
    customer_email:   "guest@example.com",
    shipping_address: { type: "home", city: "嘉義市" },
    ...over,
  };
}

const cron = (auth: string | null = "Bearer cron-test-secret") =>
  GET(new NextRequest("https://taiwantea.store/api/cron/expire-unpaid-orders", {
    headers: auth ? { authorization: auth } : {},
  }));
const orderRow = (id = "order-1") => fakeDb.table("orders").find((o) => o.id === id)!;

beforeEach(() => {
  fakeDb.reset();
  process.env.CRON_SECRET = "cron-test-secret";
  for (const m of [h.reminder, h.cancelEmail, h.refundPoints]) m.mockReset();
  h.reminder.mockResolvedValue(undefined);
  h.cancelEmail.mockResolvedValue(undefined);
  h.refundPoints.mockResolvedValue(100);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("排程授權", () => {
  it.each([
    ["沒帶授權", null],
    ["token 錯誤", "Bearer wrong"],
  ])("%s → 401，不寄信、不取消", async (_label, auth) => {
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY) })];
    const res = await cron(auth);
    expect(res.status).toBe(401);
    expect(orderRow().order_status).toBe("new");
    expect(h.cancelEmail).not.toHaveBeenCalled();
  });

  it("環境變數 CRON_SECRET 沒設時，帶「Bearer undefined」也進不來", async () => {
    delete process.env.CRON_SECRET;
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY) })];
    const res = await cron("Bearer undefined");
    expect(res.status).toBe(401);
    expect(orderRow().order_status).toBe("new");
  });
});

describe("第 1 天付款提醒", () => {
  it("下單 30 小時未付款 → 寄一封中文提醒，訂單不動", async () => {
    fakeDb.state.tables.orders = [order()];
    const res = await cron();
    expect(await res.json()).toMatchObject({ reminded: 1, cancelled: 0, errors: 0 });
    expect(h.reminder).toHaveBeenCalledTimes(1);
    expect(h.reminder).toHaveBeenCalledWith(expect.objectContaining({
      orderId: "order-1", paymentMethod: "online", isEn: false, customerEmail: "guest@example.com", totalAmount: 1260,
    }));
    expect(orderRow().order_status).toBe("new");
  });

  it.each([
    ["未滿 24 小時", 20 * HOUR],
    ["已過 48 小時（前一天寄過）", 50 * HOUR],
  ])("%s → 不寄", async (_label, age) => {
    fakeDb.state.tables.orders = [order({ created_at: ago(age) })];
    await cron();
    expect(h.reminder).not.toHaveBeenCalled();
  });

  it("國際 PayPal 訂單 → 英文提醒", async () => {
    fakeDb.state.tables.orders = [order({ payment_method: "paypal", shipping_address: { type: "international" } })];
    await cron();
    expect(h.reminder).toHaveBeenCalledWith(expect.objectContaining({ paymentMethod: "paypal", isEn: true }));
  });

  it("下單 5 天、但 30 小時前在會員中心重新付款 → 依重新取號時間寄提醒", async () => {
    fakeDb.state.tables.orders = [order({ created_at: ago(5 * DAY), ecpay_trade_no: tradeNoAgo(30 * HOUR) })];
    await cron();
    expect(h.reminder).toHaveBeenCalledTimes(1);
  });
});

describe("第 8 天自動取消", () => {
  it("9 天未付款（用了折價券與點數）→ 取消、退券退點、不回補庫存、寄取消信", async () => {
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY), coupon_id: "coupon-1", points_used: 100 })];
    fakeDb.state.tables.coupons = [{ id: "coupon-1", used_at: "2026-12-10T00:00:00Z", order_id: "order-1" }];
    fakeDb.state.tables.coupon_usages = [{ id: "u-1", order_id: "order-1" }, { id: "u-2", order_id: "other" }];

    const res = await cron();
    expect(await res.json()).toMatchObject({ cancelled: 1, pointsRefunded: 1, reminded: 0, errors: 0 });
    expect(orderRow().order_status).toBe("cancelled");
    expect(orderRow().payment_status).toBe("pending");
    expect(fakeDb.table("coupons")[0]).toMatchObject({ used_at: null, order_id: null });
    expect(fakeDb.table("coupon_usages").map((u) => u.id)).toEqual(["u-2"]);
    expect(h.refundPoints).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-1", orderId: "order-1" }));
    expect(fakeDb.state.rpcCalls.filter((c) => c.fn === "increment_stock")).toHaveLength(0);
    expect(h.cancelEmail).toHaveBeenCalledTimes(1);
    expect(h.cancelEmail).toHaveBeenCalledWith(expect.objectContaining({
      orderId: "order-1", isEn: false, returnedPointsOrCoupon: true,
    }));
    expect(h.reminder).not.toHaveBeenCalled();
  });

  it("國際 PayPal 訂單逾期（沒用點數券）→ 取消、英文取消信、不提退點", async () => {
    fakeDb.state.tables.orders = [order({
      created_at: ago(9 * DAY), payment_method: "paypal", shipping_address: { type: "international" },
    })];
    await cron();
    expect(orderRow().order_status).toBe("cancelled");
    expect(h.cancelEmail).toHaveBeenCalledWith(expect.objectContaining({ isEn: true, returnedPointsOrCoupon: false }));
  });

  it("下單 9 天、但 3 天前重新付款（新的超商代碼還有效）→ 不取消", async () => {
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY), ecpay_trade_no: tradeNoAgo(3 * DAY) })];
    await cron();
    expect(orderRow().order_status).toBe("new");
    expect(h.cancelEmail).not.toHaveBeenCalled();
  });

  it("查出來之後、取消之前剛好付款完成 → 不取消、不退點、不寄信", async () => {
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY), coupon_id: "coupon-1", points_used: 100 })];
    fakeDb.state.tables.coupons = [{ id: "coupon-1", used_at: "2026-12-10T00:00:00Z", order_id: "order-1" }];
    // 第一次 from("orders") 是查詢；第二次是取消的更新——在它之前，綠界通知把訂單標成已付款
    const realFrom = fakeDb.client.from;
    let ordersCalls = 0;
    vi.spyOn(fakeDb.client, "from").mockImplementation((table: string) => {
      if (table === "orders" && ++ordersCalls === 2) orderRow().payment_status = "paid";
      return realFrom(table);
    });

    const res = await cron();
    expect(await res.json()).toMatchObject({ cancelled: 0 });
    expect(orderRow()).toMatchObject({ order_status: "new", payment_status: "paid" });
    expect(fakeDb.table("coupons")[0].order_id).toBe("order-1");
    expect(h.refundPoints).not.toHaveBeenCalled();
    expect(h.cancelEmail).not.toHaveBeenCalled();
  });

  it("取消的寫入失敗 → 記為錯誤，不退點、不寄信", async () => {
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY) })];
    fakeDb.state.failUpdatesOn.add("orders");
    const res = await cron();
    expect(await res.json()).toMatchObject({ cancelled: 0, errors: 1 });
    expect(h.refundPoints).not.toHaveBeenCalled();
    expect(h.cancelEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["折價券退回失敗", () => { fakeDb.state.failUpdatesOn.add("coupons"); }],
    ["點數退回失敗", () => { h.refundPoints.mockRejectedValueOnce(new Error("db down")); }],
  ])("%s → 訂單照樣取消、記為錯誤，取消信不宣稱已退回", async (_label, breakIt) => {
    fakeDb.state.tables.orders = [order({ created_at: ago(9 * DAY), coupon_id: "coupon-1", points_used: 100 })];
    fakeDb.state.tables.coupons = [{ id: "coupon-1", used_at: "2026-12-10T00:00:00Z", order_id: "order-1" }];
    breakIt();
    const res = await cron();
    expect(await res.json()).toMatchObject({ cancelled: 1, errors: 1 });
    expect(orderRow().order_status).toBe("cancelled");
    expect(h.cancelEmail).toHaveBeenCalledWith(expect.objectContaining({ returnedPointsOrCoupon: false }));
  });

  it("某筆寄信失敗不影響其他筆", async () => {
    fakeDb.state.tables.orders = [
      order({ id: "order-1" }),
      order({ id: "order-2", created_at: ago(9 * DAY) }),
    ];
    h.reminder.mockRejectedValueOnce(new Error("resend down"));
    const res = await cron();
    expect(await res.json()).toMatchObject({ reminded: 0, cancelled: 1, errors: 1 });
    expect(orderRow("order-2").order_status).toBe("cancelled");
  });
});

describe("不該動的訂單", () => {
  it.each([
    ["貨到付款", { payment_method: "cod" }],
    ["已付款", { payment_status: "paid" }],
    ["已取消", { order_status: "cancelled" }],
    ["已在備貨", { order_status: "preparing", payment_status: "paid" }],
  ])("%s（9 天前與 30 小時前）→ 不提醒、不取消", async (_label, over) => {
    fakeDb.state.tables.orders = [
      order({ id: "old", created_at: ago(9 * DAY), ...over }),
      order({ id: "new", created_at: ago(30 * HOUR), ...over }),
    ];
    const before = JSON.stringify(fakeDb.table("orders"));
    await cron();
    expect(JSON.stringify(fakeDb.table("orders"))).toBe(before);
    expect(h.reminder).not.toHaveBeenCalled();
    expect(h.cancelEmail).not.toHaveBeenCalled();
    expect(h.refundPoints).not.toHaveBeenCalled();
  });
});
