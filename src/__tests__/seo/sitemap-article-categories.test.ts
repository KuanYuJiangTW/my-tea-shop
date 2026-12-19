import { describe, it, expect, vi, beforeEach } from "vitest";

// sitemap 的文章網址依分類（article-content-upgrade D7），/travel 列表只在有旅遊文章時收錄。
// 空的 /travel 是 noindex（src/app/travel/page.tsx），收進 sitemap 等於叫爬蟲來看一個
// 叫它別收錄的頁面。

const state: { articles: Array<{ slug: string; category?: string; publishedAt: string }> } = { articles: [] };

// sitemap 開頭的 connection() 在測試裡沒有請求可依附，會丟錯；這裡只測內容
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/lib/articles", () => ({
  getArticles: async () => state.articles,
}));
vi.mock("@/lib/experiences", () => ({
  getExperienceTypes: async () => [],
}));
vi.mock("@/lib/products", () => ({
  getProducts: async () => [],
}));

const BASE = "https://taiwantea.store";

async function urls(): Promise<string[]> {
  const { default: sitemap } = await import("@/app/sitemap");
  return (await sitemap()).map(e => e.url);
}

describe("sitemap 依文章分類產生網址", () => {
  beforeEach(() => { state.articles = []; });

  it("沒有旅遊文章時不收 /travel；舊文章（未填分類）留在 /tea-guide", async () => {
    state.articles = [{ slug: "cattle-egret-viewing-guide", publishedAt: "2026-08-21T09:00:00.000Z" }];
    const list = await urls();
    expect(list).toContain(`${BASE}/tea-guide/cattle-egret-viewing-guide`);
    expect(list).toContain(`${BASE}/en/tea-guide/cattle-egret-viewing-guide`);
    expect(list).not.toContain(`${BASE}/travel`);
    expect(list).not.toContain(`${BASE}/en/travel`);
  });

  it("有旅遊文章時收 /travel 列表與 /travel/<slug>，且不會在 /tea-guide 底下重複出現", async () => {
    state.articles = [
      { slug: "cattle-egret-viewing-guide", publishedAt: "2026-08-21T09:00:00.000Z" },
      { slug: "chiayi-to-alishan", category: "travel", publishedAt: "2027-01-10T09:00:00.000Z" },
    ];
    const list = await urls();
    expect(list).toContain(`${BASE}/travel`);
    expect(list).toContain(`${BASE}/en/travel`);
    expect(list).toContain(`${BASE}/travel/chiayi-to-alishan`);
    expect(list).toContain(`${BASE}/en/travel/chiayi-to-alishan`);
    expect(list).not.toContain(`${BASE}/tea-guide/chiayi-to-alishan`);
  });
});
