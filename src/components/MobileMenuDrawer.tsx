"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/**
 * 手機選單的右側抽屜（2026-12-19 業主選 A 方案）。
 *
 * 原本的選單直接塞在頁首裡往下展開，頁首又是 sticky，打開後幾乎蓋滿整個畫面，
 * 而且只能按同一顆 ✕ 才關得掉——客群有不少中老年人，打開後不知道怎麼回到頁面。
 *
 * 現在的做法：
 * - 從右邊滑出（☰ 在右上角，從手指按的那一側出來），寬 4/5、最多 320px，
 *   左邊露出變暗的頁面，讓人知道「頁面還在」
 * - 關掉的方法：點暗處、按頂端寫著「關閉」的按鈕、按 Esc、換頁（Header 那邊處理）、
 *   視窗放大到桌機寬
 * - 開著時鎖住背景捲動：抽屜和頁面各自捲會讓人更混亂，點一下暗處就能回去捲
 * - 開著時 Tab 只在抽屜裡循環，關掉後焦點回到 ☰
 *
 * 用 portal 掛到 body，不放在 <header> 裡：header 是 sticky＋z-50，自成一層，
 * 裡面的東西 z-index 再高也蓋不過頁面上其他 z-50 的浮動元件（右下角的 AI 茶葉顧問按鈕），
 * 會變成抽屜上浮著一顆按鈕。
 *
 * 一直掛在 DOM 上、用 translate 加 invisible 切換，是為了有滑入滑出的動畫；
 * invisible 讓關著時裡面的連結不會被 Tab 或螢幕閱讀器讀到。
 * visibility 只在「關」的時候跟著動畫延後消失；「開」的時候要立刻 visible——
 * 若開的時候也做 visibility 過渡，第一格還是 hidden，effect 裡把焦點移到「關閉」會失敗
 * （12-19 實機量到焦點留在 ☰ 上）。
 * 動畫時間用 duration-base，系統開「減少動態效果」時 globals.css 會把它壓成 1ms。
 */
export interface MobileMenuDrawerProps {
  open: boolean;
  onClose: () => void;
  /** 抽屜頂端的標題，也是 dialog 的名稱 */
  title: string;
  /** 關閉按鈕上的字 */
  closeLabel: string;
  /** 關掉後要把焦點還給誰（☰ 按鈕） */
  returnFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

export const MOBILE_MENU_ID = "mobile-menu";

/** 抽屜寬度：手機寬 375px 時約 300px，左邊留約 75px 的暗色頁面 */
export const DRAWER_WIDTH = "w-4/5 max-w-xs";

// 伺服器算繪時沒有 document，portal 要等到瀏覽器端才掛。
// 用 useSyncExternalStore 而不是 useEffect＋setState：後者會被 lint 擋（effect 裡同步 setState）
const noopSubscribe = () => () => {};
function useIsClient() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function MobileMenuDrawer({
  open,
  onClose,
  title,
  closeLabel,
  returnFocusRef,
  children,
}: MobileMenuDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // effect 裡要呼叫最新的 onClose，但不能因為 onClose 每次 render 都是新函式就重掛監聽
  const onCloseRef = useRef(onClose);
  const isClient = useIsClient();
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const body = document.body;
    const prevOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    // 旋轉手機或放大視窗到桌機寬（lg，1024px）時，抽屜被 lg:hidden 藏起來，
    // 但背景捲動還鎖著——不關掉的話整頁會捲不動
    const desktop = window.matchMedia("(min-width: 1024px)");
    function onDesktop(e: MediaQueryListEvent) {
      if (e.matches) onCloseRef.current();
    }

    document.addEventListener("keydown", onKeyDown);
    desktop.addEventListener("change", onDesktop);
    const returnTo = returnFocusRef?.current;
    const panel = panelRef.current;
    return () => {
      body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
      desktop.removeEventListener("change", onDesktop);
      // 焦點還在抽屜裡（或掉到 body）才還給 ☰。點「AI 茶葉顧問」時聊天視窗已經接手焦點，
      // 這時搶回來會讓鍵盤和螢幕閱讀器的使用者找不到剛打開的聊天框
      const active = document.activeElement;
      if (!active || active === document.body || panel?.contains(active)) {
        returnTo?.focus({ preventScroll: true });
      }
    };
  }, [open, returnFocusRef]);

  if (!isClient) return null;

  return createPortal(
    <div className="lg:hidden">
      {/* 暗背景：點了就關。不放進無障礙樹，關閉的正式入口是下面那顆按鈕 */}
      <div
        aria-hidden="true"
        data-testid="mobile-menu-backdrop"
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-tea-text/40 duration-base ease-standard ${
          open ? "opacity-100 visible transition-opacity" : "opacity-0 invisible transition-[opacity,visibility]"
        }`}
      />
      <div
        ref={panelRef}
        id={MOBILE_MENU_ID}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fixed inset-y-0 right-0 z-[60] ${DRAWER_WIDTH} flex flex-col bg-tea-cream shadow-raised duration-base ease-standard ${
          open ? "translate-x-0 visible transition-transform" : "translate-x-full invisible transition-[transform,visibility]"
        }`}
      >
        <div className="flex items-center justify-between h-16 px-4 border-b border-tea-green-pale">
          <span className="text-body-lg font-medium text-tea-text">{title}</span>
          {/* 寫著「關閉」的按鈕：只有 ✕ 圖示的話，不熟悉的人不一定知道它是關閉 */}
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-control border border-tea-green text-body text-tea-text hover:bg-tea-green-mist transition-colors duration-base ease-standard"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
            {closeLabel}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 space-y-1">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
