import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { NextRequest } from "next/server";
import type { Product } from "@/types";

// 產品詳細頁 /products/[slug]（規格：openspec/specs/product-detail-page/；變更紀錄已歸檔於 openspec/changes/archive/2026-12-17-product-detail-pages/）。
//
// 要釘住的不變量：
//   1. 詳細頁與商品卡的購物車行為一致——同一份 buildVariants，購物車 id 規則不變
//   2. 茶葉來源只依 tea-process.ts；合作茶農的茶不會被標成自家茶園
//   3. Product JSON-LD 的 url 指向詳細頁本身、每個規格一個 Offer、售完標 OutOfStock、
//      沒照片就不輸出（image 是 Merchant listing 必填）
//   4. 只有上架中的商品有詳細頁
//   5. 後台改商品會清到詳細頁快取
//   6. sitemap、llms.txt 都連到詳細頁，且 llms.txt 的來源標示與 tea-process.ts 一致

// ── mocks ────────────────────────────────────────────────────────────────────

const revalidated: unknown[][] = [];
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => { revalidated.push(args); },
}));

vi.mock("@/lib/admin-auth-guard", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  withAdminAuth: (handler: any) => handler,
}));

/** 記錄 getProductBySlug 下了哪些 eq 條件 */
const eqCalls: [string, unknown][] = [];
let singleResult: { data: unknown; error: unknown } = { data: null, error: null };

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => {
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.update = () => c;
      c.delete = () => c;
      c.order  = () => c;
      c.eq = (col: string, val: unknown) => {
        eqCalls.push([col, val]);
        // 後台 PATCH/DELETE 的 .eq() 是終點，要能被 await
        return Object.assign(Promise.resolve({ data: null, error: null }), c);
      };
      c.maybeSingle = () => Promise.resolve(singleResult);
      return c;
    },
  },
}));

beforeEach(() => {
  revalidated.length = 0;
  eqCalls.length = 0;
  singleResult = { data: null, error: null };
});

import { buildVariants } from "@/lib/product-variants";
import { sourcingForProduct } from "@/lib/product-sourcing";
import {
  aggregateRatingFor,
  buildProductItemList,
  buildProductJsonLd,
  productPageUrl,
} from "@/lib/product-jsonld";

const BASE = "https://taiwantea.store";
const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const LABELS = {
  loose: "散茶", teaBag: "茶包", teaBagHint: "15入 × 3g",
  unitServing: "份", unitBox: "盒", teaBagSet: "茶包組",
};

function product(over: Partial<Product> = {}): Product {
  return {
    id: 3,
    slug: "alishan-jin-xuan",
    name: "阿里山金萱茶",
    nameEn: "Ali Shan Jin Xuan",
    category: "烏龍茶",
    origin: "嘉義阿里山",
    originEn: "Alishan, Chiayi",
    altitude: "800m",
    price: 350,
    weight: "150g",
    description: "描述",
    descriptionEn: "Description",
    color: "from-green-100 to-emerald-200",
    featured: false,
    image: "/images/products/03.png",
    image2: "/images/products/03-2.png",
    price75g: 220,
    priceTeaBag: 250,
    stockQuantity: 36,
    stock75g: 47,
    stockTeaBag: 7,
    ...over,
  } as Product;
}

// ── 1. 規格與購物車 id ─────────────────────────────────────────────────────────

describe("buildVariants：商品卡與詳細頁共用", () => {
  it("購物車 id：150g＝id、75g＝id+10000、茶包＝id+20000", () => {
    const v = buildVariants(product(), LABELS);
    expect(v.map(x => [x.key, x.cartId, x.price])).toEqual([
      ["150g", 3, 350],
      ["75g", 10003, 220],
      ["teabag", 20003, 250],
    ]);
  });

  it("茶包的購物車品名加上「茶包組」，散茶維持原名", () => {
    const v = buildVariants(product(), LABELS);
    expect(v.map(x => x.cartName)).toEqual(["阿里山金萱茶", "阿里山金萱茶", "阿里山金萱茶 茶包組"]);
  });

  it("沒有 75g 價格就沒有 75g 規格", () => {
    const v = buildVariants(product({ price75g: undefined }), LABELS);
    expect(v.map(x => x.key)).toEqual(["150g", "teabag"]);
  });

  it("商品卡與詳細頁購買區都從 lib 匯入，沒有各寫一份", () => {
    const card  = read("src/components/ProductCard.tsx");
    const panel = read("src/components/ProductPurchasePanel.tsx");
    for (const src of [card, panel]) {
      expect(src).toMatch(/import \{[^}]*buildVariants[^}]*\} from "@\/lib\/product-variants"/);
      expect(src).not.toMatch(/function buildVariants/);
    }
  });
});

