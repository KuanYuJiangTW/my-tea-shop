"use client";

import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { getSupabaseBrowserClient } from "@/lib/supabase-client";
import { NAV_ITEMS, isNavActive } from "@/lib/site-nav";
import LanguageSwitcher, { QuickLocaleSwitcher } from "@/components/LanguageSwitcher";
import { useTranslations, useLocale } from "next-intl";

/**
 * 手機選單每一項共用的尺寸（2026-12-19 業主決定：客群有不少中老年人）：
 * - 字級比一般內文大一階：text-body（16px）→ text-body-lg（18px）
 * - 點擊區至少 48px 高（Material 建議 48dp），用 min-h 加 padding 撐，
 *   不靠行高（docs/design-system.md 2.1.4）
 * 選單裡的每一項都要套這組，包括導覽連結、AI 茶葉顧問、會員、登入、登出，
 * 不然同一份清單會一項大一項小。
 */
export const MOBILE_MENU_ITEM =
  "flex items-center min-h-12 py-2 px-2 text-body-lg rounded-inline transition-colors duration-base ease-standard";

export default function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const { totalItems } = useCart();
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("common");
  const locale = useLocale();
  const lp = (path: string) => locale === "en" ? `/en${path}` : path;

  // 項目、順序與「目前所在頁」的規則都在 site-nav.ts（業主拍板的事都寫在那裡）
  const navLinks = NAV_ITEMS.map((item) => ({
    href: lp(item.path),
    label: t(`nav.${item.key}`),
    active: isNavActive(pathname, item.path),
  }));

  // 點選外部關閉 user dropdown
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handleLogout() {
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
    setIsUserMenuOpen(false);
    router.push("/");
    router.refresh();
  }

  // 取得顯示名稱
  const displayName =
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    t("user.member");

  return (
    <header className="bg-tea-cream border-b border-tea-green-pale sticky top-0 z-50 shadow-resting">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          {/* flex-shrink-0：品牌標記永遠不讓步。1024px＋英文＋登入長名字時整列會差約 10px，
              預設的 flex 收縮會挑上 logo，把「霧抉茶」擠成兩行、SVG 也縮成 30px。
              鎖住這裡，那 10px 就轉嫁給下面本來就設計成會 truncate 的使用者名稱 */}
          <Link href={lp("/")} className="flex flex-shrink-0 items-center gap-2.5">
            {/* 顏色走 fill-/stroke- utility，不寫死 hex——這是全站最顯眼的品牌標記，
                色盤調整時漏掉這裡等於 logo 與其他地方不同色 */}
            <svg width="34" height="34" viewBox="0 0 34 34" fill="none">
              <path
                d="M17 4C17 4 8 11 8 20C8 24.97 12.03 29 17 29C21.97 29 26 24.97 26 20C26 11 17 4 17 4Z"
                className="fill-tea-green"
                opacity="0.85"
              />
              <path
                d="M17 9C17 9 12 15 12 20C12 22.76 14.24 25 17 25C19.76 25 22 22.76 22 20C22 15 17 9 17 9Z"
                className="fill-tea-green-light"
              />
              <line x1="17" y1="29" x2="17" y2="33" className="stroke-tea-green-dark" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="14" y1="31" x2="17" y2="29" className="stroke-tea-green-dark" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="20" y1="31" x2="17" y2="29" className="stroke-tea-green-dark" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <span className="font-serif text-xl font-bold text-tea-text tracking-wide whitespace-nowrap">霧抉茶</span>
          </Link>

          {/* Desktop Nav */}
          {/* 斷點是 lg 不是 md：768px（md 起點）放不下六項導覽。實測 EN 標籤單行合計
              約 386px，加 logo 104 與右側控制 160 就是 650，容器只剩 705，五道間距
              每道剩 11px——不是調 gap 能解的。舊版停在 md 的代價是橫向捲軸 34px、
              logo 被壓到 65px、三個 EN 連結折成兩行。加導覽項目前先在 1024px 量一次。
              2026-12-19 加「茶知識」成 7 項：1024px 英文未登入時整列超出 35px（橫向捲軸 3px），
              gap 在 lg 收到 6（省 48px）、xl 以上維持 8。不縮字級——客群不少是中老年 */}
          <nav className="hidden lg:flex items-center lg:gap-6 xl:gap-8">
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                aria-current={link.active ? "page" : undefined}
                className={`whitespace-nowrap transition-colors duration-base ease-standard text-label font-medium tracking-wide ${
                  // 目前頁：互動綠＋底線。不改字重——粗體會讓字變寬、整排導覽跟著位移。
                  // 底線是必要的：green-ink 與 text-muted 明度幾乎相同（淺底上都是 4.5 左右），
                  // 只靠顏色分不出來，對色覺不同的客人更是如此（WCAG 1.4.1）
                  link.active
                    ? "text-tea-green-ink underline decoration-2 underline-offset-8"
                    : "text-tea-text-muted hover:text-tea-green-ink"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Right: Language + User + Cart + Mobile toggle */}
          <div className="flex items-center gap-2">
            {/* 完整的「中文 / EN」切換器 74px，xl（1280px）以上才出現；
                xl 以下改用 36px 的 QuickLocaleSwitcher，功能不減只是變窄。
                原本是 lg 起就用完整版，2026-12-19 導覽列加到 7 項後，1024px 英文版
                gap 收到 6 仍只剩 0px（登入且名字長時超出 59px）。改成 xl 才用完整版，
                省下的 42px 讓 1024px 回到加項目前的餘裕（未登入 +40，main 是 +37） */}
            <div className="hidden xl:flex items-center mr-1">
              <LanguageSwitcher />
            </div>

            {/* User Menu (Desktop) */}
            {!loading && (
              <div className="hidden lg:block relative" ref={userMenuRef}>
                {user ? (
                  <>
                    <button
                      onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-control hover:bg-tea-green-mist transition-colors duration-base ease-standard text-label text-tea-text-muted hover:text-tea-green-ink"
                    >
                      {/* 兩個圖示 flex-shrink-0：版面吃緊時要被壓縮的是名字（它有 truncate
                          會出現省略號），不是圖示——圖示被壓會變形且看不出原因 */}
                      <svg viewBox="0 0 24 24" className="w-4 h-4 flex-shrink-0 fill-current">
                        <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/>
                      </svg>
                      <span className="max-w-[80px] truncate font-medium">{displayName}</span>
                      <svg viewBox="0 0 24 24" className={`w-3 h-3 flex-shrink-0 fill-current transition-transform ${isUserMenuOpen ? "rotate-180" : ""}`}>
                        <path d="M7 10l5 5 5-5z"/>
                      </svg>
                    </button>

                    {isUserMenuOpen && (
                      <div className="absolute right-0 top-full mt-2 w-44 bg-white rounded-card shadow-float border border-tea-cream-dark py-1.5 z-50">
                        <Link
                          href={lp("/account")}
                          onClick={() => setIsUserMenuOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2.5 text-label text-tea-text hover:bg-tea-green-mist hover:text-tea-green-ink transition-colors duration-base ease-standard"
                        >
                          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current text-tea-text-muted">
                            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
                          </svg>
                          {t("user.account")}
                        </Link>
                        <Link
                          href={lp("/account?tab=orders")}
                          onClick={() => setIsUserMenuOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2.5 text-label text-tea-text hover:bg-tea-green-mist hover:text-tea-green-ink transition-colors duration-base ease-standard"
                        >
                          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current text-tea-text-muted">
                            <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z"/>
                          </svg>
                          {t("user.orders")}
                        </Link>
                        <div className="my-1 border-t border-tea-cream" />
                        <button
                          onClick={handleLogout}
                          className="flex w-full items-center gap-2.5 px-4 py-2.5 text-label text-rose-400 hover:bg-rose-50 transition-colors duration-base ease-standard"
                        >
                          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
                            <path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>
                          </svg>
                          {t("user.logout")}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <Link
                    href={lp("/auth/login")}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-control hover:bg-tea-green-mist transition-colors duration-base ease-standard text-label text-tea-text-muted hover:text-tea-green-ink"
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
                      <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/>
                    </svg>
                    {t("user.login")}
                  </Link>
                )}
              </div>
            )}

            {/* Quick Locale Switch：手機到 1279px（< xl）都用這顆窄的 */}
            <div className="xl:hidden">
              <QuickLocaleSwitcher />
            </div>

            {/* Cart */}
            <Link href={lp("/cart")} className="relative p-2 group">
              <svg
                width="22" height="22" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="1.8"
                className="text-tea-text group-hover:text-tea-green-ink transition-colors"
              >
                <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 01-8 0" />
              </svg>
              {totalItems > 0 && (
                <span className="absolute -top-0.5 -right-0.5 bg-tea-green-dark text-white text-caption rounded-pill w-5 h-5 flex items-center justify-center font-medium">
                  {totalItems}
                </span>
              )}
            </Link>

            {/* Mobile hamburger */}
            {/* 點擊區 44×44px（Apple 建議 44pt）。原本 p-2＋22px 圖示只有 38px，
                手指大一點的人容易點到旁邊的購物車 */}
            <button
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="lg:hidden inline-flex items-center justify-center w-11 h-11 text-tea-text"
              aria-label={t("menu")}
              aria-expanded={isMenuOpen}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                {isMenuOpen ? (
                  <path d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <>
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <line x1="3" y1="12" x2="21" y2="12" />
                    <line x1="3" y1="18" x2="21" y2="18" />
                  </>
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile Nav */}
        {isMenuOpen && (
          <div className="lg:hidden py-4 border-t border-tea-green-pale space-y-1">
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                aria-current={link.active ? "page" : undefined}
                className={`${MOBILE_MENU_ITEM} ${
                  // 目前頁：與桌機同樣是互動綠＋底線，另加 hover 用的淡綠底讓整行看得出來。
                  // green-ink 壓在 green-mist 上 4.56，過 AA
                  link.active
                    ? "bg-tea-green-mist text-tea-green-ink underline decoration-2 underline-offset-4"
                    : "text-tea-text-muted hover:text-tea-green-ink hover:bg-tea-green-mist"
                }`}
                onClick={() => setIsMenuOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            {/* AI 茶葉顧問 */}
            <button
              className={`${MOBILE_MENU_ITEM} gap-2 w-full text-tea-text-muted hover:text-tea-green-ink hover:bg-tea-green-mist`}
              onClick={() => {
                setIsMenuOpen(false);
                window.dispatchEvent(new Event("open-chat-widget"));
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
                <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
              </svg>
              {t("nav.chatAssistant")}
            </button>
            <div className="border-t border-tea-green-pale pt-2 mt-2">
              {user ? (
                <>
                  <Link
                    href={lp("/account")}
                    className={`${MOBILE_MENU_ITEM} text-tea-text-muted hover:text-tea-green-ink hover:bg-tea-green-mist`}
                    onClick={() => setIsMenuOpen(false)}
                  >
                    {t("user.memberCenter", { name: displayName })}
                  </Link>
                  <button
                    onClick={() => { handleLogout(); setIsMenuOpen(false); }}
                    className={`${MOBILE_MENU_ITEM} w-full text-left text-rose-400 hover:bg-rose-50`}
                  >
                    {t("user.logout")}
                  </button>
                </>
              ) : (
                <Link
                  href={lp("/auth/login")}
                  className={`${MOBILE_MENU_ITEM} text-tea-text-muted hover:text-tea-green-ink hover:bg-tea-green-mist`}
                  onClick={() => setIsMenuOpen(false)}
                >
                  {t("user.loginRegister")}
                </Link>
              )}
              <div className="py-2 px-2">
                <LanguageSwitcher size="large" />
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
