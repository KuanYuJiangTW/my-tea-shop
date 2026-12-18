/**
 * 文章分類與網址（openspec change `article-content-upgrade` design D7、D9）。
 *
 * 刻意不 import Sanity：sitemap 等測試會 `vi.mock("@/lib/articles")` 把整個模組換掉，
 * 路徑函式若放在那裡，測試裡就會變成 undefined（lessons 2026-09-04 的 `-core` 慣例）。
 */

export type ArticleCategory = "tea" | "travel";

const LIST_PATH: Record<ArticleCategory, string> = {
  tea:    "/tea-guide",
  travel: "/travel",
};

/** 未填或填了不認得的值都當茶知識——2026-12 以前的文章沒有分類，網址不能因此搬家 */
export function articleCategory(article: { category?: string | null }): ArticleCategory {
  return article.category === "travel" ? "travel" : "tea";
}

/** 分類的列表頁（不含 /en） */
export function articleListPath(category: ArticleCategory): string {
  return LIST_PATH[category];
}

/** 文章的正式網址（不含 /en） */
export function articlePath(article: { slug: string; category?: string | null }): string {
  return `${articleListPath(articleCategory(article))}/${article.slug}`;
}
