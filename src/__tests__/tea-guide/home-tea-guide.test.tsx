import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";

import type { ArticleSummary } from "@/lib/articles";

// 首頁的茶知識區塊（2026-12-19 業主：「重要入口不要只放在選單裡」）。
//
// 手機上導覽收在 ☰ 裡，首頁要有不用開選單就看得到的入口。要釘住的：
//   1. 最多 3 篇、照傳進來的順序（getArticles 已新到舊排），連到文章頁，英文加 /en
//   2. 「查看全部」連到 /tea-guide
//   3. 沒封面圖的文章（沖泡攻略）有無圖版本，高度與有圖的卡片相同
//   4. 沒有文章時整個區塊不出現
//   5. 位置：茶山體驗之後、品牌故事之前

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) =>
    createElement("a", { href, className }, children),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }),
}));
// 元件只用到 articles.ts 的 pick；不擋掉的話 import 時會建 Sanity client 而要求 projectId
vi.mock("@/sanity/client", () => ({ sanityFetch: async () => [], SANITY_CACHE_TAG: "sanity" }));

const BREW: ArticleSummary = {
  slug: "how-to-brew-taiwan-tea",
  title: "台灣茶怎麼泡？水溫、茶量、時間總表",
  titleEn: "How to Brew Taiwanese Tea",
  excerpt: "泡茶只要抓住四件事。",
  excerptEn: "Good tea comes down to four things.",
  coverImage: null,
  publishedAt: "2026-12-19T00:00:00Z",
  updatedAt: "2026-12-19T00:00:00Z",
};
const EGRET: ArticleSummary = {
  slug: "cattle-egret-viewing-guide",
  title: "萬鷺朝鳳攻略",
  titleEn: "Cattle Egret Guide",
  excerpt: "每年 8 到 10 月看得到。",
  coverImage: "https://cdn.sanity.io/images/x/egret.jpg",
  coverImageAlt: "黃頭鷺",
  coverImageAltEn: "Cattle egrets",
  publishedAt: "2026-09-27T00:00:00Z",
};
const article = (n: number): ArticleSummary => ({
  slug: `a-${n}`, title: `文章 ${n}`, excerpt: "摘要", coverImage: null, publishedAt: "2026-01-01T00:00:00Z",
});

const LABELS = { sectionLabel: "Tea Guide", title: "茶知識", tagline: "產地的人怎麼看這片山", viewAll: "查看全部" };

async function render(articles: ArticleSummary[], isEn = false): Promise<string> {
  const { default: HomeTeaGuide } = await import("@/app/HomeTeaGuide");
  return renderToStaticMarkup(createElement(HomeTeaGuide, {
    articles,
    isEn,
    labels: LABELS,
    dateLabel: (kind: "updatedOn" | "publishedOn", iso: string) => `${kind}:${iso.slice(0, 10)}`,
  }));
}

const hrefs = (html: string) => [...html.matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]);

describe("首頁茶知識區塊：入口", () => {
  it("中文：卡片連到文章頁、查看全部連到 /tea-guide", async () => {
    const html = await render([BREW, EGRET]);
    expect(hrefs(html)).toEqual([
      "/tea-guide",
      "/tea-guide/how-to-brew-taiwan-tea",
      "/tea-guide/cattle-egret-viewing-guide",
    ]);
    expect(html).toContain("茶知識");
    expect(html).toContain("查看全部");
  });

  it("英文：網址加 /en、用英文標題與摘要，缺英文時退回中文", async () => {
    const html = await render([BREW, EGRET], true);
    expect(hrefs(html)).toEqual([
      "/en/tea-guide",
      "/en/tea-guide/how-to-brew-taiwan-tea",
      "/en/tea-guide/cattle-egret-viewing-guide",
    ]);
    expect(html).toContain("How to Brew Taiwanese Tea");
    expect(html).toContain("Good tea comes down to four things.");
    // EGRET 沒有 excerptEn → 退回中文，不留白
    expect(html).toContain("每年 8 到 10 月看得到。");
  });

  it("最多 3 篇，照傳進來的順序（最新在前）", async () => {
    const html = await render([article(1), article(2), article(3), article(4)]);
    expect(hrefs(html).slice(1)).toEqual(["/tea-guide/a-1", "/tea-guide/a-2", "/tea-guide/a-3"]);
    expect(html).toContain("lg:grid-cols-3");
  });

  it("只有兩篇時不開第三欄", async () => {
    expect(await render([BREW, EGRET])).not.toContain("lg:grid-cols-3");
  });

  it("沒有文章時整個區塊不出現（連標題都沒有）", async () => {
    expect(await render([])).toBe("");
  });

  it("日期：有更新日用「最後更新」，沒有就用發布日", async () => {
    const html = await render([BREW, EGRET]);
    expect(html).toContain("updatedOn:2026-12-19");
    expect(html).toContain("publishedOn:2026-09-27");
  });
});

