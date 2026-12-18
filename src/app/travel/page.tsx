import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import ArticleList from "@/components/article/ArticleList";
import { getArticles } from "@/lib/articles";
import { langAlternates, openGraphFor } from "@/lib/seo";

export const revalidate = 3600;

/**
 * 阿里山・梅山旅遊攻略列表（版面在 ArticleList，與 /tea-guide 共用）。
 *
 * 2026-12-18 建立時還沒有任何旅遊文章。空的時候要 noindex：一個只有標題和
 * 「準備中」的頁面被收錄，只會讓 Google 對這一區留下「內容很薄」的第一印象。
 * sitemap 也是有文章才收（src/app/sitemap.ts），導覽列入口等第一篇上線再加。
 */
export async function generateMetadata(): Promise<Metadata> {
  const [t, articles] = await Promise.all([
    getTranslations("travelGuide.meta"),
    getArticles("travel"),
  ]);
  return {
    title:       t("title"),
    description: t("description"),
    alternates:  await langAlternates("/travel"),
    openGraph: await openGraphFor("/travel", {
      titleWithBrand: t("title"),
      description:    t("description"),
    }),
    ...(articles.length === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function TravelPage() {
  const articles = await getArticles("travel");
  return <ArticleList articles={articles} category="travel" />;
}
