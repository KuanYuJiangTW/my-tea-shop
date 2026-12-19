/**
 * 商品頁「這款怎麼泡 →」連到沖泡攻略裡那一款的段落。
 *
 * 錨點是文章段落在 Sanity 裡的 `_key`（`ArticleDetail.tsx` 輸出成 `id="section-<key>"`）。
 * 中英文兩篇的段落 `_key` 刻意做成一樣，所以同一張表、各自加語言前綴即可。
 * 2026-12-19 從正式站中英文兩頁抓 `id="section-…"` 與標題逐一對過：
 *
 * | 商品 slug                       | 段落標題（中文）                         |
 * |--------------------------------|------------------------------------------|
 * | alishan-high-mountain-oolong   | 高山烏龍怎麼泡出花香？                   |
 * | alishan-jin-xuan               | 金萱怎麼泡？跟高山烏龍一樣嗎？           |
 * | four-seasons-spring            | 四季春為什麼容易泡澀？                   |
 * | red-oolong                     | 紅烏龍怎麼泡？                           |
 * | honey-black-tea                | 蜜香紅茶怎麼泡？跟一般紅茶有什麼不同？   |
 *
 * ⚠️ 在 Studio 刪掉段落再重建，`_key` 會變，連結就會落在文章開頭（不會 404，但沒對到段落）。
 * 改文章段落後回來對一次這張表。
 *
 * 沒有對應段落的茶回 null，商品頁就不顯示連結——不要連到文章開頭充數。
 */

export const BREWING_GUIDE_SLUG = "how-to-brew-taiwan-tea";

export const BREWING_SECTION_BY_PRODUCT: Readonly<Record<string, string>> = {
  "alishan-high-mountain-oolong": "section-077502",
  "alishan-jin-xuan":             "section-59c0bf",
  "four-seasons-spring":          "section-305796",
  "red-oolong":                   "section-d72c67",
  "honey-black-tea":              "section-a34458",
};

/** 商品 slug → 沖泡攻略那一款的段落網址；英文頁連英文版。沒有對應段落時回 null */
export function brewingGuideHref(productSlug: string | null | undefined, isEn: boolean): string | null {
  if (!productSlug) return null;
  if (!Object.prototype.hasOwnProperty.call(BREWING_SECTION_BY_PRODUCT, productSlug)) return null;
  const anchor = BREWING_SECTION_BY_PRODUCT[productSlug];
  return `${isEn ? "/en" : ""}/tea-guide/${BREWING_GUIDE_SLUG}#${anchor}`;
}
