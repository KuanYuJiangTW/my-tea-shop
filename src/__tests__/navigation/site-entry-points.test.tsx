import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { NAV_ITEMS, isNavActive, stripLocalePrefix } from "@/lib/site-nav";
import {
  BREWING_GUIDE_SLUG,
  BREWING_SECTION_BY_PRODUCT,
  brewingGuideHref,
} from "@/lib/brewing-guide-links";

// 茶知識的站內入口（2026-12-19）：導覽列、頁尾、商品頁「這款怎麼泡」。
//
// 要釘住的都是業主拍板、改錯了畫面不會壞、只會讓客人找不到路的事：
//   1. 導覽列 7 項、順序固定（老客人靠位置記憶），保留「首頁」，不放「嘉義旅遊」
//   2. 目前所在頁有標示（aria-current＋底線），/en 前綴與子頁都算
//   3. 頁尾第一欄有茶知識
//   4. 商品頁連到沖泡攻略那一款的段落，中英文各連各的，沒有段落的茶不顯示

// ── mocks ────────────────────────────────────────────────────────────────────

let mockPathname = "/";
let mockLocale: "zh" | "en" = "zh";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, className, ...rest }: { href: string; children: ReactNode; className?: string; "aria-current"?: string }) =>
    createElement("a", { href, className, "aria-current": rest["aria-current"] }, children),
}));

type Msgs = Record<string, unknown>;
const load = (locale: string): Msgs =>
  JSON.parse(readFileSync(path.join(process.cwd(), "messages", `${locale}.json`), "utf8"));
const MESSAGES = { zh: load("zh"), en: load("en") };

function lookup(obj: unknown, dotted: string): string {
  const v = dotted.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
  if (typeof v !== "string") throw new Error(`缺翻譯鍵：${dotted}`);
  return v;
}

// 用真的 messages 檔，缺鍵會直接丟錯（next-intl 在正式站也是執行期才丟）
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

beforeEach(() => {
  mockPathname = "/";
  mockLocale = "zh";
});

// ── helpers ──────────────────────────────────────────────────────────────────

interface RenderedLink { href: string; label: string; current: boolean; className: string }

/** 抽出某段 HTML 裡所有 <a> 的 href、文字、aria-current、class */
function links(html: string): RenderedLink[] {
  return [...html.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, label]) => ({
    href:      /href="([^"]*)"/.exec(attrs)?.[1] ?? "",
    className: /class="([^"]*)"/.exec(attrs)?.[1] ?? "",
    current:   /aria-current="page"/.test(attrs),
    label,
  }));
}

/** Header 的桌機導覽列（第一個 <nav>）。手機選單要按漢堡才出現，靜態算繪看不到 */
async function desktopNav(): Promise<RenderedLink[]> {
  const { default: Header } = await import("@/components/Header");
  const html = renderToStaticMarkup(createElement(Header));
  const nav = /<nav [^>]*>([\s\S]*?)<\/nav>/.exec(html);
  if (!nav) throw new Error("找不到桌機導覽列");
  return links(nav[1]);
}

const ZH_LABELS = ["首頁", "產品", "製茶過程", "茶山體驗", "茶知識", "關於我們", "聯絡我們"];
const EN_LABELS = ["Home", "Products", "Tea Process", "Tea Experiences", "Tea Guide", "About Us", "Contact"];

// ── 1. 導覽列項目與順序 ─────────────────────────────────────────────────────────

describe("導覽列：7 項、順序固定", () => {
  it("項目與順序：首頁｜產品｜製茶過程｜茶山體驗｜茶知識｜關於我們｜聯絡我們", () => {
    expect(NAV_ITEMS.map((i) => i.key)).toEqual([
      "home", "products", "process", "experiences", "teaGuide", "about", "contact",
    ]);
    expect(NAV_ITEMS.map((i) => i.path)).toEqual([
      "/", "/products", "/process", "/experiences", "/tea-guide", "/about", "/contact",
    ]);
  });

  it("不放「嘉義旅遊」——/travel 還沒有文章，第一篇上線才加", () => {
    expect(NAV_ITEMS.some((i) => i.path.startsWith("/travel"))).toBe(false);
  });

  it("中文 Header 實際算繪出的順序與網址", async () => {
    const nav = await desktopNav();
    expect(nav.map((l) => l.label)).toEqual(ZH_LABELS);
    expect(nav.map((l) => l.href)).toEqual([
      "/", "/products", "/process", "/experiences", "/tea-guide", "/about", "/contact",
    ]);
  });

  it("英文 Header：同樣順序、英文標籤、網址加 /en", async () => {
    mockLocale = "en";
    mockPathname = "/en";
    const nav = await desktopNav();
    expect(nav.map((l) => l.label)).toEqual(EN_LABELS);
    for (const l of nav) expect(l.href.startsWith("/en")).toBe(true);
    expect(nav[4].href).toBe("/en/tea-guide");
  });

  it("中英文的 common.nav 都有每一個導覽鍵", () => {
    for (const loc of ["zh", "en"] as const) {
      for (const { key } of NAV_ITEMS) expect(() => lookup(MESSAGES[loc], `common.nav.${key}`)).not.toThrow();
    }
    expect(lookup(MESSAGES.zh, "common.nav.teaGuide")).toBe("茶知識");
    expect(lookup(MESSAGES.en, "common.nav.teaGuide")).toBe("Tea Guide");
  });
});

