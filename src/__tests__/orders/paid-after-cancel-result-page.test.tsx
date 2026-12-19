// @vitest-environment happy-dom
/**
 * PayPal 結果頁遇到「訂單已取消」時要講清楚（openspec: paid-after-cancel-guard）。
 *
 * 原本的失敗畫面寫「付款處理失敗，您可以重新嘗試或取消訂單退還點數」——對已取消的訂單，
 * 這句話兩個建議都錯，還會秀出伺服器的英文錯誤字串。客人最需要知道的是「到底有沒有被扣錢」。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockSearch = "";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) =>
    createElement("a", { href, className }, children),
}));

type Msgs = Record<string, unknown>;
const load = (locale: string): Msgs =>
  JSON.parse(readFileSync(path.join(process.cwd(), "messages", `${locale}.json`), "utf8"));
const MESSAGES = { zh: load("zh"), en: load("en") };
let mockLocale: "zh" | "en" = "zh";
function lookup(obj: unknown, dotted: string): string {
  const v = dotted.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
  if (typeof v !== "string") throw new Error(`缺翻譯鍵：${dotted}`);
  return v;
}
vi.mock("next-intl", () => ({
  useLocale: () => mockLocale,
  useTranslations: (ns: string) => (key: string) => lookup(MESSAGES[mockLocale], `${ns}.${key}`),
}));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ clearCart: () => {} }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-1" }, loading: false }) }));

import ResultClient from "@/app/order/result/ResultClient";

const zh = (MESSAGES.zh as { orderResult: Record<string, string> }).orderResult;
const en = (MESSAGES.en as { orderResult: Record<string, string> }).orderResult;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockLocale = "zh";
  mockSearch = "paypal=success&token=PP-1";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderWithCaptureResponse(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
  await act(async () => { root.render(createElement(ResultClient)); });
  // 等 capture 的 fetch → json → setState 跑完
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container.textContent ?? "";
}

describe("PayPal 結果頁：訂單已取消時的說明", () => {
  it("ORDER_CANCELLED → 告訴客人訂單已取消、PayPal 沒有扣款；不叫他重試、不秀英文錯誤", async () => {
    const text = await renderWithCaptureResponse(409, {
      error: "This order has been cancelled. PayPal was not charged.", code: "ORDER_CANCELLED",
    });
    expect(text).toContain(zh.paypalOrderCancelledTitle);
    expect(text).toContain(zh.paypalOrderCancelledDesc);
    expect(text).not.toContain(zh.paypalCaptureFailedDesc);
    expect(text).not.toContain("PayPal was not charged");
  });

  it("PAID_AFTER_CANCEL → 告訴客人收到付款、我們會聯絡退款", async () => {
    const text = await renderWithCaptureResponse(409, {
      error: "Payment received for a cancelled order", code: "PAID_AFTER_CANCEL",
    });
    expect(text).toContain(zh.paypalPaidAfterCancelTitle);
    expect(text).toContain(zh.paypalPaidAfterCancelDesc);
    expect(text).not.toContain(zh.paypalCaptureFailed);
    expect(text).not.toContain("Payment received for a cancelled order");
  });

  it("英文版同樣顯示對應文案", async () => {
    mockLocale = "en";
    const text = await renderWithCaptureResponse(409, { error: "x", code: "ORDER_CANCELLED" });
    expect(text).toContain(en.paypalOrderCancelledTitle);
    expect(text).toContain(en.paypalOrderCancelledDesc);
  });

  it("其他失敗維持原本的畫面與錯誤字串", async () => {
    const text = await renderWithCaptureResponse(400, { error: "PayPal capture failed: 500" });
    expect(text).toContain(zh.paypalCaptureFailed);
    expect(text).toContain(zh.paypalCaptureFailedDesc);
    expect(text).toContain("PayPal capture failed: 500");
  });
});
