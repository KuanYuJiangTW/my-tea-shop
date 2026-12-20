import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getProductBySlug, getProducts } from "@/lib/products";
import { getProductReviews } from "@/lib/product-reviews";
import { buildVariants } from "@/lib/product-variants";
import { sourcingForProduct } from "@/lib/product-sourcing";
import { brewingGuideHref } from "@/lib/brewing-guide-links";
import { aggregateRatingFor, buildProductJsonLd, productPageUrl } from "@/lib/product-jsonld";
import { langAlternates, openGraphFor, jsonLdString } from "@/lib/seo";
import ProductPurchasePanel from "@/components/ProductPurchasePanel";
import ProductReviews from "@/components/ProductReviews";
import TrustRow from "@/components/TrustRow";
import type { Product } from "@/types";

// 與列表頁同一個節奏；後台改商品時會主動清（`api/admin/products/[id]`），
// 這個值只是保底。即時庫存由購買區在 client 端另外抓。
export const revalidate = 3600;

type Props = { params: Promise<{ slug: string }> };

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";

function localized(p: Product, isEn: boolean) {
  return {
    name:        isEn ? (p.nameEn || p.name) : p.name,
    altName:     isEn ? p.name : p.nameEn,
    origin:      isEn ? (p.originEn || p.origin) : p.origin,
    description: isEn ? (p.descriptionEn || p.description) : p.description,
  };
}

