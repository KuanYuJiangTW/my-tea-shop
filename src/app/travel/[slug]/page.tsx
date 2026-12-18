import type { Metadata } from "next";

import ArticleDetail, { articleMetadata } from "@/components/article/ArticleDetail";

// 內容在 src/components/article/ArticleDetail.tsx，與 /tea-guide/[slug] 共用
export const revalidate = 3600;

// 刻意不寫 generateStaticParams（2026-12-18）：頁面會讀語系 header（getLocale），每次都是
// 動態產生。有 generateStaticParams 時，build 當下若一篇都沒抓到（旅遊區剛開、或 Sanity
// 暫時連不上），Next 會把路由標成靜態，執行時一讀 header 就 DYNAMIC_SERVER_USAGE、整區 500。
// 快取靠 sanityFetch 的 1 小時 data cache 與 webhook 清除，不靠預先產生頁面。

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return articleMetadata(slug, "travel");
}

export default async function TravelArticlePage({ params }: Props) {
  const { slug } = await params;
  return <ArticleDetail slug={slug} category="travel" />;
}
