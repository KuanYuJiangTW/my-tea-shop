/**
 * 全站主導覽列的項目與「目前所在頁」判斷。
 *
 * 從 `Header.tsx` 抽出來，是為了讓順序與目前頁的判斷能被單元測試釘住——
 * 這兩件事都是業主拍板過的，改錯了畫面不會壞，只會讓客人找不到路：
 *
 * - **順序不動**：老客人靠位置記憶找連結（2026-12-19 業主）。新項目插在既有項目之間，
 *   不重排。「茶知識」插在「茶山體驗」後面。
 * - **保留「首頁」**：不少客人是中老年，不一定知道按 Logo 會回首頁。
 * - **不放「嘉義旅遊」**：`/travel` 還沒有文章（noindex，見 `src/app/travel/page.tsx`），
 *   第一篇上線再加；屆時考慮把「製茶過程」併入茶知識，維持 7 項。
 * - **不做下拉選單**：中老年客群在手機上不容易操作。
 *
 * 加項目之前先在 1024px 量英文版的寬度（見 `Header.tsx` 桌機選單上方的註解）。
 */

export type NavKey =
  | "home"
  | "products"
  | "process"
  | "experiences"
  | "teaGuide"
  | "about"
  | "contact";

export interface NavItem {
  /** `common.nav.<key>` 的翻譯鍵 */
  key: NavKey;
  /** 不含語言前綴的路徑；英文版由呼叫端加 `/en` */
  path: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: "home",        path: "/" },
  { key: "products",    path: "/products" },
  { key: "process",     path: "/process" },
  { key: "experiences", path: "/experiences" },
  { key: "teaGuide",    path: "/tea-guide" },
  { key: "about",       path: "/about" },
  { key: "contact",     path: "/contact" },
];

/** 把瀏覽器網址的 `/en` 前綴拿掉：`/en` → `/`、`/en/tea-guide/x` → `/tea-guide/x` */
export function stripLocalePrefix(pathname: string): string {
  if (pathname === "/en") return "/";
  if (pathname.startsWith("/en/")) return pathname.slice(3);
  return pathname;
}

/**
 * 導覽項目 `itemPath` 在目前網址 `pathname` 下是不是「目前所在頁」。
 *
 * - 中英文同一套判斷（`/en` 前綴先拿掉）。`usePathname()` 在 proxy rewrite 之後
 *   拿到的是瀏覽器網址（`LanguageSwitcher` 也是這樣假設），但就算哪天拿到的是
 *   rewrite 後的路徑，結果也一樣，不會造成伺服器與瀏覽器算繪不一致。
 * - 子頁也算：`/tea-guide/how-to-brew-taiwan-tea` 亮「茶知識」、
 *   `/products/alishan-jin-xuan` 亮「產品」。
 * - 「首頁」只在首頁本身亮，否則每一頁都會亮首頁。
 * - 用路徑段比對，`/tea-guide-old` 不算 `/tea-guide` 的子頁。
 */
export function isNavActive(pathname: string | null | undefined, itemPath: string): boolean {
  if (!pathname) return false;
  const path = stripLocalePrefix(pathname).replace(/\/+$/, "") || "/";
  if (itemPath === "/") return path === "/";
  return path === itemPath || path.startsWith(`${itemPath}/`);
}
