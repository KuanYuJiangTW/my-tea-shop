"use client";

import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";

export default function Footer() {
  const t = useTranslations("common.footer");
  const locale = useLocale();
  const lp = (path: string) => locale === "en" ? `/en${path}` : path;

  return (
    <footer className="bg-tea-text text-tea-cream-light mt-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-10">
          {/* Brand */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <svg width="28" height="28" viewBox="0 0 34 34" fill="none">
                <path
                  d="M17 4C17 4 8 11 8 20C8 24.97 12.03 29 17 29C21.97 29 26 24.97 26 20C26 11 17 4 17 4Z"
                  fill="#A3BFA8"
                  opacity="0.9"
                />
                <path
                  d="M17 9C17 9 12 15 12 20C12 22.76 14.24 25 17 25C19.76 25 22 22.76 22 20C22 15 17 9 17 9Z"
                  fill="#C8DDD0"
                />
                <line x1="17" y1="29" x2="17" y2="33" stroke="#A3BFA8" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
              <h3 className="font-serif text-xl font-semibold text-tea-green-light">霧抉茶</h3>
            </div>
            <p className="text-sm text-tea-green-pale leading-relaxed whitespace-pre-line">
              {t("tagline")}
            </p>
          </div>

          {/* Links */}
          <div>
            <h4 className="font-medium mb-5 text-tea-green-light tracking-wide">{t("quickLinks")}</h4>
            {/* space-y 縮到 1、改由 Link 的 py-2 撐出點擊區：
                手機上這排連結原本只有 18px 高（WCAG 2.2 的 AA 門檻是 24px），
                很容易點錯。用 padding 取代 margin，點擊區變 34px 而視覺行距幾乎不變 */}
            <ul className="space-y-1">
              {[
                { href: lp("/products"),    key: "products" },
                { href: lp("/alishan-tea"), key: "alishan" },
                { href: lp("/process"),     key: "process" },
                { href: lp("/tea-guide"),   key: "teaGuide" },
                { href: lp("/about"),       key: "about" },
                { href: lp("/cart"),        key: "cart" },
              ].map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="block py-2 text-sm text-tea-green-pale hover:text-tea-green-light transition-colors"
                  >
                    {t(`links.${link.key}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal */}
          <div>
            <h4 className="font-medium mb-5 text-tea-green-light tracking-wide">{t("legal")}</h4>
            {/* space-y 縮到 1、改由 Link 的 py-2 撐出點擊區：
                手機上這排連結原本只有 18px 高（WCAG 2.2 的 AA 門檻是 24px），
                很容易點錯。用 padding 取代 margin，點擊區變 34px 而視覺行距幾乎不變 */}
            <ul className="space-y-1">
              {[
                { href: lp("/privacy"),       key: "privacy" },
                { href: lp("/return-policy"), key: "returnPolicy" },
                { href: lp("/faq"),           key: "faq" },
              ].map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="block py-2 text-sm text-tea-green-pale hover:text-tea-green-light transition-colors"
                  >
                    {t(`legalLinks.${link.key}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h4 className="font-medium mb-5 text-tea-green-light tracking-wide">{t("contactUs")}</h4>
            <ul className="space-y-3 text-sm text-tea-green-pale">
              <li className="flex items-start gap-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="mt-0.5 flex-shrink-0 text-tea-green">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                {t("address")}
              </li>
              <li className="flex items-center gap-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="flex-shrink-0 text-tea-green">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.37 9.5 19.79 19.79 0 01.38 4.46 2 2 0 012.37 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L6.41 9.84a16 16 0 006.75 6.75l1.2-1.21a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z" />
                </svg>
                0972-619-391
              </li>
              <li className="flex items-center gap-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="flex-shrink-0 text-tea-green">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                  <polyline points="22,6 12,13 2,6" />
                </svg>
                {/* email 是不可斷字的長字串，md 四欄時欄寬只有 146px 會撐破版面
                    （768px 實測欄內溢出 35px）。break-all 讓它需要時才折行 */}
                <span className="min-w-0 break-all">qdbzdt2846@gmail.com</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-white/10 mt-10 pt-8 text-center text-xs text-tea-green-pale space-y-3">
          <p>
            <Link href={lp("/web-design")} className="hover:text-tea-green-light transition-colors underline underline-offset-2">
              {t("webDesignBadge")}
            </Link>
          </p>
          <p>{t("copyright")}</p>
        </div>
      </div>
    </footer>
  );
}
