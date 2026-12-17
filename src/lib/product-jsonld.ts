import type { Product } from "@/types";
import type { Variant } from "@/lib/product-variants";
import { summarizeReviews } from "@/lib/product-review-core";

// 商品的結構化資料（列表頁 ItemList、詳細頁 Product）。抽出來是為了讓「必填欄位」
// 有測試守著——這類錯誤不會讓網站壞掉，只會讓 Google Search Console 在幾週後寄信。

const BRAND = { "@type": "Brand", "name": "霧抉茶 Wu Jue Tea" };
const IN_STOCK     = "https://schema.org/InStock";
const OUT_OF_STOCK = "https://schema.org/OutOfStock";

function sellerOf(baseUrl: string) {
  // @id 連回首頁的 LocalBusiness 節點；同時寫上 @type 與 name，
  // 否則對只讀這一頁的爬蟲來說是懸空參照
  return { "@type": "Organization", "@id": `${baseUrl}/#business`, "name": "霧抉茶 Wu Jue Tea" };
}

/**
 * 商品詳細頁網址。沒有 slug（靜態備援資料）時退回列表頁，
 * 不產生一個會 404 的網址。
 */
export function productPageUrl(p: Pick<Product, "slug">, baseUrl: string, isEn: boolean): string {
  const prefix = `${baseUrl}${isEn ? "/en" : ""}`;
  return p.slug ? `${prefix}/products/${p.slug}` : `${prefix}/products`;
}

/**
 * 評價數未達門檻（< 3）回 undefined，與體驗頁 aggregateRating 同一個門檻——
 * 樣本太少時標星反而減分。列表頁與詳細頁共用。
 */
export function aggregateRatingFor(reviews: { rating: number }[]) {
  const { count, average, showAverage } = summarizeReviews(reviews);
  return showAverage
    ? {
        "@type": "AggregateRating",
        "ratingValue": average,
        "reviewCount": count,
        "bestRating": 5,
        "worstRating": 1,
      }
    : undefined;
}

export interface ProductItemListOptions {
  baseUrl:  string;
  isEn:     boolean;
  /** 評價數未達門檻時回傳 undefined（門檻由呼叫端決定） */
  aggregateRatingOf?: (productId: number) => object | undefined;
}

export function buildProductItemList(products: Product[], opts: ProductItemListOptions) {
  const { baseUrl, isEn, aggregateRatingOf } = opts;
  const pageUrl = `${baseUrl}${isEn ? "/en" : ""}/products`;
  const seller  = sellerOf(baseUrl);

  // `image` 是 Google Merchant listing 的**必填**欄位，缺了是 error 不是 warning。
  // 沒有照片的商品整筆不進結構化資料——硬塞品牌圖等於謊報商品外觀，
  // 而商品卡本身在沒圖時也只顯示漸層底色，程式端沒有誠實的 fallback 可用。
  // 照片補進 DB 之後，商品會自動重新出現。
  const withImage = products.filter(p => !!p.image);

  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": isEn ? "Wu Jue Tea Collection" : "霧抉茶茶葉系列",
    "url": pageUrl,
    "itemListElement": withImage.map((p, i) => {
      // 有詳細頁就指向詳細頁（product-detail-pages D5）
      const url = productPageUrl(p, baseUrl, isEn);
      return {
        "@type": "ListItem",
        "position": i + 1,
        "item": {
          "@type": "Product",
          "name": isEn ? (p.nameEn || p.name) : p.name,
          "url": url,
          "image": absoluteImage(p.image!, baseUrl),
          "description": isEn ? (p.descriptionEn || p.description) : p.description,
          "brand": BRAND,
          "offers": {
            "@type": "Offer",
            "price": p.price,
            "priceCurrency": "TWD",
            "availability": IN_STOCK,
            "url": url,
            "seller": seller,
          },
          "aggregateRating": aggregateRatingOf?.(p.id),
        },
      };
    }),
  };
}

export interface ProductJsonLdOptions {
  baseUrl: string;
  isEn:    boolean;
  /** 與商品卡同一份 `buildVariants` 的結果（每個規格一個 Offer） */
  variants: Variant[];
  aggregateRating?: object;
}

/**
 * 詳細頁的 Product。**沒有照片回 null**——理由同列表頁：image 是必填，
 * 呼叫端拿到 null 就只輸出 BreadcrumbList。
 *
 * availability 依各規格庫存：0 → OutOfStock；undefined（不限量）或 >0 → InStock。
 * 庫存是 ISR 產生當下的值，最多晚一小時，只當作給搜尋引擎的提示。
 */
export function buildProductJsonLd(p: Product, opts: ProductJsonLdOptions) {
  if (!p.image) return null;
  const { baseUrl, isEn, variants, aggregateRating } = opts;
  const url    = productPageUrl(p, baseUrl, isEn);
  const seller = sellerOf(baseUrl);
  const name   = isEn ? (p.nameEn || p.name) : p.name;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "name": name,
    "alternateName": isEn ? p.name : (p.nameEn || undefined),
    "sku": p.slug ?? String(p.id),
    "url": url,
    "image": [p.image, p.image2].filter(Boolean).map(src => absoluteImage(src!, baseUrl)),
    "description": isEn ? (p.descriptionEn || p.description) : p.description,
    "brand": BRAND,
    "offers": variants.map(v => ({
      "@type": "Offer",
      "sku": `${p.slug ?? p.id}-${v.key}`,
      // 用 label（已依語系翻譯），不用 weight——茶包的 weight 是購物車用的「15包 × 3g」，只有中文
      "name": `${name} ${v.label}`,
      "price": v.price,
      "priceCurrency": "TWD",
      "availability": v.stock === 0 ? OUT_OF_STOCK : IN_STOCK,
      "itemCondition": "https://schema.org/NewCondition",
      "url": url,
      "seller": seller,
    })),
    "aggregateRating": aggregateRating,
  };
}

function absoluteImage(src: string, baseUrl: string): string {
  return src.startsWith("http") ? src : `${baseUrl}${src}`;
}
