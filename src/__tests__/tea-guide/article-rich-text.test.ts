import { describe, it, expect } from "vitest";

import { linkifyParagraph } from "@/lib/article-links";
import { articleCategory, articleListPath, articlePath } from "@/lib/article-paths";
import {
  contentToPlainParagraphs,
  hasRichContent,
  linkKind,
  linkifyRichBlocks,
  localizeHref,
  resolveRelatedProducts,
  sectionContent,
  type RichNode,
  type RichTextBlock,
} from "@/lib/article-rich-text";

// openspec change `article-content-upgrade`（2026-12-18）：文章內文加 rich text、
// 推薦茶葉、分類與旅遊區。這裡釘住 design D1、D3–D7 的純函式行為。

function block(text: string, extra: Partial<RichTextBlock> = {}): RichTextBlock {
  return { _type: "block", _key: "b1", style: "normal", children: [{ _type: "span", _key: "s1", text, marks: [] }], markDefs: [], ...extra };
}

const EXPERIENCE = { name: "萬鷺朝鳳・茶山導覽", href: "/experiences/cattle-egret-tour" };

describe("分類與網址（D7）", () => {
  it("未填分類的舊文章是茶知識，網址留在 /tea-guide", () => {
    expect(articleCategory({})).toBe("tea");
    expect(articleCategory({ category: null })).toBe("tea");
    expect(articlePath({ slug: "cattle-egret-viewing-guide" })).toBe("/tea-guide/cattle-egret-viewing-guide");
  });

  it("旅遊文章的網址在 /travel", () => {
    expect(articleCategory({ category: "travel" })).toBe("travel");
    expect(articlePath({ slug: "chiayi-to-alishan", category: "travel" })).toBe("/travel/chiayi-to-alishan");
    expect(articleListPath("travel")).toBe("/travel");
  });

  it("不認得的分類值當茶知識，不會產生奇怪的網址", () => {
    expect(articlePath({ slug: "x", category: "food" })).toBe("/tea-guide/x");
  });
});

describe("段落取內文（D1）", () => {
  const rich   = [block("中文 rich text")];
  const richEn = [block("English rich text")];

  it("中文頁：rich text 優先，沒有才用舊的純文字", () => {
    expect(sectionContent({ body: rich, paragraphs: ["舊文"] }, false)).toEqual({ kind: "rich", blocks: rich });
    expect(sectionContent({ paragraphs: ["舊文"] }, false)).toEqual({ kind: "plain", paragraphs: ["舊文"] });
  });

  it("英文頁：先找英文（不管哪種格式），都沒有才退回中文", () => {
    expect(sectionContent({ body: rich, bodyEn: richEn }, true)).toEqual({ kind: "rich", blocks: richEn });
    // 中文改用 rich text、英文還是舊欄位：英文頁要顯示英文，不能掉回中文
    expect(sectionContent({ body: rich, paragraphsEn: ["Old English"] }, true))
      .toEqual({ kind: "plain", paragraphs: ["Old English"] });
    expect(sectionContent({ body: rich }, true)).toEqual({ kind: "rich", blocks: rich });
    expect(sectionContent({ paragraphs: ["舊文"] }, true)).toEqual({ kind: "plain", paragraphs: ["舊文"] });
  });

  it("Studio 清空後留下的空白段落不算有內容", () => {
    const empty = [block("   ")];
    expect(hasRichContent(empty)).toBe(false);
    expect(sectionContent({ body: empty, paragraphs: ["舊文"] }, false)).toEqual({ kind: "plain", paragraphs: ["舊文"] });
  });

  it("只有圖片也算有內容", () => {
    expect(hasRichContent([{ _type: "image", url: "https://cdn.sanity.io/x.jpg", alt: "茶園" }])).toBe(true);
  });

  it("什麼都沒有時回空段落，不拋錯", () => {
    expect(sectionContent({}, true)).toEqual({ kind: "plain", paragraphs: [] });
  });
});

describe("轉純文字給 FAQPage（D5）", () => {
  it("連結只留文字、清單項目各自成行、圖片略過、表格每列一行", () => {
    const blocks: RichNode[] = [
      {
        _type: "block", _key: "p", style: "normal",
        children: [
          { _type: "span", _key: "a", text: "先看", marks: [] },
          { _type: "span", _key: "b", text: "沖泡總表", marks: ["lnk"] },
        ],
        markDefs: [{ _type: "link", _key: "lnk", href: "/tea-guide/brewing" }],
      },
      block("水溫 95 度", { _key: "l1", listItem: "bullet" }),
      block("浸泡 1 分鐘", { _key: "l2", listItem: "bullet" }),
      { _type: "image", _key: "img", url: "https://cdn.sanity.io/x.jpg", alt: "茶湯" },
      {
        _type: "simpleTable", _key: "t", hasHeaderRow: true,
        rows: [{ cells: ["茶款", "水溫"] }, { cells: ["高山烏龍", "95°C"] }],
      },
    ];
    const lines = contentToPlainParagraphs({ kind: "rich", blocks });
    expect(lines).toEqual(["先看沖泡總表", "水溫 95 度", "浸泡 1 分鐘", "茶款 / 水溫", "高山烏龍 / 95°C"]);
    expect(lines.join("\n")).not.toContain("/tea-guide/brewing");
  });

  it("舊的純文字段落原樣回傳", () => {
    expect(contentToPlainParagraphs({ kind: "plain", paragraphs: ["a", "b"] })).toEqual(["a", "b"]);
  });
});

