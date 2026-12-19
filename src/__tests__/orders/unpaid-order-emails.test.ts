/**
 * 未付款訂單的提醒信與取消信內容（openspec: unpaid-order-expiry）。
 *
 * 綠界提醒信最重要的一句是「有代碼就直接繳，不要再按重新付款」：重新付款會重新取號、
 * 覆寫交易編號，拿舊代碼繳的錢目前對不到訂單。國際客人（目前都是 PayPal）要收到英文信，
 * 連結要指向英文版頁面。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({ Resend: class { emails = { send: h.send }; } }));

import { sendOrderAutoCancelledEmail, sendOrderPaymentReminderEmail } from "@/lib/email";

const base = {
  orderId:       "88608526-0be9-41e8-966b-13ea44134066",
  customerName:  "王小明",
  customerEmail: "guest@example.com",
  totalAmount:   2550,
};
const sent = () => h.send.mock.calls[0][0] as { to: string; subject: string; html: string };

beforeEach(() => {
  h.send.mockReset().mockResolvedValue({ id: "email-1" });
  process.env.NEXT_PUBLIC_BASE_URL = "https://taiwantea.store";
});

describe("付款提醒信", () => {
  it("綠界（中文）：勸已有代碼的人直接繳、不要重新付款，並寫出繳費期限", async () => {
    await sendOrderPaymentReminderEmail({ ...base, paymentMethod: "online", isEn: false });
    const m = sent();
    expect(m.to).toBe("guest@example.com");
    expect(m.subject).toBe("【霧抉茶】您的訂單 #886085260B 尚未完成付款");
    expect(m.html).toContain("不需要再按「重新付款」");
    expect(m.html).toContain("超商代碼與超商條碼 7 天、ATM 3 天");
    expect(m.html).toContain("NT$ 2,550");
    expect(m.html).toContain('href="https://taiwantea.store/account?tab=orders"');
    expect(m.html).toContain("8 天內仍未付款，系統會自動取消");
  });

  it("PayPal（中文）：只講重新付款，不提超商代碼", async () => {
    await sendOrderPaymentReminderEmail({ ...base, paymentMethod: "paypal", isEn: false });
    const m = sent();
    expect(m.html).toContain("PayPal 付款視窗如果被關掉了");
    expect(m.html).not.toContain("超商");
  });

  it("國際 PayPal（英文）：英文主旨、英文內文、英文版連結", async () => {
    await sendOrderPaymentReminderEmail({ ...base, paymentMethod: "paypal", isEn: true });
    const m = sent();
    expect(m.subject).toBe("[Wu Jue Tea] Your order #886085260B is awaiting payment");
    expect(m.html).toContain('<html lang="en">');
    expect(m.html).toContain('href="https://taiwantea.store/en/account?tab=orders"');
    expect(m.html).toContain("Retry Payment");
    expect(m.html).not.toContain("親愛的");
    expect(m.html).not.toContain("convenience");
  });

  it("客人姓名會跳脫，不會變成 HTML", async () => {
    await sendOrderPaymentReminderEmail({ ...base, customerName: '<img src=x onerror="alert(1)">', paymentMethod: "online", isEn: false });
    const m = sent();
    expect(m.html.match(/<img\b/g)).toBeNull();
    expect(m.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("自動取消信", () => {
  it("中文、有用點數券：說明已退回，並給電話與聯絡頁（寄件人是 noreply，回信收不到）", async () => {
    await sendOrderAutoCancelledEmail({ ...base, paymentMethod: "online", isEn: false, returnedPointsOrCoupon: true });
    const m = sent();
    expect(m.subject).toBe("【霧抉茶】訂單 #886085260B 已自動取消（逾期未付款）");
    expect(m.html).toContain("超過 8 天沒有完成付款，系統已自動取消");
    expect(m.html).toContain("點數與折價券已經退回");
    expect(m.html).toContain('href="https://taiwantea.store/contact"');
    expect(m.html).toContain("0972-619-391");
    expect(m.html).toContain('href="https://taiwantea.store/products"');
    expect(m.html).not.toContain("回覆此信");
  });

  it("沒用點數券 → 不提退回", async () => {
    await sendOrderAutoCancelledEmail({ ...base, paymentMethod: "paypal", isEn: false, returnedPointsOrCoupon: false });
    expect(sent().html).not.toContain("點數與折價券");
  });

  it("國際（英文）：英文內文與英文版連結", async () => {
    await sendOrderAutoCancelledEmail({ ...base, paymentMethod: "paypal", isEn: true, returnedPointsOrCoupon: false });
    const m = sent();
    expect(m.subject).toBe("[Wu Jue Tea] Order #886085260B cancelled (unpaid)");
    expect(m.html).toContain("wasn't paid within 8 days");
    expect(m.html).toContain('href="https://taiwantea.store/en/contact"');
    expect(m.html).toContain('href="https://taiwantea.store/en/products"');
    expect(m.html).toContain("+886 972-619-391");
    expect(m.html).not.toContain("親愛的");
  });
});
