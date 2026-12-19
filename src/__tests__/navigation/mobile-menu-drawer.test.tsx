// @vitest-environment happy-dom
/**
 * 手機選單右側抽屜（2026-12-19 業主選 A 方案）。
 *
 * 業主的原話是客人「點開漢堡選單之後，他突然不知道怎麼關掉」，所以這裡釘住的是
 * 每一種關法都真的會關、關掉後頁面回到能捲動的狀態——鎖捲動沒解開，客人會以為網站壞了。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockPathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, className, onClick }: {
    href: string; children: ReactNode; className?: string; onClick?: () => void;
  }) =>
    createElement("a", {
      href,
      className,
      onClick: (e: Event) => { e.preventDefault(); onClick?.(); },
    }, children),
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

vi.mock("@/context/CartContext", () => ({ useCart: () => ({ totalItems: 0 }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/supabase-client", () => ({ getSupabaseBrowserClient: () => ({}) }));
vi.mock("@/components/LanguageSwitcher", () => ({
  default: () => null,
  QuickLocaleSwitcher: () => null,
}));

import MobileMenuDrawer from "@/components/MobileMenuDrawer";
import Header from "@/components/Header";

// happy-dom 的 matchMedia 不會隨視窗寬度觸發 change；抓住抽屜註冊的監聽，才能模擬「視窗放大到桌機寬」
let mediaListener: ((e: { matches: boolean }) => void) | null = null;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockPathname = "/";
  mockLocale = "zh";
  mediaListener = null;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: (_t: string, l: (e: { matches: boolean }) => void) => { mediaListener = l; },
    removeEventListener: () => { mediaListener = null; },
  })) as unknown as typeof window.matchMedia;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.style.overflow = "";
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const closeButton = () =>
  Array.from(dialog()?.querySelectorAll("button") ?? []).find((b) => b.textContent?.includes("關閉"));
const backdrop = () => document.querySelector<HTMLElement>('[data-testid="mobile-menu-backdrop"]');
const press = (key: string, shiftKey = false) =>
  act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true })); });

function drawer(open: boolean, onClose = vi.fn(), extra: { returnFocusRef?: RefObject<HTMLElement | null> } = {}) {
  return (
    <MobileMenuDrawer open={open} onClose={onClose} title="選單" closeLabel="關閉" {...extra}>
      {/* 用 button 當可聚焦的內容就好；真的導覽連結在下面 Header 的測試裡 */}
      <button type="button">產品</button>
      <button type="button">聯絡我們</button>
    </MobileMenuDrawer>
  );
}