describe("rich text 的自動連結（D3）", () => {
  it("沒有手動連結的文字：電話轉成 tel: 連結", () => {
    const [out] = linkifyRichBlocks([block("出發前打 0972-619-391 問鳥況")], [], new Set()) as RichTextBlock[];
    const linkSpan = out.children.find(c => c.text === "0972-619-391");
    expect(linkSpan).toBeDefined();
    const def = out.markDefs?.find(d => linkSpan!.marks!.includes(d._key));
    expect(def).toEqual(expect.objectContaining({ _type: "link", href: "tel:0972619391" }));
    expect(out.children.map(c => c.text).join("")).toBe("出發前打 0972-619-391 問鳥況");
  });

  it("手動連結裡的文字不再套自動連結", () => {
    const manual: RichTextBlock = {
      _type: "block", _key: "m", style: "normal",
      children: [{ _type: "span", _key: "s", text: "萬鷺朝鳳・茶山導覽", marks: ["mine"] }],
      markDefs: [{ _type: "link", _key: "mine", href: "/experiences/other" }],
    };
    const [out] = linkifyRichBlocks([manual], [EXPERIENCE], new Set()) as RichTextBlock[];
    expect(out).toBe(manual);
  });

  it("粗體等標記在拆開的片段上保留", () => {
    const bold: RichTextBlock = {
      _type: "block", _key: "b", style: "normal",
      children: [{ _type: "span", _key: "s", text: "打 0972-619-391 就好", marks: ["strong"] }],
      markDefs: [],
    };
    const [out] = linkifyRichBlocks([bold], [], new Set()) as RichTextBlock[];
    expect(out.children.every(c => c.marks?.includes("strong"))).toBe(true);
  });

  it("體驗名稱「全文只連第一次」跨純文字與 rich text 段落一起算", () => {
    const linked = new Set<string>();
    // 第一段是舊的純文字段落，已經連過
    const first = linkifyParagraph("想聽解說可以預約萬鷺朝鳳・茶山導覽", [EXPERIENCE], linked);
    expect(first.some(seg => typeof seg !== "string")).toBe(true);
    // 第二段是 rich text：同一個名稱不再連
    const [out] = linkifyRichBlocks([block("萬鷺朝鳳・茶山導覽每天下午出發")], [EXPERIENCE], linked) as RichTextBlock[];
    expect(out.markDefs ?? []).toHaveLength(0);
  });

  it("不修改傳入的資料", () => {
    const input = [block("0972-619-391")];
    const snapshot = JSON.parse(JSON.stringify(input));
    linkifyRichBlocks(input, [], new Set());
    expect(input).toEqual(snapshot);
  });

  it("圖片與表格原樣通過", () => {
    const img: RichNode = { _type: "image", _key: "i", url: "https://cdn.sanity.io/x.jpg", alt: "a" };
    expect(linkifyRichBlocks([img], [EXPERIENCE], new Set())[0]).toBe(img);
  });
});

describe("連結（D4）", () => {
  it("站內連結在英文頁加 /en，已經有 /en 的不重複加", () => {
    expect(localizeHref("/products/alishan-jin-xuan", true)).toBe("/en/products/alishan-jin-xuan");
    expect(localizeHref("/products/alishan-jin-xuan", false)).toBe("/products/alishan-jin-xuan");
    expect(localizeHref("/en/products/alishan-jin-xuan", true)).toBe("/en/products/alishan-jin-xuan");
    expect(localizeHref("/en", true)).toBe("/en");
    expect(localizeHref("/", true)).toBe("/en");
  });

  it("/en 開頭但其實是別的路徑（例如 /english）仍然要加前綴", () => {
    expect(localizeHref("/english-guide", true)).toBe("/en/english-guide");
  });

  it("外部、tel、mailto 一律原樣", () => {
    expect(localizeHref("https://example.com/a", true)).toBe("https://example.com/a");
    expect(localizeHref("tel:0972619391", true)).toBe("tel:0972619391");
    expect(localizeHref("//cdn.example.com/x", true)).toBe("//cdn.example.com/x");
  });

  it("連結種類", () => {
    expect(linkKind("/products/x")).toBe("internal");
    expect(linkKind("tel:0972619391")).toBe("plain");
    expect(linkKind("mailto:a@b.c")).toBe("plain");
    expect(linkKind("https://example.com")).toBe("external");
    expect(linkKind("//example.com")).toBe("external");
  });
});

describe("文末推薦茶葉（D6）", () => {
  const products = [
    { id: 1, slug: "alishan-high-mountain-oolong" },
    { id: 2, slug: "alishan-jin-xuan" },
    { id: 3, slug: "honey-black-tea" },
  ];

  it("保留填寫順序、去重", () => {
    const out = resolveRelatedProducts(["honey-black-tea", "alishan-jin-xuan", "honey-black-tea"], products);
    expect(out.map(p => p.slug)).toEqual(["honey-black-tea", "alishan-jin-xuan"]);
  });

  it("填錯或已下架（不在上架清單裡）的代稱略過，不會產生壞連結", () => {
    const out = resolveRelatedProducts(["dong-fang-mei-ren", "alishan-jin-xuan", "typo"], products);
    expect(out.map(p => p.slug)).toEqual(["alishan-jin-xuan"]);
  });

  it("沒填就是空陣列", () => {
    expect(resolveRelatedProducts(undefined, products)).toEqual([]);
    expect(resolveRelatedProducts(null, products)).toEqual([]);
  });

  it("沒有 slug 的商品（靜態備援資料）不會被誤配", () => {
    const fallback: Array<{ id: number; slug?: string }> = [{ id: 9 }];
    expect(resolveRelatedProducts(["alishan-jin-xuan"], fallback)).toEqual([]);
  });
});
