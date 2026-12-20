import Image from "next/image";
import Link from "next/link";

import { articlePath } from "@/lib/article-paths";
import { pick, type ArticleSummary } from "@/lib/articles";

/** 首頁最多放幾篇（最新的在前；`getArticles` 已依發布日新到舊排） */
export const HOME_TEA_GUIDE_LIMIT = 3;

export interface HomeTeaGuideLabels {
  /** eyebrow 小標，沿用首頁其他區塊的英文標籤語彙（Experience、Brand Story⋯） */
  sectionLabel: string;
  title:        string;
  tagline:      string;
  viewAll:      string;
}

/**
 * 首頁的茶知識區塊（2026-12-19 業主：「重要入口不要只放在選單裡」）。
 *
 * 手機上導覽列收在 ☰ 裡，藏起來的導覽發現率明顯較低，所以首頁要有一個
 * 不用打開選單就看得到的入口。卡片版型跟著首頁「茶山體驗」的卡片走
 * （同一頁上相鄰兩區，卡片長得不一樣會很突兀），內容結構沿用 `/tea-guide`
 * 列表（日期、標題、三行摘要）。
 *
 * 沒有文章時（Sanity 掛掉時 `getArticles` 也回空陣列）整個區塊不出現——
 * 首頁不放「文章準備中」這種空狀態。
 */
export default function HomeTeaGuide({
  articles,
  isEn,
  labels,
  dateLabel,
}: {
  articles: ArticleSummary[];
  isEn: boolean;
  labels: HomeTeaGuideLabels;
  /** 「最後更新 {date}」或「發布於 {date}」，日期格式由呼叫端決定（與 /tea-guide 列表同一套） */
  dateLabel: (kind: "updatedOn" | "publishedOn", iso: string) => string;
}) {
  const shown = articles.slice(0, HOME_TEA_GUIDE_LIMIT);
  if (shown.length === 0) return null;

  const lp = (path: string) => (isEn ? `/en${path}` : path);

  return (
    // 底色接在「茶山體驗」（bg-white）之後、品牌故事（深色）之前。首頁的淺底是
    // cream → cream-light → white 依序變亮再落到深色（docs/design-system.md 2.1.1），
    // 這裡延續最亮那一階、不倒退回 cream-light；兩段同色，所以用 cream-dark 細線分開
    // （白底上的分隔線就是用它，2.1.2）
    <section className="py-section md:py-section-lg bg-white border-t border-tea-cream-dark">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between gap-6 mb-12">
          <div>
            <p className="text-tea-green-ink text-xs tracking-eyebrow uppercase mb-3">{labels.sectionLabel}</p>
            <h2 className="font-serif text-3xl md:text-4xl font-normal text-tea-text mb-2 tracking-display">{labels.title}</h2>
            <p className="text-tea-text-muted text-body-lg">{labels.tagline}</p>
          </div>
          <Link
            href={lp("/tea-guide")}
            className="flex-shrink-0 text-tea-green-ink hover:text-tea-green-dark font-medium text-sm flex items-center gap-1 py-2 transition-colors"
          >
            {labels.viewAll}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </Link>
        </div>

        {/* 兩篇時不開第三欄：三欄只放兩張，右邊空一格看起來像少了東西 */}
        <ul className={`grid grid-cols-1 md:grid-cols-2 ${shown.length >= 3 ? "lg:grid-cols-3" : ""} gap-6`}>
          {shown.map((article) => {
            const title   = pick(article.title, article.titleEn, isEn);
            const excerpt = pick(article.excerpt, article.excerptEn, isEn);
            const alt     = pick(article.coverImageAlt ?? title, article.coverImageAltEn, isEn);
            const date    = article.updatedAt
              ? dateLabel("updatedOn", article.updatedAt)
              : dateLabel("publishedOn", article.publishedAt);
            return (
              <li key={article.slug}>
                <Link
                  href={lp(articlePath(article))}
                  className="group flex flex-col h-full bg-white rounded-card overflow-hidden shadow-resting hover:shadow-raised transition-shadow duration-base ease-standard border border-tea-green-pale/50"
                >
                  {/* 無圖時手機（單欄）不留圖區：375px 實測兩張卡各空 192px 米色，
                      一屏只看得到半張卡。md 以上是多欄，圖區要在才對得齊旁邊有圖的卡 */}
                  <div className={`${article.coverImage ? "" : "hidden md:block "}relative h-48 overflow-hidden bg-tea-cream`}>
                    {article.coverImage ? (
                      <Image
                        src={article.coverImage}
                        alt={alt}
                        fill
                        sizes="(min-width: 1024px) 400px, (min-width: 768px) 50vw, 100vw"
                        className="object-cover group-hover:scale-105 transition-transform duration-reveal ease-standard"
                      />
                    ) : (
                      // 沒封面圖（例如沖泡攻略）：米色底＋品牌茶葉標記，與 Header logo 同一個圖形。
                      // 不放假照片——產地即證據，圖庫照會讓整排卡片失去可信度（設計系統原則 1）。
                      // 高度與有圖的卡片相同，多欄時整排卡片才對得齊
                      <div data-testid="article-cover-placeholder" className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                        <svg width="64" height="64" viewBox="0 0 34 34" fill="none" className="opacity-60">
                          <path d="M17 4C17 4 8 11 8 20C8 24.97 12.03 29 17 29C21.97 29 26 24.97 26 20C26 11 17 4 17 4Z" className="fill-tea-green" opacity="0.85" />
                          <path d="M17 9C17 9 12 15 12 20C12 22.76 14.24 25 17 25C19.76 25 22 22.76 22 20C22 15 17 9 17 9Z" className="fill-tea-green-light" />
                          <line x1="17" y1="29" x2="17" y2="33" className="stroke-tea-green-dark" strokeWidth="2.5" strokeLinecap="round" />
                          <line x1="14" y1="31" x2="17" y2="29" className="stroke-tea-green-dark" strokeWidth="1.5" strokeLinecap="round" />
                          <line x1="20" y1="31" x2="17" y2="29" className="stroke-tea-green-dark" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      </div>
                    )}
                  </div>
                  <div className="p-5">
                    {/* 日期用 text-muted 不用 /tea-guide 列表的 text-faint：faint 在白底上只有 2.5，不過 AA */}
                    <p className="text-caption text-tea-text-muted mb-2">{date}</p>
                    <h3 className="font-serif text-xl font-semibold text-tea-text mb-2 group-hover:text-tea-green-ink transition-colors">
                      {title}
                    </h3>
                    {/* 摘要 16px、截三行：與 /tea-guide 列表同；客群不少是中老年，不縮到 14px */}
                    <p className="text-body text-tea-text-muted line-clamp-3">{excerpt}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