describe("首頁茶知識區塊：無封面圖", () => {
  it("沒封面圖用品牌茶葉標記、不輸出 <img>；有封面圖照常顯示並帶 alt", async () => {
    const noCover = await render([BREW]);
    expect(noCover).toContain('data-testid="article-cover-placeholder"');
    expect(noCover).not.toContain("<img");

    const withCover = await render([EGRET]);
    expect(withCover).not.toContain("article-cover-placeholder");
    expect(withCover).toContain('<img src="https://cdn.sanity.io/images/x/egret.jpg" alt="黃頭鷺"/>');
    expect(await render([EGRET], true)).toContain('alt="Cattle egrets"');
  });

  it("有圖與無圖的卡片圖區同高（同一個 h-48 容器），多欄時整排才對得齊", async () => {
    const html = await render([BREW, EGRET]);
    expect(html.match(/class="[^"]*relative h-48 overflow-hidden bg-tea-cream"/g)).toHaveLength(2);
  });

  it("無圖時手機（單欄）不留圖區、md 以上才出現；有圖的卡片各寬度都顯示", async () => {
    expect(await render([BREW])).toContain('class="hidden md:block relative h-48');
    expect(await render([EGRET])).toContain('class="relative h-48');
    expect(await render([EGRET])).not.toContain("hidden md:block");
  });
});

describe("首頁茶知識區塊：接線", () => {
  const page = readFileSync(path.join(process.cwd(), "src/app/page.tsx"), "utf8");

  it("首頁抓茶知識文章（不含旅遊）", () => {
    expect(page).toContain('getArticles("tea")');
  });

  it("位置：茶山體驗之後、品牌故事之前", () => {
    const exp   = page.indexOf("{/* 茶山體驗 */}");
    const block = page.indexOf("<HomeTeaGuide");
    const story = page.indexOf("{/* Brand Story */}");
    expect(exp).toBeGreaterThan(-1);
    expect(block).toBeGreaterThan(exp);
    expect(story).toBeGreaterThan(block);
  });

  it("中英文都有區塊標題與小標", () => {
    for (const loc of ["zh", "en"]) {
      const msgs = JSON.parse(readFileSync(path.join(process.cwd(), "messages", `${loc}.json`), "utf8"));
      expect(typeof msgs.home.teaGuide.title).toBe("string");
      expect(typeof msgs.home.teaGuide.sectionLabel).toBe("string");
      expect(typeof msgs.teaGuide.pageTagline).toBe("string");
    }
  });
});

describe("商品頁「這款怎麼泡」在購買區旁邊", () => {
  it("緊接在購買區之後、顧客回饋與其他茶款之前（手機上不會埋到頁底）", () => {
    const src = readFileSync(path.join(process.cwd(), "src/app/products/[slug]/page.tsx"), "utf8");
    const panel   = src.indexOf("<ProductPurchasePanel");
    const brew    = src.indexOf("{brewHref && (");
    const reviews = src.indexOf("<ProductReviews");
    const more    = src.indexOf('t("moreTeas")');
    expect(panel).toBeGreaterThan(-1);
    expect(brew).toBeGreaterThan(panel);
    expect(reviews).toBeGreaterThan(brew);
    expect(more).toBeGreaterThan(brew);
  });
});
