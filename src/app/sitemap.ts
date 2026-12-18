import type { MetadataRoute } from "next";
import { articleCategory, articlePath } from "@/lib/article-paths";
import { getArticles } from "@/lib/articles";
import { getExperienceTypes } from "@/lib/experiences";
import { getProducts } from "@/lib/products";

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";

// 沒有這行時 sitemap 是建置時產生的靜態檔，直到下次部署才會更新：
// 後台下架的體驗、Sanity 新增的文章都會一直停在舊版本。
// 後台上下架會另外主動清（api/admin/experience-types/[id]），這裡是保底
export const revalidate = 3600;

type ChangeFrequency = NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;

const STATIC_PAGES: Array<{ path: string; changeFrequency: ChangeFrequency; priority: number }> = [
  { path: "",               changeFrequency: "weekly",  priority: 1 },
  { path: "/products",      changeFrequency: "weekly",  priority: 0.9 },
  { path: "/experiences",   changeFrequency: "weekly",  priority: 0.85 },
  { path: "/alishan-tea",   changeFrequency: "monthly", priority: 0.75 },
  // 列表頁本身也要收錄：底下的文章一直都在 sitemap 裡，但少了列表頁，
  // 爬蟲就沒有一個能一次看到全部文章的入口，新文章只能等連結被發現
  { path: "/tea-guide",     changeFrequency: "weekly",  priority: 0.7 },
  { path: "/process",       changeFrequency: "monthly", priority: 0.7 },
  { path: "/about",         changeFrequency: "monthly", priority: 0.7 },
  { path: "/faq",           changeFrequency: "monthly", priority: 0.6 },
  { path: "/contact",       changeFrequency: "monthly", priority: 0.6 },
  { path: "/web-design",    changeFrequency: "monthly", priority: 0.6 },
  { path: "/web-design/case", changeFrequency: "monthly", priority: 0.5 },
  { path: "/privacy",       changeFrequency: "yearly",  priority: 0.3 },
  { path: "/return-policy", changeFrequency: "yearly",  priority: 0.3 },
];

// 每個路徑同時輸出 zh-TW（無前綴）與 en（/en 前綴）兩個 URL，並互相標註 hreflang
function localizedEntries(
  path: string,
  lastModified: Date,
  changeFrequency: ChangeFrequency,
  priority: number,
): MetadataRoute.Sitemap {
  const zhUrl = `${baseUrl}${path}` || baseUrl;
  const enUrl = `${baseUrl}/en${path}`;
  // x-default 指向 zh-TW（預設語言），與各頁 HTML head 的 hreflang 叢集一致——
  // 兩邊給不同的叢集內容會讓 Google 收到互相矛盾的語言對應。
  // 見 src/lib/seo.ts 的 langAlternates。
  const languages = { "zh-TW": zhUrl, en: enUrl, "x-default": zhUrl };

  return [
    { url: zhUrl, lastModified, changeFrequency, priority, alternates: { languages } },
    { url: enUrl, lastModified, changeFrequency, priority, alternates: { languages } },
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const [experiences, articles, products] = await Promise.all([
    getExperienceTypes(),
    getArticles(),
    getProducts(),
  ]);

  return [
    ...STATIC_PAGES.flatMap(p =>
      localizedEntries(p.path, now, p.changeFrequency, p.priority),
    ),
    // 產品詳細頁：getProducts 只回上架中的茶，下架的自然不在 sitemap。
    // 靜態備援資料（DB 讀不到時）沒有 slug，那時就不輸出，避免產生 404 網址
    ...products.filter(p => p.slug).flatMap(p =>
      localizedEntries(`/products/${p.slug}`, now, "weekly", 0.85),
    ),
    ...experiences.flatMap(exp =>
      localizedEntries(`/experiences/${exp.slug}`, now, "monthly", 0.8),
    ),
    // 旅遊攻略列表：有旅遊文章才收。空的列表頁是 noindex（src/app/travel/page.tsx），
    // 放進 sitemap 等於叫爬蟲來看一個叫它別收錄的頁面
    ...(articles.some(a => articleCategory(a) === "travel")
      ? localizedEntries("/travel", now, "weekly", 0.7)
      : []),
    // 文章的 lastModified 用實際的更新時間，不用 now——季節性文章一年才動一次，
    // 每次 build 都謊報成今天會讓爬蟲失去判斷依據。網址依分類（茶知識 /tea-guide、旅遊 /travel）
    ...articles.flatMap(a =>
      localizedEntries(articlePath(a), new Date(a.updatedAt ?? a.publishedAt), "monthly", 0.7),
    ),
  ];
}