export async function generateStaticParams() {
  const products = await getProducts();
  return products.filter(p => p.slug).map(p => ({ slug: p.slug! }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug }  = await params;
  const product   = await getProductBySlug(slug);
  if (!product) return {};
  const isEn      = (await getLocale()) === "en";
  const { name, origin, description } = localized(product, isEn);

  // root layout 的 title.template 會接上「 | 品牌名」，這裡只放「品名・產地 海拔」。
  // 產地海拔放進標題是為了搜尋「阿里山金萱 800m」「Alishan oolong」這類帶地名的查詢。
  // 分隔符不用「｜」：template 已經用半形 |，兩種直線並排很亂；英文頁用 ·
  const title     = `${name}${isEn ? " · " : "・"}${origin} ${product.altitude}`;
  const path      = `/products/${slug}`;

  return {
    title,
    description,
    alternates: await langAlternates(path),
    openGraph: await openGraphFor(path, {
      titleWithBrand: title,
      description,
      // 沒照片就不帶 images，退回品牌 OG 圖（openGraphFor 的預設）。
      // 1376×768 是目前 public/images/products/*.png 的實際尺寸（2026-12-17 量過）
      ...(product.image
        ? { images: [{ url: product.image, width: 1376, height: 768, alt: name }] }
        : {}),
    }),
  };
}

export default async function ProductDetailPage({ params }: Props) {
  const { slug } = await params;
  const product  = await getProductBySlug(slug);
  if (!product) notFound();

  const [allProducts, reviews, t, tp, tn, tpr, locale] = await Promise.all([
    getProducts(),
    getProductReviews(product.id),
    getTranslations("productDetail"),
    getTranslations("products"),
    getTranslations("common.nav"),
    getTranslations("process"),
    getLocale(),
  ]);

  const isEn     = locale === "en";
  const prefix   = isEn ? "/en" : "";
  const pageUrl  = productPageUrl(product, baseUrl, isEn);
  const { name, altName, origin, description } = localized(product, isEn);
  const category = product.category === "烏龍茶" ? tp("categoryOolong") : tp("categoryBlack");
  const sourcing = sourcingForProduct(product.id);
  const brewHref = brewingGuideHref(slug, isEn);
  const others   = allProducts.filter(p => p.id !== product.id && p.slug);

  const variants = buildVariants(product, {
    loose:       tp("variantLoose"),
    teaBag:      tp("variantTeaBag"),
    teaBagHint:  tp("teaBagHint"),
    unitServing: tp("unitServing"),
    unitBox:     tp("unitBox"),
    teaBagSet:   tp("teaBagSet"),
  });

  // 沒有照片時為 null，只輸出 BreadcrumbList（design D5）
  const productJsonLd = buildProductJsonLd(product, {
    baseUrl,
    isEn,
    variants,
    aggregateRating: aggregateRatingFor(reviews),
  });

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": tn("home"), "item": isEn ? `${baseUrl}/en` : baseUrl },
      { "@type": "ListItem", "position": 2, "name": tp("pageTitle"), "item": `${baseUrl}${prefix}/products` },
      { "@type": "ListItem", "position": 3, "name": name, "item": pageUrl },
    ],
  };

  return (
    <div className="min-h-screen bg-tea-cream-light">
      {productJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(productJsonLd) }}
        />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd) }}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-12">
        {/* 麵包屑 */}
        <nav aria-label={t("breadcrumb")}>
          <ol className="flex flex-wrap items-center gap-1.5 text-caption text-tea-text-muted">
            <li>
              <Link href={prefix || "/"} className="py-1 hover:text-tea-green-ink transition-colors duration-base ease-standard">{tn("home")}</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href={`${prefix}/products`} className="py-1 hover:text-tea-green-ink transition-colors duration-base ease-standard">{tp("pageTitle")}</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-tea-text">{name}</li>
          </ol>
        </nav>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12">
          {/* 照片 */}
          <div className="space-y-4">
            <div className={`relative aspect-[1376/768] rounded-card overflow-hidden bg-gradient-to-br ${product.color} shadow-resting`}>
              {product.image ? (
                <Image
                  src={product.image}
                  alt={name}
                  fill
                  priority
                  sizes="(min-width: 1024px) 560px, 100vw"
                  className="object-cover"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  {/* 無圖時的佔位茶葉，與商品卡同一個圖形 */}
                  <svg width="120" height="120" viewBox="0 0 100 100" fill="none" className="opacity-25" aria-hidden="true">
                    <path d="M50 10C50 10 22 30 22 55C22 70.46 34.54 83 50 83C65.46 83 78 70.46 78 55C78 30 50 10 50 10Z" className="fill-tea-text"/>
                    <path d="M50 24C50 24 34 40 34 55C34 61.63 41.37 69 50 69C58.63 69 66 61.63 66 55C66 40 50 24 50 24Z" className="fill-tea-green"/>
                    <line x1="50" y1="83" x2="50" y2="94" className="stroke-tea-text" strokeWidth="4" strokeLinecap="round"/>
                  </svg>
                </div>
              )}
            </div>
            {/* 第二張只在桌機顯示：手機上兩張疊起來會把品名與購買區推到第二屏 */}
            {product.image2 && (
              <div className="hidden lg:block relative aspect-[1376/768] rounded-card overflow-hidden shadow-resting">
                <Image
                  src={product.image2}
                  alt={tp("imageAltSecond", { name })}
                  fill
                  sizes="(min-width: 1024px) 560px, 100vw"
                  className="object-cover"
                />
              </div>
            )}
          </div>

          {/* 資訊與購買 */}
          <div>
            <p className="text-tea-green-ink text-caption tracking-eyebrow uppercase mb-3">{category}</p>
            <h1 className="font-serif text-3xl md:text-4xl font-normal text-tea-text tracking-display">{name}</h1>
            {altName && <p className="text-tea-text-muted italic mt-1">{altName}</p>}

            {/* 來源標示（design D3）：查不到來源的茶不標，不預設成自家 */}
            {sourcing && (
              <p className="mt-4">
                <span className="inline-flex items-center gap-1.5 bg-tea-green-mist text-tea-green-ink text-caption font-medium px-3 py-1.5 rounded-pill">
                  {tpr(`sourcing.${sourcing}`)}・{origin}
                </span>
              </p>
            )}

            <dl className="mt-6 grid grid-cols-3 gap-4 border-y border-tea-cream-dark py-4">
              <div>
                <dt className="text-caption text-tea-text-muted">{t("origin")}</dt>
                <dd className="text-label font-medium text-tea-text mt-1">{origin}</dd>
              </div>
              <div>
                <dt className="text-caption text-tea-text-muted">{t("altitude")}</dt>
                <dd className="text-label font-medium text-tea-text mt-1 tabular-nums">{product.altitude}</dd>
              </div>
              <div>
                <dt className="text-caption text-tea-text-muted">{t("type")}</dt>
                <dd className="text-label font-medium text-tea-text mt-1">{category}</dd>
              </div>
            </dl>

            <p className="mt-6 text-body text-tea-text-muted leading-relaxed">{description}</p>

            <div className="mt-8">
              <ProductPurchasePanel product={product} />
            </div>

            {/* 購買區下方的延伸閱讀。直排、各自 py-2：手機上兩條連結上下相鄰，
                點擊區約 38px 才不容易點錯（客群不少是中老年） */}
            <div className="mt-6 flex flex-col items-start gap-1">
              {brewHref && (
                <Link
                  href={brewHref}
                  className="py-2 text-label text-tea-green-ink underline underline-offset-4 hover:text-tea-green-dark transition-colors duration-base ease-standard"
                >
                  {t("brewLink")} →
                </Link>
              )}
              <Link
                href={`${prefix}/process`}
                className="py-2 text-label text-tea-green-ink underline underline-offset-4 hover:text-tea-green-dark transition-colors duration-base ease-standard"
              >
                {t("processLink")} →
              </Link>
            </div>
          </div>
        </div>

        {/* 顧客回饋：沒有可見評價時 ProductReviews 回 null，整段不出現 */}
        {reviews.length > 0 && (
          <section className="mt-16">
            <h2 className="font-serif text-2xl font-normal text-tea-text tracking-display mb-6">{tp("reviews.sectionTitle")}</h2>
            <ProductReviews productName={name} reviews={reviews} />
          </section>
        )}

        {/* 其他茶款 */}
        {others.length > 0 && (
          <section className="mt-16">
            <h2 className="font-serif text-2xl font-normal text-tea-text tracking-display mb-6">{t("moreTeas")}</h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {others.map(p => {
                const o = localized(p, isEn);
                return (
                  <li key={p.id}>
                    <Link
                      href={`${prefix}/products/${p.slug}`}
                      className="block h-full bg-white rounded-card p-5 border border-tea-green-pale shadow-resting hover:shadow-raised transition-shadow duration-base ease-standard"
                    >
                      <p className="font-serif text-lg text-tea-text">{o.name}</p>
                      <p className="text-caption text-tea-text-muted mt-1">{o.origin}・{p.altitude}</p>
                      <p className="text-label font-medium text-tea-text mt-3 tabular-nums">NT${p.price.toLocaleString()} <span className="text-caption text-tea-text-muted font-normal">/ 150g</span></p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <TrustRow locale={locale} />
      </div>
    </div>
  );
}
