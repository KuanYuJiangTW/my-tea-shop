import { describe, it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Product } from "@/types";

// 文末推薦茶葉的算繪（article-content-upgrade D6）。上線時還沒有文章設定推薦茶葉，
// 正式站看不到這個區塊，所以在這裡釘住：連到產品詳細頁、英文頁加 /en、英文欄位優先、
// 沒有茶時整個區塊不出現。

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) =>
    createElement("a", { href, className }, children),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }),
}));

const JIN_XUAN = {
  id: 2, slug: "alishan-jin-xuan", name: "阿里山金萱", nameEn: "Alishan Jin Xuan",
  origin: "嘉義阿里山", originEn: "Alishan, Chiayi", altitude: "800m",
  image: "https://example.supabase.co/storage/v1/object/public/products/jin-xuan.jpg",
} as unknown as Product;

async function render(products: Product[], isEn = false): Promise<string> {
  const { default: RelatedProducts } = await import("@/components/article/RelatedProducts");
  return renderToStaticMarkup(createElement(RelatedProducts, { products, isEn, title: "文中提到的茶", cta: "看這款茶" }));
}

describe("RelatedProducts 算繪", () => {
  it("連到產品詳細頁，顯示品名、產地與海拔", async () => {
    const html = await render([JIN_XUAN]);
    expect(html).toContain('href="/products/alishan-jin-xuan"');
    expect(html).toContain("阿里山金萱");
    expect(html).toContain("嘉義阿里山 · 800m");
    expect(html).toContain('alt="阿里山金萱"');
  });

  it("英文頁加 /en、用英文品名與產地", async () => {
    const html = await render([JIN_XUAN], true);
    expect(html).toContain('href="/en/products/alishan-jin-xuan"');
    expect(html).toContain("Alishan Jin Xuan");
    expect(html).toContain("Alishan, Chiayi · 800m");
  });

  it("沒有茶時整個區塊不出現（連標題都沒有）", async () => {
    expect(await render([])).toBe("");
  });

  it("不寫來源標示——自家茶園／合作茶農交給產品詳細頁講", async () => {
    const html = await render([JIN_XUAN]);
    expect(html).not.toContain("自家茶園");
    expect(html).not.toContain("合作茶農");
  });
});
