import { describe, it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { RichNode } from "@/lib/article-rich-text";

// rich text 內文的實際算繪（article-content-upgrade D2、D4）。
// 2026-12-18 上線時 Sanity 還沒有任何 rich text 文章，正式站驗不到，所以在這裡用
// 靜態算繪釘住：連結種類、/en 前綴、清單、表格、圖片替代文字。
// next/link、next/image 換成最單純的元素——要驗的是我們給它們什麼，不是它們自己。

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) =>
    createElement("a", { href, className, "data-next-link": "" }, children),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }),
}));

async function render(blocks: RichNode[], isEn = false): Promise<string> {
  const { default: RichTextBody } = await import("@/components/article/RichTextBody");
  return renderToStaticMarkup(createElement(RichTextBody, { blocks, isEn }));
}

function linkBlock(href: string, text = "連結"): RichNode {
  return {
    _type: "block", _key: "p", style: "normal",
    children: [{ _type: "span", _key: "s", text, marks: ["l"] }],
    markDefs: [{ _type: "link", _key: "l", href }],
  };
}

describe("RichTextBody 算繪", () => {
  it("站內連結走 next/link，英文頁自動加 /en", async () => {
    const zh = await render([linkBlock("/products/alishan-jin-xuan")]);
    expect(zh).toContain('href="/products/alishan-jin-xuan"');
    expect(zh).toContain("data-next-link");

    const en = await render([linkBlock("/products/alishan-jin-xuan")], true);
    expect(en).toContain('href="/en/products/alishan-jin-xuan"');
  });

  it("外部連結開新分頁並帶 noopener noreferrer", async () => {
    const html = await render([linkBlock("https://example.com/schedule")]);
    expect(html).toContain('href="https://example.com/schedule"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("data-next-link");
  });

  it("tel: 是一般連結，不開新分頁", async () => {
    const html = await render([linkBlock("tel:0972619391", "0972-619-391")]);
    expect(html).toContain('href="tel:0972619391"');
    expect(html).not.toContain('target="_blank"');
    expect(html).not.toContain("data-next-link");
  });

  it("項目清單與編號清單", async () => {
    const html = await render([
      { _type: "block", _key: "a", style: "normal", listItem: "bullet", level: 1, children: [{ _type: "span", _key: "x", text: "水溫 95 度", marks: [] }], markDefs: [] },
      { _type: "block", _key: "b", style: "normal", listItem: "bullet", level: 1, children: [{ _type: "span", _key: "y", text: "浸泡 1 分鐘", marks: [] }], markDefs: [] },
      { _type: "block", _key: "c", style: "normal", listItem: "number", level: 1, children: [{ _type: "span", _key: "z", text: "第一步", marks: [] }], markDefs: [] },
    ]);
    expect(html).toMatch(/<ul[^>]*>.*水溫 95 度.*浸泡 1 分鐘.*<\/ul>/);
    expect(html).toMatch(/<ol[^>]*>.*第一步.*<\/ol>/);
  });

  it("表格：第一列是表頭，外層可以橫向捲動", async () => {
    const html = await render([{
      _type: "simpleTable", _key: "t", caption: "五款茶的沖泡參數", hasHeaderRow: true,
      rows: [{ cells: ["茶款", "水溫"] }, { cells: ["高山烏龍", "95°C"] }],
    }]);
    expect(html).toContain("overflow-x-auto");
    expect(html).toMatch(/<thead[^>]*>.*<th[^>]*scope="col"[^>]*>茶款<\/th>/);
    expect(html).toMatch(/<tbody>.*<td[^>]*>高山烏龍<\/td>/);
    expect(html).toContain("五款茶的沖泡參數");
  });

  it("表格關掉表頭時，第一列也是內容", async () => {
    const html = await render([{
      _type: "simpleTable", _key: "t", hasHeaderRow: false,
      rows: [{ cells: ["高山烏龍", "95°C"] }, { cells: ["金萱", "90°C"] }],
    }]);
    expect(html).not.toContain("<thead");
    expect(html).toMatch(/<td[^>]*>高山烏龍<\/td>/);
  });

  it("圖片輸出替代文字與圖說；沒有網址的圖片不輸出", async () => {
    const html = await render([
      { _type: "image", _key: "i", url: "https://cdn.sanity.io/images/x.jpg", width: 1200, height: 800, alt: "剛泡好的高山烏龍茶湯", caption: "第一泡" },
      { _type: "image", _key: "j", alt: "沒有網址" },
    ]);
    expect(html).toContain('alt="剛泡好的高山烏龍茶湯"');
    expect(html).toContain("<figcaption");
    expect(html).toContain("第一泡");
    expect(html).not.toContain("沒有網址");
  });

  it("粗體與段落內小標", async () => {
    const html = await render([
      { _type: "block", _key: "h", style: "h3", children: [{ _type: "span", _key: "a", text: "冷泡", marks: [] }], markDefs: [] },
      { _type: "block", _key: "p", style: "normal", children: [{ _type: "span", _key: "b", text: "放冰箱 6 小時", marks: ["strong"] }], markDefs: [] },
    ]);
    expect(html).toMatch(/<h3[^>]*>冷泡<\/h3>/);
    expect(html).toMatch(/<strong[^>]*>放冰箱 6 小時<\/strong>/);
  });
});
