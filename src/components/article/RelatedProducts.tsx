import Image from "next/image";
import Link from "next/link";

import type { Product } from "@/types";

/**
 * 文末推薦茶葉（openspec change `article-content-upgrade` design D6）。
 *
 * 只顯示資料庫裡已有的事實：照片、品名、產地與海拔。來源（自家茶園／合作茶農）
 * 交給產品詳細頁講——那裡有完整標示，這裡少寫一句就少一個寫錯的機會。
 */
export default function RelatedProducts({
  products,
  isEn,
  title,
  cta,
}: {
  products: Product[];
  isEn:     boolean;
  title:    string;
  cta:      string;
}) {
  if (products.length === 0) return null;
  const lp = (path: string) => (isEn ? `/en${path}` : path);

  return (
    <section className="mt-14">
      <h2 className="font-serif text-xl font-normal text-tea-text mb-5 tracking-display">{title}</h2>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {products.map(p => {
          const name   = isEn ? (p.nameEn || p.name) : p.name;
          const origin = isEn ? (p.originEn || p.origin) : p.origin;
          const meta   = [origin, p.altitude].filter(Boolean).join(" · ");
          return (
            <li key={p.slug}>
              <Link
                href={lp(`/products/${p.slug}`)}
                className="group flex items-center gap-4 bg-white rounded-2xl border border-tea-green-pale p-4 hover:border-tea-green-ink transition-colors duration-base ease-standard"
              >
                {p.image && (
                  <div className="relative w-20 h-20 shrink-0 rounded-xl overflow-hidden bg-tea-cream">
                    <Image src={p.image} alt={name} fill sizes="80px" className="object-cover" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-body font-medium text-tea-text group-hover:text-tea-green-ink transition-colors duration-base ease-standard">
                    {name}
                  </p>
                  {meta && <p className="text-caption text-tea-text-muted mt-0.5">{meta}</p>}
                  <span className="inline-block text-caption text-tea-green-ink font-medium mt-1.5">{cta} →</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