// ── 2. 目前所在頁 ──────────────────────────────────────────────────────────────

describe("導覽列：目前所在頁標示", () => {
  // [網址, 應該亮的項目（null＝都不亮）]
  const cases: [string, string | null][] = [
    ["/",                                       "首頁"],
    ["/en",                                     "首頁"],
    ["/en/",                                    "首頁"],
    ["/tea-guide",                              "茶知識"],
    ["/tea-guide/how-to-brew-taiwan-tea",       "茶知識"],
    ["/en/tea-guide/how-to-brew-taiwan-tea",    "茶知識"],
    ["/products",                               "產品"],
    ["/products/alishan-jin-xuan",              "產品"],
    ["/en/products/red-oolong",                 "產品"],
    ["/experiences/egret-watching",             "茶山體驗"],
    ["/process",                                "製茶過程"],
    ["/about",                                  "關於我們"],
    ["/contact",                                "聯絡我們"],
    ["/cart",                                   null],
    ["/travel",                                 null],
    ["/alishan-tea",                            null],
    ["/tea-guide-old",                          null], // 路徑段比對，不是字首比對
  ];

  it.each(cases)("%s → %s", async (pathname, expected) => {
    mockPathname = pathname;
    const nav = await desktopNav();
    const current = nav.filter((l) => l.current);
    if (expected === null) {
      expect(current).toEqual([]);
    } else {
      expect(current.map((l) => l.label)).toEqual([expected]);
      // 不只靠顏色：目前頁要有底線（WCAG 1.4.1）
      expect(current[0].className).toContain("underline");
      expect(current[0].className).toContain("text-tea-green-ink");
    }
    // 非目前頁不能帶底線，否則就分不出來了
    for (const l of nav.filter((x) => !x.current)) expect(l.className).not.toMatch(/(^|\s)underline(\s|$)/);
  });

  it("手機選單用同一份判斷（同樣帶 aria-current）", () => {
    // 手機選單要點漢堡才出現，靜態算繪看不到；改看原始碼確認兩處都接了 active
    const src = readFileSync(path.join(process.cwd(), "src/components/Header.tsx"), "utf8");
    expect(src.match(/aria-current=\{link\.active \? "page" : undefined\}/g)).toHaveLength(2);
  });

  it("isNavActive 的邊界：空值、尾斜線、/en 前綴", () => {
    expect(isNavActive(null, "/")).toBe(false);
    expect(isNavActive("", "/tea-guide")).toBe(false);
    expect(isNavActive("/tea-guide/", "/tea-guide")).toBe(true);
    expect(isNavActive("/en/tea-guide", "/tea-guide")).toBe(true);
    expect(isNavActive("/en", "/tea-guide")).toBe(false);
    expect(isNavActive("/english", "/")).toBe(false);
    expect(stripLocalePrefix("/english")).toBe("/english");
    expect(stripLocalePrefix("/en/about")).toBe("/about");
  });
});

// ── 3. 頁尾 ──────────────────────────────────────────────────────────────────

describe("頁尾：第一欄有茶知識", () => {
  async function footerLinks() {
    const { default: Footer } = await import("@/components/Footer");
    return links(renderToStaticMarkup(createElement(Footer)));
  }

  it("中文：連到 /tea-guide，排在製茶過程與關於我們之間（與導覽列相對順序一致）", async () => {
    const hrefs = (await footerLinks()).map((l) => l.href);
    const i = hrefs.indexOf("/tea-guide");
    expect(i).toBeGreaterThan(-1);
    expect(hrefs[i - 1]).toBe("/process");
    expect(hrefs[i + 1]).toBe("/about");
    expect((await footerLinks())[i].label).toBe("茶知識");
  });

  it("英文：連到 /en/tea-guide，標籤 Tea Guide", async () => {
    mockLocale = "en";
    const link = (await footerLinks()).find((l) => l.href === "/en/tea-guide");
    expect(link?.label).toBe("Tea Guide");
  });
});

