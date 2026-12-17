"use client";

import type { Product } from "@/types";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { buildVariants, type VariantKey } from "@/lib/product-variants";

interface StockRow {
  id: number;
  stockQuantity?: number;
  stock75g?: number;
  stockTeaBag?: number;
}

/**
 * 產品詳細頁的購買區（product-detail-pages D4）。
 *
 * **購物車行為必須與 `ProductCard` 一模一樣**：規格、價格、購物車 id、購物車品名
 * 都來自同一個 `buildVariants`，加入購物車帶的欄位也與商品卡逐一對應。
 * 改其中一邊時兩邊一起看——購物車 id 規則錯了，結帳端會把 75g 當 150g 扣庫存。
 *
 * 不直接放 `ProductCard` 的理由：卡片有自己的照片、三行截斷的介紹與 632px 固定高度，
 * 放在詳細頁會重複照片、截掉介紹。
 *
 * 即時庫存：頁面是 ISR（最多晚一小時），掛載後打 `/api/products/stock` 覆蓋，
 * 與列表頁 `ProductsClient` 相同做法。
 */
export default function ProductPurchasePanel({ product: initial }: { product: Product }) {
  const t             = useTranslations("products");
  const ta            = useTranslations("common.a11y");
  const { addToCart } = useCart();
  const { user }      = useAuth();
  const router        = useRouter();
  const pathname      = usePathname();

  const [product,  setProduct]  = useState(initial);
  const [added,    setAdded]    = useState(false);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/products/stock")
      .then(r => (r.ok ? r.json() : []))
      .then((rows: StockRow[]) => {
        const row = rows.find(r => r.id === initial.id);
        if (!row || cancelled) return;
        setProduct(p => ({
          ...p,
          stockQuantity: row.stockQuantity,
          stock75g:      row.stock75g,
          stockTeaBag:   row.stockTeaBag,
        }));
      })
      .catch(() => { /* 抓不到即時庫存就沿用 ISR 的值；結帳端仍會再檢查一次 */ });
    return () => { cancelled = true; };
  }, [initial.id]);

  const variants = buildVariants(product, {
    loose:       t("variantLoose"),
    teaBag:      t("variantTeaBag"),
    teaBagHint:  t("teaBagHint"),
    unitServing: t("unitServing"),
    unitBox:     t("unitBox"),
    teaBagSet:   t("teaBagSet"),
  });

  // 預設選第一個有貨的規格；全部售完時停在 150g
  const firstInStock = variants.find(v => v.stock !== 0) ?? variants[0];
  const [selectedKey, setSelectedKey] = useState<VariantKey>(firstInStock.key);
  const selected = variants.find(v => v.key === selectedKey) ?? variants[0];

  // 即時庫存回來後，原本選的規格可能剛好售完——自動跳到有貨的那個，
  // 不讓客人停在一個按不下去的按鈕上
  const effective       = selected.stock === 0 && firstInStock.stock !== 0 ? firstInStock : selected;
  const selectedSoldOut = effective.stock === 0;
  const maxQty          = effective.stock !== undefined ? Math.min(effective.stock, 99) : 99;
  const qty             = Math.min(quantity, Math.max(1, maxQty));

  function selectVariant(key: VariantKey) {
    setSelectedKey(key);
    setQuantity(1);
    setAdded(false);
  }

  const handleAdd = () => {
    if (selectedSoldOut) return;
    if (!user) {
      router.push(`/auth/login?redirect=${encodeURIComponent(pathname)}`);
      return;
    }
    addToCart(
      { ...product, id: effective.cartId, price: effective.price, weight: effective.weight, name: effective.cartName },
      qty
    );
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  return (
    <div className="bg-white rounded-card p-card md:p-card-lg border border-tea-green-pale shadow-resting">
      {/* 規格 */}
      {variants.length > 1 && (
        <fieldset className="mb-5">
          <legend className="text-caption text-tea-text-muted mb-2">{t("selectVariant")}</legend>
          <div className="flex gap-2 flex-wrap">
            {variants.map(v => {
              const soldOut  = v.stock === 0;
              const isActive = effective.key === v.key;
              return (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => { if (!soldOut) selectVariant(v.key); }}
                  disabled={soldOut}
                  aria-pressed={isActive}
                  className={`flex flex-col items-center justify-center px-4 py-2.5 rounded-control border text-caption font-medium transition-all duration-fast ease-standard min-w-[84px] ${
                    soldOut
                      ? "border-gray-200 text-gray-400 cursor-not-allowed"
                      : isActive
                      ? "border-tea-green bg-tea-green-mist text-tea-green-ink"
                      : "border-tea-green-pale text-tea-text-muted hover:border-tea-green/50 hover:text-tea-text"
                  }`}
                >
                  <span className="font-bold text-label leading-tight">{v.label}</span>
                  <span className="text-caption opacity-80 leading-tight mt-0.5">
                    {soldOut ? t("outOfStock") : v.hint}
                  </span>
                  <span className="text-caption leading-tight mt-0.5 tabular-nums">
                    NT${v.price.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {/* 數量 */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex flex-col">
          <span className="text-caption text-tea-text-muted font-medium">{t("quantity")}</span>
          {!selectedSoldOut && effective.stock !== undefined && (
            <span className={`text-caption mt-0.5 ${effective.stock <= 10 ? "text-amber-600 font-semibold" : "text-tea-text-muted"}`}>
              {effective.stock <= 10 ? t("stockLeft", { count: effective.stock }) : t("stockCount", { count: effective.stock })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuantity(Math.max(1, qty - 1))}
            disabled={selectedSoldOut || qty <= 1}
            className="w-9 h-9 rounded-pill border border-tea-green-pale flex items-center justify-center text-tea-text-muted hover:border-tea-green hover:text-tea-green-ink transition-colors duration-base ease-standard disabled:opacity-30 disabled:cursor-default"
            aria-label={ta("decreaseQuantity")}
          >
            −
          </button>
          <span className="w-8 text-center text-label font-semibold text-tea-text tabular-nums" aria-live="polite">
            {qty}
          </span>
          <button
            type="button"
            onClick={() => setQuantity(Math.min(maxQty, qty + 1))}
            disabled={selectedSoldOut || qty >= maxQty}
            className="w-9 h-9 rounded-pill border border-tea-green-pale flex items-center justify-center text-tea-text-muted hover:border-tea-green hover:text-tea-green-ink transition-colors duration-base ease-standard disabled:opacity-30 disabled:cursor-default"
            aria-label={ta("increaseQuantity")}
          >
            +
          </button>
          <span className="text-caption text-tea-text-muted">{effective.unit}</span>
        </div>
      </div>

      {/* 價格＋加入購物車 */}
      <div className="flex items-center justify-between gap-4 pt-5 border-t border-tea-cream-dark">
        <div className="flex flex-col">
          <span className={`font-bold text-2xl leading-none tabular-nums ${selectedSoldOut ? "text-tea-text/40" : "text-tea-text"}`}>
            NT${effective.price.toLocaleString()}
          </span>
          <span className="text-tea-text-muted text-caption mt-1">/ {effective.label === effective.weight ? effective.weight : `${effective.label} ${effective.hint}`}</span>
        </div>

        {selectedSoldOut ? (
          <button type="button" disabled className="text-label px-6 py-3 rounded-pill font-medium bg-gray-100 text-gray-500 cursor-not-allowed">
            {t("outOfStock")}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleAdd}
            className={`flex items-center gap-2 text-label px-6 py-3 rounded-pill font-medium transition-all duration-base ease-standard shadow-resting ${
              added
                ? "bg-tea-green-pale text-tea-green-dark scale-95"
                : "bg-cta-tea hover:bg-cta-tea-dark text-white hover:shadow-raised active:scale-95"
            }`}
          >
            {added ? (qty > 1 ? t("addedWithCount", { count: qty }) : t("addedToCart")) : t("addToCart")}
          </button>
        )}
      </div>
    </div>
  );
}