describe("MobileMenuDrawer：右側抽屜", () => {
  it("關著時滑到畫面外且 invisible（Tab 和螢幕閱讀器碰不到），背景不鎖", () => {
    act(() => root.render(drawer(false)));
    const d = dialog()!;
    expect(d.className).toMatch(/\btranslate-x-full\b/);
    expect(d.className).toMatch(/\binvisible\b/);
    expect(backdrop()!.className).toMatch(/\binvisible\b/);
    expect(document.body.style.overflow).toBe("");
  });

  it("用 portal 掛在 body 底下，不在 <header> 裡——否則蓋不過右下角的 AI 顧問按鈕", () => {
    const header = document.createElement("header");
    container.appendChild(header);
    const r = createRoot(header);
    act(() => r.render(drawer(true)));
    expect(dialog()).not.toBeNull();
    expect(dialog()!.closest("header")).toBeNull();
    act(() => r.unmount());
  });

  it("打開：寬度只佔 4/5、背景鎖捲動、焦點落在「關閉」；關上：背景恢復捲動", () => {
    act(() => root.render(drawer(true)));
    const d = dialog()!;
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(d.className).toMatch(/\bw-4\/5\b/);
    expect(d.className).toMatch(/\bmax-w-xs\b/);
    expect(d.className).toMatch(/\btranslate-x-0\b/);
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(closeButton());

    act(() => root.render(drawer(false)));
    expect(document.body.style.overflow).toBe("");
  });

  it("打開時 visibility 不做過渡、立刻 visible；只有關的時候才等滑出去再消失", () => {
    // happy-dom 不算 CSS 過渡，上面的焦點測試在這裡永遠會過；但真的瀏覽器裡，
    // 開的時候若也過渡 visibility，第一格仍是 hidden，focus() 會靜靜失敗（12-19 實機量到）
    act(() => root.render(drawer(true)));
    for (const el of [dialog()!, backdrop()!]) {
      expect(el.className).not.toMatch(/transition-\[[^\]]*visibility/);
    }
    act(() => root.render(drawer(false)));
    for (const el of [dialog()!, backdrop()!]) {
      expect(el.className).toMatch(/transition-\[[^\]]*visibility/);
    }
  });

  it("關閉按鈕上寫著「關閉」兩個字，不是只有 ✕ 圖示", () => {
    act(() => root.render(drawer(true)));
    expect(closeButton()?.textContent?.trim()).toBe("關閉");
  });

  it.each([
    ["點暗色背景", () => act(() => { backdrop()!.click(); })],
    ["按「關閉」", () => act(() => { closeButton()!.click(); })],
    ["按 Esc", () => press("Escape")],
    ["視窗放大到桌機寬（lg）", () => act(() => { mediaListener?.({ matches: true }); })],
  ])("%s 會關", (_name, doIt) => {
    const onClose = vi.fn();
    act(() => root.render(drawer(true, onClose)));
    doIt();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Tab 在抽屜裡循環，不會跑到被蓋住的頁面上", () => {
    act(() => root.render(drawer(true)));
    const items = dialog()!.querySelectorAll("button");
    const last = items[items.length - 1] as HTMLElement;
    last.focus();
    press("Tab");
    expect(document.activeElement).toBe(closeButton());
    press("Tab", true);
    expect(document.activeElement).toBe(last);
  });

  it("關掉後焦點回到 ☰；但焦點已經被別處接走（例如聊天視窗）就不搶", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    const ref: RefObject<HTMLElement | null> = { current: null };
    ref.current = trigger;

    act(() => root.render(drawer(true, vi.fn(), { returnFocusRef: ref })));
    act(() => root.render(drawer(false, vi.fn(), { returnFocusRef: ref })));
    expect(document.activeElement).toBe(trigger);

    const chatInput = document.createElement("input");
    document.body.appendChild(chatInput);
    act(() => root.render(drawer(true, vi.fn(), { returnFocusRef: ref })));
    chatInput.focus();
    act(() => root.render(drawer(false, vi.fn(), { returnFocusRef: ref })));
    expect(document.activeElement).toBe(chatInput);

    trigger.remove();
    chatInput.remove();
  });
});

describe("Header：「☰ 選單」打開抽屜", () => {
  const menuButton = () => container.querySelector<HTMLButtonElement>('button[aria-controls="mobile-menu"]')!;

  it("按鈕寫著「選單」、有外框、高 44px；看得到的字就是它的名字，不另設 aria-label", () => {
    act(() => root.render(createElement(Header)));
    const b = menuButton();
    expect(b.textContent?.trim()).toBe("選單");
    expect(b.className).toMatch(/\bh-11\b/);
    expect(b.className).toMatch(/\bborder\b/);
    expect(b.hasAttribute("aria-label")).toBe(false);
    expect(b.getAttribute("aria-expanded")).toBe("false");
  });

  it("英文版寫 Menu、關閉按鈕寫 Close", () => {
    mockLocale = "en";
    act(() => root.render(createElement(Header)));
    expect(menuButton().textContent?.trim()).toBe("Menu");
    act(() => { menuButton().click(); });
    const close = Array.from(dialog()!.querySelectorAll("button")).find((b) => b.textContent?.includes("Close"));
    expect(close).toBeDefined();
  });

  it("按下去抽屜打開；點選單裡的連結就關、背景恢復捲動", () => {
    act(() => root.render(createElement(Header)));
    act(() => { menuButton().click(); });
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");
    expect(dialog()!.className).toMatch(/\btranslate-x-0\b/);
    expect(document.body.style.overflow).toBe("hidden");

    const link = Array.from(dialog()!.querySelectorAll("a")).find((a) => a.textContent === "產品")!;
    act(() => { link.click(); });
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.body.style.overflow).toBe("");
  });

  it("換頁（例如按手機返回鍵）時選單自動關，不會留著鎖住新頁面的捲動", () => {
    act(() => root.render(createElement(Header)));
    act(() => { menuButton().click(); });
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");

    mockPathname = "/products";
    act(() => root.render(createElement(Header)));
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(dialog()!.className).toMatch(/\binvisible\b/);
    expect(document.body.style.overflow).toBe("");
  });
});
