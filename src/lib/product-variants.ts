import type { Product } from "@/types";

/**
 * 商品規格（150g／75g／茶包）的計算。商品卡與產品詳細頁**共用這一份**——
 * 購物車 id 規則（150g＝id、75g＝id+10000、茶包＝id+20000）與購物車品名
 * 一旦兩邊各寫一份，遲早會有一邊加錯價格或 id。
 *
 * 2026-12-17 從 `ProductCard.tsx` 原封搬出（product-detail-pages design D4），邏輯未改。
 * 購物車 id 的解讀見 `src/lib/cart-item-id.ts`。
 */

export type VariantKey = "150g" | "75g" | "teabag";

export interface Variant {
  key:      VariantKey;
  label:    string;
  hint:     string;
  unit:     string;
  price:    number;
  weight:   string;
  cartId:   number;
  cartName: string;
  stock?:   number;   // undefined = 不限；0 = 售完
}

export interface VariantLabels {
  loose: string;
  teaBag: string;
  teaBagHint: string;
  unitServing: string;
  unitBox: string;
  teaBagSet: string;
}

export function buildVariants(p: Product, labels: VariantLabels): Variant[] {
  const variants: Variant[] = [
    {
      key:      "150g",
      label:    "150g",
      hint:     labels.loose,
      unit:     labels.unitServing,
      price:    p.price,
      weight:   "150g",
      cartId:   p.id,
      cartName: p.name,
      stock:    p.stockQuantity,
    },
  ];
  if (p.price75g) {
    variants.push({
      key:      "75g",
      label:    "75g",
      hint:     labels.loose,
      unit:     labels.unitServing,
      price:    p.price75g,
      weight:   "75g",
      cartId:   p.id + 10000,
      cartName: p.name,
      stock:    p.stock75g,
    });
  }
  if (p.priceTeaBag) {
    variants.push({
      key:      "teabag",
      label:    labels.teaBag,
      hint:     labels.teaBagHint,
      unit:     labels.unitBox,
      price:    p.priceTeaBag,
      weight:   "15包 × 3g",
      cartId:   p.id + 20000,
      cartName: `${p.name} ${labels.teaBagSet}`,
      stock:    p.stockTeaBag,
    });
  }
  return variants;
}