// ── 4. 商品頁「這款怎麼泡 →」 ─────────────────────────────────────────────────────

describe("商品頁：沖泡攻略段落對應表", () => {
  it("五款茶對到各自的段落（2026-12-19 從正式站中英文兩頁對過）", () => {
    expect(BREWING_GUIDE_SLUG).toBe("how-to-brew-taiwan-tea");
    expect(BREWING_SECTION_BY_PRODUCT).toEqual({
      "alishan-high-mountain-oolong": "section-077502",
      "alishan-jin-xuan":             "section-59c0bf",
      "four-seasons-spring":          "section-305796",
      "red-oolong":                   "section-d72c67",
      "honey-black-tea":              "section-a34458",
    });
  });

  it("中文頁連中文版、英文頁連英文版", () => {
    expect(brewingGuideHref("alishan-jin-xuan", false)).toBe("/tea-guide/how-to-brew-taiwan-tea#section-59c0bf");
    expect(brewingGuideHref("alishan-jin-xuan", true)).toBe("/en/tea-guide/how-to-brew-taiwan-tea#section-59c0bf");
    expect(brewingGuideHref("honey-black-tea", true)).toBe("/en/tea-guide/how-to-brew-taiwan-tea#section-a34458");
  });

  it("沒有對應段落的茶回 null（頁面不顯示連結）", () => {
    expect(brewingGuideHref("dong-ding-oolong", false)).toBeNull();
    expect(brewingGuideHref(undefined, false)).toBeNull();
    expect(brewingGuideHref("", true)).toBeNull();
    // 物件原型上的名字不能被當成有段落
    expect(brewingGuideHref("constructor", false)).toBeNull();
    expect(brewingGuideHref("toString", true)).toBeNull();
  });

  it("中英文都有連結文字", () => {
    expect(lookup(MESSAGES.zh, "productDetail.brewLink")).toBe("這款怎麼泡");
    expect(lookup(MESSAGES.en, "productDetail.brewLink")).toBe("How to brew this tea");
  });

  it("商品頁用這張表、沒有段落時整條連結不出現", () => {
    // 商品頁是 async server component、要 mock 一整串資料來源；這裡只確認接線
    const src = readFileSync(path.join(process.cwd(), "src/app/products/[slug]/page.tsx"), "utf8");
    expect(src).toContain("brewingGuideHref(slug, isEn)");
    expect(src).toMatch(/\{brewHref && \(\s*<Link\s+href=\{brewHref\}/);
  });
});

// ── 5. 手機選單的尺寸（2026-12-19 業主決定：客群有不少中老年人）──────────────────────

describe("手機選單：「☰ 選單」高 44px、每項 48px 高、字級大一階", () => {
  const src = () => readFileSync(path.join(process.cwd(), "src/components/Header.tsx"), "utf8");

  it("「☰ 選單」按鈕高 44px（h-11），不是原本 p-2 撐出來的 38px；伺服器算繪就看得到「選單」兩個字", async () => {
    const { default: Header } = await import("@/components/Header");
    const html = renderToStaticMarkup(createElement(Header));
    const m = /(<button [^>]*aria-controls="mobile-menu"[^>]*>)([\s\S]*?)<\/button>/.exec(html);
    expect(m).not.toBeNull();
    const [, btn, inner] = m!;
    expect(btn).toMatch(/\bh-11\b/);
    expect(btn).toMatch(/aria-expanded="false"/);
    expect(inner.replace(/<[^>]+>/g, "").trim()).toBe("選單");
  });

  it("共用尺寸是 48px 高（min-h-12）、18px 字（text-body-lg）", async () => {
    const { MOBILE_MENU_ITEM } = await import("@/components/Header");
    expect(MOBILE_MENU_ITEM.split(" ")).toEqual(expect.arrayContaining(["min-h-12", "text-body-lg"]));
  });

  it("選單裡每一項都套用共用尺寸，沒有哪一項還留著舊的小尺寸", () => {
    // 手機選單要點 ☰ 才出現，靜態算繪看不到；改看原始碼
    const s = src();
    const start = s.indexOf("{/* Mobile Nav */}");
    expect(start).toBeGreaterThan(0);
    const mobile = s.slice(start);
    // 導覽連結、AI 茶葉顧問、會員、登出、登入，共 5 處
    expect(mobile.match(/\$\{MOBILE_MENU_ITEM\}/g)?.length).toBe(5);
    expect(mobile).not.toMatch(/py-2\.5/);
    expect(mobile).not.toMatch(/\btext-label\b/);
  });
});
