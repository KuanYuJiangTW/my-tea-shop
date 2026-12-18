import Image from "next/image";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { articlePath, type ArticleCategory } from "@/lib/article-paths";
import { pick, type ArticleSummary } from "@/lib/articles";

/**
 * 文章列表（`/tea-guide` 與 `/travel` 共用；openspec change `article-content-upgrade` D8）。
 * 介面字依分類取 `teaGuide` 或 `travelGuide` namespace，日期字串兩區共用 `teaGuide`。
 */
export default async function ArticleList({
  articles,
  category,
}: {
  articles: ArticleSummary[];
  category: ArticleCategory;
}) {
  const [t, tArea, locale] = await Promise.all([
    getTranslations("teaGuide"),
    getTranslations(category === "travel" ? "travelGuide" : "teaGuide"),
    getLocale(),
  ]);
  const isEn = locale === "en";
  const lp = (path: string) => (isEn ? `/en${path}` : path);

  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(isEn ? "en-US" : "zh-TW", {
      year: "numeric", month: isEn ? "long" : "numeric", day: "numeric",
    }).format(new Date(iso));

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <div className="bg-tea-green-mist py-12 md:py-20 border-b border-tea-green-pale">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-tea-green-ink text-xs tracking-eyebrow uppercase mb-4">{tArea("label")}</p>
          <h1 className="font-serif text-3xl md:text-5xl font-normal text-tea-text mb-4 tracking-display">{tArea("pageTitle")}</h1>
          <div className="w-10 h-0.5 bg-tea-green mx-auto mb-5" />
          <p className="text-tea-text-muted text-body-lg max-w-lg mx-auto">{tArea("pageTagline")}</p>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
        {articles.length === 0 ? (
          // Sanity 掛掉時 getArticles 回空陣列（見 src/lib/articles.ts）——
          // 顯示空狀態而不是讓頁面看起來壞掉
          <p className="text-center text-body text-tea-text-faint">{tArea("empty")}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-10">
            {articles.map(article => {
              const title   = pick(article.title, article.titleEn, isEn);
              const excerpt = pick(article.excerpt, article.excerptEn, isEn);
              const alt     = pick(article.coverImageAlt ?? title, article.coverImageAltEn, isEn);
              const date    = article.updatedAt ?? article.publishedAt;
              return (
                <Link
                  key={article.slug}
                  href={lp(articlePath(article))}
                  className="group block bg-white rounded-2xl overflow-hidden border border-tea-green-pale/60 shadow-sm hover:shadow-resting transition-shadow duration-base ease-standard"
                >
                  {article.coverImage && (
                    <div className="relative aspect-[16/9] overflow-hidden">
                      <Image
                        src={article.coverImage}
                        alt={alt}
                        fill
                        sizes="(max-width: 768px) 100vw, 480px"
                        className="object-cover group-hover:scale-105 transition-transform duration-slow ease-standard"
                      />
                    </div>
                  )}
                  <div className="p-6">
                    <p className="text-caption text-tea-text-faint mb-2">
                      {article.updatedAt ? t("updatedOn", { date: fmt(date) }) : t("publishedOn", { date: fmt(date) })}
                    </p>
                    <h2 className="font-serif text-xl font-normal text-tea-text mb-2 group-hover:text-tea-green-ink transition-colors duration-base ease-standard tracking-display">
                      {title}
                    </h2>
                    {/* 摘要截三行：列表頁的工作是讓人選一篇，不是讓人讀完 */}
                    <p className="text-body text-tea-text-muted line-clamp-3">{excerpt}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
