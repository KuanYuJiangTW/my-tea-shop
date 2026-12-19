"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useLocale, useTranslations } from "next-intl";
import { ORDER_CANCELLED_CODE, PAID_AFTER_CANCEL_CODE } from "@/lib/order-payment-state";

/**
 * 付款等待畫面。用在兩個地方：PayPal capture 期間，以及 `<Suspense>` 的 fallback。
 *
 * **文案的重點不是「請稍候」而是「不要再付一次」。** PayPal 的流程是客人在 PayPal
 * 那邊已經授權完成、我們這邊才呼叫 capture 收款——這段空窗如果只寫「處理中」，
 * 使用者最常見的反應是回上一頁重送，那會變成重複扣款。防呆的成本只是一行字。
 *
 * 關於 `<Suspense>` 的 fallback：原本是空的。實測確認金流轉跳回來走的是整頁 SSR，
 * `useSearchParams` 不會 suspend，所以**這不是白畫面的成因**（原先的推測是錯的）。
 * 仍然補上 fallback，是因為 client-side 導覽到本頁時會用到，且空 fallback
 * 在付款結果頁是不該有的預設值。
 */
function VerifyingPayment({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="min-h-screen bg-tea-cream-light flex items-center justify-center px-4">
      <div className="text-center max-w-md" role="status" aria-live="polite">
        <div className="w-20 h-20 bg-tea-green-mist rounded-pill flex items-center justify-center mx-auto mb-6">
          {/* animate-spin 在 prefers-reduced-motion 下會被 globals.css 壓成 1ms */}
          <svg className="animate-spin stroke-tea-green" width="36" height="36" viewBox="0 0 24 24" fill="none" strokeWidth="2">
            <circle cx="12" cy="12" r="10" strokeOpacity="0.25" /><path d="M12 2a10 10 0 0110 10" />
          </svg>
        </div>
        <h2 className="font-serif text-2xl font-normal text-tea-text mb-3 tracking-display">{title}</h2>
        <p className="text-body text-tea-text-muted">{hint}</p>
      </div>
    </div>
  );
}

