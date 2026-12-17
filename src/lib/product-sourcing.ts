import { teaProcesses, type Sourcing } from "@/data/tea-process";

/**
 * 商品 id → 茶葉來源（自家茶園／合作茶農）。
 *
 * 來源的唯一依據是 `src/data/tea-process.ts` 的 `sourcing`（店主 2026-07-25 回覆；
 * docs/owner-source-quotes.md §3A）。`productId` 與 Supabase `products.id` 一致
 * （1–5，2026-12-17 查過）。
 *
 * 查不到就回 null，頁面**不顯示**來源——新上架、還沒建製程資料的茶，
 * 寧可不標，也不要預設成「自家茶園」。
 */
export function sourcingForProduct(productId: number): Sourcing | null {
  return teaProcesses.find((t) => t.productId === productId)?.sourcing ?? null;
}