// ── 2. 茶葉來源 ───────────────────────────────────────────────────────────────

describe("sourcingForProduct", () => {
  it("高山烏龍(1)、蜜香紅茶(2)、金萱(3) 是自家茶園", () => {
    expect([1, 2, 3].map(sourcingForProduct)).toEqual(["own", "own", "own"]);
  });

  it("紅烏龍(4)、四季春(5) 是合作茶農", () => {
    expect([4, 5].map(sourcingForProduct)).toEqual(["partner", "partner"]);
  });

  it("查不到的商品回 null，不預設成自家", () => {
    expect(sourcingForProduct(999)).toBeNull();
  });

  it("詳細頁的來源標示走 sourcingForProduct，沒有寫死「自家茶園」", () => {
    const page = read("src/app/products/[slug]/page.tsx");
    expect(page).toContain("sourcingForProduct(product.id)");
    expect(page).not.toMatch(/自家茶園|Our own estate/);
  });
});

// ── 3. JSON-LD ────────────────────────────────────────────────────────────────

describe("buildProductJsonLd", () => {
  const opts = (over = {}) => ({
    baseUrl: BASE, isEn: false, variants: buildVariants(product(), LABELS), ...over,
  });

  it("url 與每個 Offer 的 url 都是詳細頁本身", () => {
    const ld = buildProductJsonLd(product(), opts())!;
    expect(ld.url).toBe(`${BASE}/products/alishan-jin-xuan`);
    for (const o of ld.offers) expect(o.url).toBe(`${BASE}/products/alishan-jin-xuan`);
  });

  it("英文頁網址帶 /en", () => {
    const ld = buildProductJsonLd(product(), opts({ isEn: true }))!;
    expect(ld.url).toBe(`${BASE}/en/products/alishan-jin-xuan`);
    expect(ld.name).toBe("Ali Shan Jin Xuan");
  });

  it("每個規格一個 Offer，sku 唯一、價格對得上", () => {
    const ld = buildProductJsonLd(product(), opts())!;
    expect(ld.offers.map(o => [o.sku, o.price])).toEqual([
      ["alishan-jin-xuan-150g", 350],
      ["alishan-jin-xuan-75g", 220],
      ["alishan-jin-xuan-teabag", 250],
    ]);
    for (const o of ld.offers) expect(o.priceCurrency).toBe("TWD");
  });

  it("庫存 0 的規格標 OutOfStock，其他 InStock", () => {
    const p  = product({ stock75g: 0, stockTeaBag: 0 });
    const ld = buildProductJsonLd(p, opts({ variants: buildVariants(p, LABELS) }))!;
    expect(ld.offers.map(o => o.availability)).toEqual([
      "https://schema.org/InStock",
      "https://schema.org/OutOfStock",
      "https://schema.org/OutOfStock",
    ]);
  });

  it("沒有照片就不輸出 Product", () => {
    expect(buildProductJsonLd(product({ image: undefined }), opts())).toBeNull();
  });

  it("圖片是絕對網址", () => {
    const ld = buildProductJsonLd(product(), opts())!;
    expect(ld.image).toEqual([
      `${BASE}/images/products/03.png`,
      `${BASE}/images/products/03-2.png`,
    ]);
  });

  it("aggregateRating 原樣帶入；未達門檻時序列化後不出現", () => {
    const withRating = buildProductJsonLd(product(), opts({ aggregateRating: { ratingValue: 5 } }))!;
    expect(withRating.aggregateRating).toEqual({ ratingValue: 5 });
    const without = buildProductJsonLd(product(), opts())!;
    expect(JSON.stringify(without)).not.toContain("aggregateRating");
  });
});