function ResultContent() {
  const params      = useSearchParams();
  const stripeParam = params.get("stripe");
  const paypalParam = params.get("paypal");
  const isStripe    = stripeParam === "success" || stripeParam === "cancel";
  const isPaypal    = paypalParam === "success" || paypalParam === "cancel";
  const paypalToken = params.get("token"); // PayPal appends this on success
  const paypalOrderId = params.get("orderId"); // DB order ID on cancel
  const isIntlOrder   = params.get("intl") === "1";
  const success     = isStripe
    ? stripeParam === "success"
    : isPaypal
      ? false // PayPal success needs capture first
      : params.get("RtnCode") === "1";
  const { user }    = useAuth();
  const locale      = useLocale();
  const t           = useTranslations("orderResult");
  const lp = (path: string) => locale === "en" ? `/en${path}` : path;
  const tradeNo     = (!isStripe && !isPaypal) ? params.get("MerchantTradeNo") : null;
  const rtnMsg      = (!isStripe && !isPaypal) ? params.get("RtnMsg") : null;
  const isBooking   = tradeNo?.startsWith("B") ?? false;
  const { clearCart } = useCart();
  const clearedRef = useRef(false);

  // PayPal capture states
  const [paypalCapturing, setPaypalCapturing] = useState(false);
  const [paypalSuccess, setPaypalSuccess] = useState(false);
  const [paypalError, setPaypalError] = useState("");
  // capture 被拒的原因是「訂單已取消」時，失敗畫面改說清楚，不叫客人重試或取消
  const [paypalErrorCode, setPaypalErrorCode] = useState<string | null>(null);
  const [paypalRetrying, setPaypalRetrying] = useState(false);
  const [paypalCancelling, setPaypalCancelling] = useState(false);
  const paypalCaptureRef = useRef(false);

  // Clear cart on successful payment (safety net for Stripe redirect)
  useEffect(() => {
    if ((success || paypalSuccess) && !isBooking && !clearedRef.current) {
      clearedRef.current = true;
      clearCart();
      try { localStorage.removeItem("wujuetea_cart"); } catch {}
    }
  }, [success, paypalSuccess, isBooking, clearCart]);

  // PayPal: capture on success return
  useEffect(() => {
    if (paypalParam !== "success" || !paypalToken || paypalCaptureRef.current) return;
    paypalCaptureRef.current = true;
    setPaypalCapturing(true);

    fetch("/api/paypal/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paypalOrderId: paypalToken }),
    })
      .then(async (res) => {
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          if (json.code === ORDER_CANCELLED_CODE || json.code === PAID_AFTER_CANCEL_CODE) {
            setPaypalErrorCode(json.code);
          }
          throw new Error(json.error ?? "Capture failed");
        }
        setPaypalSuccess(true);
      })
      .catch((err) => {
        setPaypalError(err instanceof Error ? err.message : "Capture failed");
      })
      .finally(() => setPaypalCapturing(false));
  }, [paypalParam, paypalToken]);

  async function handlePaypalRetry() {
    if (!paypalOrderId) return;
    setPaypalRetrying(true);
    try {
      const res = await fetch("/api/paypal/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: paypalOrderId, locale }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? "Retry failed");
      }
      const { url } = await res.json();
      if (url) window.location.href = url;
    } catch (err) {
      setPaypalError(err instanceof Error ? err.message : "Retry failed");
      setPaypalRetrying(false);
    }
  }

  async function handlePaypalCancelOrder() {
    if (!paypalOrderId) return;
    setPaypalCancelling(true);
    try {
      const res = await fetch(`/api/orders/${paypalOrderId}/cancel`, { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? "Cancel failed");
      }
      window.location.href = lp("/");
    } catch (err) {
      setPaypalError(err instanceof Error ? err.message : "Cancel failed");
      setPaypalCancelling(false);
    }
  }

  // Determine actual success state
  const isSuccess = success || paypalSuccess;

  // PayPal capturing loading state（與 Suspense fallback 同一個畫面，不要維護兩份）
  if (paypalCapturing) {
    return <VerifyingPayment title={t("verifyingPayment")} hint={t("verifyingPaymentHint")} />;
  }

  // PayPal cancel page
  if (paypalParam === "cancel" && !paypalSuccess) {
    return (
      <div className="min-h-screen bg-tea-cream-light flex items-center justify-center px-4">
        <div className="text-center max-w-md">
          <div className="w-20 h-20 bg-amber-50 rounded-pill flex items-center justify-center mx-auto mb-6">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <h2 className="font-serif text-3xl font-normal text-tea-text mb-3 tracking-display">{t("paypalCancelTitle")}</h2>
          <p className="text-body text-tea-text-muted mb-2">{t("paypalCancelDesc")}</p>
          <p className="text-body text-amber-600 mb-8 bg-amber-50 rounded-control p-3">{t("paypalCancelPointsHint")}</p>
          {paypalError && <p className="text-red-400 text-label mb-3">{paypalError}</p>}
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            {paypalOrderId && (
              <>
                <button onClick={handlePaypalRetry} disabled={paypalRetrying || paypalCancelling}
                  className="bg-tea-text hover:bg-tea-text-deep disabled:opacity-60 text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
                  {paypalRetrying ? t("paypalProcessing") : t("paypalRetry")}
                </button>
                <button onClick={handlePaypalCancelOrder} disabled={paypalRetrying || paypalCancelling}
                  className="border border-red-300 text-red-500 hover:bg-red-50 disabled:opacity-60 px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
                  {paypalCancelling ? t("paypalProcessing") : t("paypalCancelOrder")}
                </button>
              </>
            )}
            <Link href={lp("/")}
              className="border border-tea-green text-tea-green-ink hover:bg-tea-green-dark hover:text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
              {t("backHome")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // PayPal capture failed
  if (paypalError && !paypalSuccess) {
    const failTitle =
      paypalErrorCode === ORDER_CANCELLED_CODE   ? t("paypalOrderCancelledTitle")
      : paypalErrorCode === PAID_AFTER_CANCEL_CODE ? t("paypalPaidAfterCancelTitle")
      : t("paypalCaptureFailed");
    const failDesc =
      paypalErrorCode === ORDER_CANCELLED_CODE   ? t("paypalOrderCancelledDesc")
      : paypalErrorCode === PAID_AFTER_CANCEL_CODE ? t("paypalPaidAfterCancelDesc")
      : t("paypalCaptureFailedDesc");
    return (
      <div className="min-h-screen bg-tea-cream-light flex items-center justify-center px-4">
        <div className="text-center max-w-md">
          <div className="w-20 h-20 bg-red-50 rounded-pill flex items-center justify-center mx-auto mb-6">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </div>
          <h2 className="font-serif text-3xl font-normal text-tea-text mb-3 tracking-display">{failTitle}</h2>
          <p className="text-body text-tea-text-muted mb-2">{failDesc}</p>
          {/* 已知原因時不再秀伺服器的英文錯誤字串 */}
          {paypalErrorCode
            ? <div className="mb-6" />
            : <p className="text-red-400 text-label mb-6">{paypalError}</p>}
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href={lp("/")}
              className="bg-tea-text hover:bg-tea-text-deep text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
              {t("backHome")}
            </Link>
            <Link href={lp("/contact")}
              className="border border-tea-green text-tea-green-ink hover:bg-tea-green-dark hover:text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
              {t("paypalContactSupport")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-tea-cream-light flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        {isSuccess ? (
          <>
            <div className="w-20 h-20 bg-tea-green-mist rounded-pill flex items-center justify-center mx-auto mb-6">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none"
                className="stroke-tea-green" strokeWidth="2" strokeLinecap="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>

            {isBooking ? (
              <>
                <h2 className="font-serif text-3xl font-normal text-tea-text mb-3 tracking-display">{t("bookingSuccess")}</h2>
                <p className="text-body text-tea-text-muted mb-2">{t("bookingSuccessDesc")}</p>
                {tradeNo && (
                  <p className="text-caption text-tea-text-muted mb-2">
                    {t("bookingRef")}<span className="font-mono font-medium">{tradeNo}</span>
                  </p>
                )}
                {user?.email ? (
                  <p className="text-tea-text-muted text-label mb-4">{t("emailSentBooking", { email: user.email })}</p>
                ) : (
                  <p className="text-label text-amber-600 mb-4">
                    {t("noEmailBookingPrefix")}{" "}
                    <Link href={lp("/account")} className="underline font-medium">{t("accountCenter")}</Link>
                    {" "}{t("noEmailBookingSuffix")}
                  </p>
                )}
                {/* 下一步是預約成功後最重要的資訊，用 body 級距而不是 14px 附註 */}
                <div className="bg-[#F0F6F1] rounded-card px-6 py-4 text-left mb-10">
                  <p className="text-label font-semibold text-tea-text mb-2">{t("nextSteps")}</p>
                  <ul className="space-y-1.5 text-body text-tea-text-muted">
                    <li className="flex items-start gap-2">
                      <span className="text-tea-green-ink mt-0.5">①</span>
                      {t("nextStep1")}
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-tea-green-ink mt-0.5">②</span>
                      {t("nextStep2")}
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-tea-green-ink mt-0.5">③</span>
                      {t("nextStep3")}
                    </li>
                  </ul>
                </div>
              </>
            ) : (
              <>
                <h2 className="font-serif text-3xl font-normal text-tea-text mb-3 tracking-display">{t("orderSuccess")}</h2>
                <p className="text-body text-tea-text-muted mb-2">{t("orderSuccessDesc")}</p>
                {tradeNo && (
                  <p className="text-caption text-tea-text-muted mb-2">
                    {t("orderRef")}<span className="font-mono font-medium">{tradeNo}</span>
                  </p>
                )}
                {user?.email ? (
                  <p className="text-tea-text-muted text-label mb-4">{t("emailSentOrder", { email: user.email })}</p>
                ) : (
                  <p className="text-label text-amber-600 mb-4">
                    {t("noEmailOrderPrefix")}{" "}
                    <Link href={lp("/account")} className="underline font-medium">{t("accountCenter")}</Link>
                    {" "}{t("noEmailOrderSuffix")}
                  </p>
                )}
                {/* 國際訂單須知含關稅與不可退貨條款，是交易條件——依原則 2 用 body 級距 */}
                {isIntlOrder && (
                  <div className="bg-amber-50 rounded-card px-6 py-4 text-left mb-10">
                    <p className="text-label font-semibold text-amber-800 mb-2">{t("intlNoticeTitle")}</p>
                    <ul className="space-y-1.5 text-body text-amber-700">
                      <li className="flex items-start gap-2"><span className="text-amber-500 mt-0.5">•</span>{t("intlNoticeDays")}</li>
                      <li className="flex items-start gap-2"><span className="text-amber-500 mt-0.5">•</span>{t("intlNoticeDuty")}</li>
                      <li className="flex items-start gap-2"><span className="text-amber-500 mt-0.5">•</span>{t("intlNoticeNoReturn")}</li>
                    </ul>
                  </div>
                )}
                {!isIntlOrder && <div className="mb-10" />}
              </>
            )}
          </>
        ) : (
          <>
            <div className="w-20 h-20 bg-red-50 rounded-pill flex items-center justify-center mx-auto mb-6">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none"
                stroke="#f87171" strokeWidth="2" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </div>
            <h2 className="font-serif text-3xl font-normal text-tea-text mb-3 tracking-display">{t("paymentFailed")}</h2>
            <p className="text-body text-tea-text-muted mb-10">{rtnMsg || t("paymentFailedDefault")}</p>
          </>
        )}

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          {isBooking && isSuccess ? (
            <>
              <Link href={lp("/account?tab=bookings")}
                className="bg-tea-text hover:bg-tea-text-deep text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
                {t("viewBookings")}
              </Link>
              <Link href={lp("/experiences")}
                className="border border-tea-green text-tea-green-ink hover:bg-tea-green-dark hover:text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
                {t("browseExperiences")}
              </Link>
            </>
          ) : (
            <>
              <Link href={lp("/")}
                className="bg-tea-text hover:bg-tea-text-deep text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
                {t("backHome")}
              </Link>
              {!isSuccess && (
                <Link href={lp("/cart")}
                  className="border border-tea-green text-tea-green-ink hover:bg-tea-green-dark hover:text-white px-8 py-3.5 rounded-pill font-medium transition-colors duration-base ease-standard">
                  {t("backToCart")}
                </Link>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ResultClient() {
  const t = useTranslations("orderResult");
  return (
    <Suspense fallback={<VerifyingPayment title={t("verifyingPayment")} hint={t("verifyingPaymentHint")} />}>
      <ResultContent />
    </Suspense>
  );
}
