import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { articleCategory, articlePath } from "@/lib/article-paths";
import { getArticles } from "@/lib/articles";
import { getExperienceTypes } from "@/lib/experiences";
import { getProducts } from "@/lib/products";

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";

// sitemap 刻意每次請求即時產生（見 sitemap() 開頭的 connection()），不做靜態也不做 ISR：
// - 靜態（什麼都不設）：停在部署當下，後台下架的體驗、新文章要等下次部署（2026-11-07）
// - ISR（revalidate = 3600）：2026-12-19 正式站實測，Sanity webhook 回 200、
//   revalidateTag("sanity") 與 revalidatePath("/sitemap.xml") 都呼叫了，
//   這筆 ISR 快取也確實掛著這兩個標籤，Vercel 卻仍回 x-vercel-cache: HIT、Age 持續增加，
//   新文章要等滿一小時才進 sitemap。同一則通知清文章頁就有效——文章頁是動態渲染，
//   吃的是 fetch data cache。所以讓 sitemap 也走同一條：即時產生、資料走 data cache
// Sanity 查詢仍有 SANITY_CACHE_TAG 快取（webhook 清得到），每次請求只多兩次 Supabase 查詢。
// webhook 與後台上下架裡的 revalidatePath("/sitemap.xml") 現在是無作用的保險，留著無害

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
  // 讓這個路由變成動態渲染，原因見檔頭。拿掉它 sitemap 會變回建置時的靜態檔
  await connection();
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
