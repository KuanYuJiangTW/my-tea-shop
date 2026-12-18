import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import ArticleList from "@/components/article/ArticleList";
import { getArticles } from "@/lib/articles";
import { langAlternates, openGraphFor } from "@/lib/seo";

export const revalidate = 3600;

/**
 * 茶知識文章列表（版面在 ArticleList，與 /travel 共用）。
 *
 * **這一頁本來不存在，但全站早就當它存在了**（2026-08-25 發現）：每篇文章的
 * BreadcrumbList JSON-LD 第二層都指向 `/tea-guide`，而那個網址回 404。
 * 送 Search Console 建立索引時被擋下來才浮出水面——麵包屑指向 404 不會有任何
 * 錯誤訊息，只會讓 Google 收到一組指向死路的結構化資料。
 *
 * 所以這頁的第一個責任是讓那個麵包屑成立，第二個才是當文章入口：沒有它，
 * 新文章只能靠零星的內文連結被發現。
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teaGuide.meta");
  return {
    // 品牌名交給 root layout 的 title.template 接（見 faq/page.tsx 註解）
    title:       t("title"),
    description: t("description"),
    alternates:  await langAlternates("/tea-guide"),
    openGraph: await openGraphFor("/tea-guide", {
      titleWithBrand: t("title"),
      description:    t("description"),
    }),
  };
}

export default async function TeaGuidePage() {
  // 只列茶知識（含未填分類的舊文章）；旅遊文章在 /travel
  const articles = await getArticles("tea");
  return <ArticleList articles={articles} category="tea" />;
}
