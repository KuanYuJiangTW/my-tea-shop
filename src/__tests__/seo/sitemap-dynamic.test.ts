import { describe, it, expect, vi } from "vitest";

// sitemap 必須每次請求即時產生（src/app/sitemap.ts 檔頭）。
// 2026-12-19 正式站：做成 ISR（revalidate = 3600）時，Sanity webhook 回 200、
// revalidateTag／revalidatePath 都呼叫了，Vercel 上的 sitemap 仍是 x-vercel-cache: HIT，
// 新文章要等滿一小時才進 sitemap。改回 ISR 或靜態，這個問題會原樣回來。

const connection = vi.fn(async () => {});

vi.mock("next/server", () => ({ connection }));
vi.mock("@/lib/articles", () => ({ getArticles: async () => [] }));
vi.mock("@/lib/experiences", () => ({ getExperienceTypes: async () => [] }));
vi.mock("@/lib/products", () => ({ getProducts: async () => [] }));

describe("sitemap 是動態渲染，不靠 ISR", () => {
  it("產生內容前先呼叫 connection()，讓路由變成動態", async () => {
    const { default: sitemap } = await import("@/app/sitemap");
    await sitemap();
    expect(connection).toHaveBeenCalledTimes(1);
  });

  it("沒有 revalidate，也沒有強制靜態的 dynamic 設定", async () => {
    const mod: Record<string, unknown> = await import("@/app/sitemap");
    expect(mod.revalidate).toBeUndefined();
    expect(mod.dynamic).not.toBe("force-static");
  });
});
