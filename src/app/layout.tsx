import type { Metadata, Viewport } from "next";
import "./fonts.css";
import "./globals.css";
import { headers } from "next/headers";
import { CartProvider } from "@/context/CartContext";
import { AuthProvider } from "@/context/AuthContext";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import LineTag from "@/components/LineTag";
import SiteChrome from "@/components/SiteChrome";
import ChatWidget from "@/components/ChatWidget";
import { preload } from "react-dom";
import { FONT_PRELOADS } from "@/lib/font-preloads";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { openGraphFor } from "@/lib/seo";

// 字體單一來源：自架字型。`./fonts.css`（由 scripts/sync-google-fonts.mjs 產生）定義 @font-face
// 與 --font-latin／--font-sans／--font-serif 三個變數；globals.css 不再定義字體變數。
// 為什麼不用 next/font/google：它每次 build 都連 Google 下載 221 個檔，任一失敗 build 就中斷
// （2026-12-19～20 一天三次）。自架的字型檔與當時 next/font 下載的逐位元相同、切片相同，畫面不變。
// 拉丁字排在 font-sans 最前面走 Geist，中文由 Noto Sans TC 接手（見 tailwind.config.ts）。
// 字重（要改就改產生腳本再重跑）：Noto Sans TC 400/500/600/700、Noto Serif TC 400/600/700、
// Geist 可變字重。300 全站 0 處所以不載；600 全站 81 處要載，否則中文 semibold 是瀏覽器假造的。

export const viewport: Viewport = {
  viewportFit: "cover",
};

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";

// 全站 metadata 的預設值。**必須是 generateMetadata 而非靜態物件**：
// title.template、og:locale、og:site_name 等都要跟著語言換，而 locale 只有在
// request 期間才拿得到（/en 是 proxy 內部 rewrite，沒有 [locale] 路由段）。
// 這裡的 openGraph／twitter 會被「沒有自己宣告 og」的頁面繼承，所以不雙語化
// 的話，那些英文頁分享出去仍是中文卡片。
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("siteMeta");
  const brand = t("brand");
  return {
    metadataBase: new URL(baseUrl),
    title: {
      default: t("defaultTitle"),
      template: t("titleTemplate"),
    },
    description: t("description"),
    keywords: t.raw("keywords") as string[],
    authors: [{ name: brand }],
    creator: brand,
    // 全站預設值。各頁一律用同一個 openGraphFor() 覆寫（見 src/lib/seo.ts 的說明）。
    openGraph: await openGraphFor("/", {
      title: t("ogTitle"),
      description: t("ogDescription"),
    }),
    twitter: {
      card: "summary_large_image",
      title: t("ogTitle"),
      description: t("ogDescription"),
      images: ["/opengraph-image"],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
      },
    },
    verification: {
      google: "KeiUxoKScCoDWTyzLMF-tXp_qLuIfFsKxX0L-977Mik",
    },
    // 注意：canonical 由各頁自行宣告（src/lib/seo.ts 的 langAlternates），
    // 不在 root layout 設全站 canonical，避免未宣告的頁面被誤標為首頁的重複內容。
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const locale = await getLocale();
  const messages = await getMessages();
  // 等同 next/font 的 subsets: ["latin"]：三支字型的 latin 切片提早下載（React 會輸出成 Link 標頭）
  for (const href of FONT_PRELOADS) {
    preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

  return (
    <html
      lang={locale === "en" ? "en" : "zh-TW"}
      className="font-sans"
    >
      <body>
        <GoogleAnalytics nonce={nonce} />
        <LineTag nonce={nonce} />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <AuthProvider>
            <CartProvider>
              <SiteChrome>{children}</SiteChrome>
              <ChatWidget />
            </CartProvider>
          </AuthProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