describe("aggregateRatingFor", () => {
  it("少於 3 則不輸出", () => {
    expect(aggregateRatingFor([{ rating: 5 }, { rating: 5 }])).toBeUndefined();
  });

  it("3 則以上輸出平均與則數", () => {
    const r = aggregateRatingFor([{ rating: 5 }, { rating: 4 }, { rating: 5 }])!;
    expect(r.reviewCount).toBe(3);
    expect(r.ratingValue).toBeCloseTo(4.7, 1);
  });
});

describe("列表頁 ItemList 指向詳細頁", () => {
  it("有 slug 的商品 url 是詳細頁", () => {
    const json = buildProductItemList([product()], { baseUrl: BASE, isEn: false });
    const item = (json.itemListElement[0] as { item: { url: string; offers: { url: string } } }).item;
    expect(item.url).toBe(`${BASE}/products/alishan-jin-xuan`);
    expect(item.offers.url).toBe(`${BASE}/products/alishan-jin-xuan`);
  });

  it("沒有 slug（靜態備援資料）退回列表頁，不產生 404 網址", () => {
    expect(productPageUrl({ slug: undefined }, BASE, true)).toBe(`${BASE}/en/products`);
  });
});

// ── 4. 只有上架中的商品有詳細頁 ─────────────────────────────────────────────────

describe("getProductBySlug", () => {
  it("查詢條件同時限定 slug 與 is_active = true", async () => {
    const { getProductBySlug } = await import("@/lib/products");
    await getProductBySlug("dong-fang-mei-ren");
    expect(eqCalls).toContainEqual(["slug", "dong-fang-mei-ren"]);
    expect(eqCalls).toContainEqual(["is_active", true]);
  });

  it("查不到回 null（頁面據此 404）", async () => {
    const { getProductBySlug } = await import("@/lib/products");
    expect(await getProductBySlug("nope")).toBeNull();
  });

  it("查到時帶出 slug", async () => {
    singleResult = {
      data: { id: 3, slug: "alishan-jin-xuan", name: "阿里山金萱茶", price: 350, category: "烏龍茶" },
      error: null,
    };
    const { getProductBySlug } = await import("@/lib/products");
    const p = await getProductBySlug("alishan-jin-xuan");
    expect(p?.slug).toBe("alishan-jin-xuan");
    expect(p?.id).toBe(3);
  });
});

// ── 5. 後台改商品清詳細頁快取 ──────────────────────────────────────────────────

describe("後台 /api/admin/products/[id] 清快取", () => {
  const ctx = { params: Promise.resolve({ id: "3" }) };

  it("PATCH 成功後清列表、英文列表與所有詳細頁", async () => {
    const { PATCH } = await import("@/app/api/admin/products/[id]/route");
    const req = new NextRequest("http://localhost/api/admin/products/3", {
      method: "PATCH",
      body: JSON.stringify({ price: 360 }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await PATCH(req, ctx);
    expect(res.status).toBe(200);
    expect(revalidated).toContainEqual(["/products"]);
    expect(revalidated).toContainEqual(["/en/products"]);
    expect(revalidated).toContainEqual(["/products/[slug]", "page"]);
  });

  it("DELETE 也清詳細頁", async () => {
    const { DELETE } = await import("@/app/api/admin/products/[id]/route");
    const req = new NextRequest("http://localhost/api/admin/products/3", { method: "DELETE" });
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(200);
    expect(revalidated).toContainEqual(["/products/[slug]", "page"]);
  });
});

// ── 6. llms.txt ───────────────────────────────────────────────────────────────

describe("llms.txt 列出各產品詳細頁，來源與 tea-process.ts 一致", () => {
  const llms = read("public/llms.txt");
  const cases: [string, number][] = [
    ["alishan-high-mountain-oolong", 1],
    ["honey-black-tea", 2],
    ["alishan-jin-xuan", 3],
    ["red-oolong", 4],
    ["four-seasons-spring", 5],
  ];

  it.each(cases)("%s", (slug, id) => {
    const line = llms.split("\n").find(l => l.includes(`https://taiwantea.store/products/${slug})`));
    expect(line, `llms.txt 沒有 /products/${slug} 的連結`).toBeTruthy();
    const expected = sourcingForProduct(id) === "own" ? "自家茶園" : "合作茶農";
    const wrong    = expected === "自家茶園" ? "合作茶農" : "自家茶園";
    expect(line).toContain(expected);
    expect(line).not.toContain(wrong);
  });
});
