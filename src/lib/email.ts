import { Resend } from "resend";

let _resend: Resend | null = null;
function getResend(): Resend {
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

const FROM    = process.env.RESEND_FROM_EMAIL ?? "霧抉茶 <noreply@taiwantea.store>";
const ADMIN   = process.env.ADMIN_EMAIL       ?? "qdbzdt2846@gmail.com";

// ─── 共用型別 ─────────────────────────────────────────────────────────────────

export interface ShippingEmailData {
  orderId:       string;
  customerName:  string;
  customerEmail: string;
  shippingAddress: EmailOrderData["shippingAddress"];
  items:         EmailOrderData["items"];
  totalAmount:   number;
  trackingNote?: string;
}

export interface EmailOrderData {
  orderId:       string;
  customerName:  string;
  customerEmail: string;
  paymentMethod: "online" | "cod" | "paypal";
  shippingAddress: {
    type:       "home" | "cvs" | "international";
    city?:      string;
    address?:   string;
    company?:   string;
    storeName?: string;
    country?:      string;
    countryName?:  string;
    state?:        string;
    addressLine1?: string;
    addressLine2?: string;
    postalCode?:   string;
  };
  items: {
    name:      string;
    quantity:  number;
    unitPrice: number;
    subtotal:  number;
  }[];
  shippingFee:  number;
  totalAmount:  number;
  note?:        string;
}

// ─── 入口：同時寄兩封 ────────────────────────────────────────────────────────

export async function sendOrderEmails(data: EmailOrderData) {
  await Promise.allSettled([
    sendCustomerEmail(data),
    sendAdminEmail(data),
  ]);
}

// ─── 輔助 ─────────────────────────────────────────────────────────────────────

const shortId = (id: string) => id.replace(/-/g, "").slice(0, 10).toUpperCase();

/** 防止用戶輸入內容在 HTML email 中造成 HTML injection */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function formatShipping(addr: EmailOrderData["shippingAddress"]): string {
  if (addr.type === "international") {
    const parts = [
      addr.addressLine1,
      addr.addressLine2,
      addr.city,
      addr.state,
      addr.postalCode,
      addr.countryName ?? addr.country,
    ].filter(Boolean).map(s => escapeHtml(s!));
    return `國際配送｜${parts.join(", ")}`;
  }
  if (addr.type === "home") {
    return `宅配到府｜${escapeHtml(addr.city ?? "")} ${escapeHtml(addr.address ?? "")}`;
  }
  const companyName: Record<string, string> = {
    seven: "7-ELEVEN", family: "全家", hilife: "萊爾富", ok: "OK 超商",
  };
  const company   = companyName[addr.company ?? ""] ?? escapeHtml(addr.company ?? "");
  const storeName = escapeHtml(addr.storeName ?? "");
  return `超商店到店｜${company} ${storeName}`;
}

function formatPayment(method: "online" | "cod" | "paypal"): string {
  if (method === "paypal") return "PayPal 國際付款";
  return method === "online" ? "線上付款（綠界）" : "貨到付款";
}

function itemRows(items: EmailOrderData["items"]): string {
  return items.map(i => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;">${i.name}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;text-align:center;">${i.quantity}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;text-align:right;">NT$${i.unitPrice.toLocaleString()}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;text-align:right;font-weight:600;">NT$${i.subtotal.toLocaleString()}</td>
    </tr>`).join("");
}

// ─── 聯絡表單通知信 ────────────────────────────────────────────────────────────

const subjectLabel: Record<string, string> = {
  product:   "產品詢問",
  order:     "訂單問題",
  wholesale: "批量採購",
  visit:     "茶園參訪",
  other:     "其他",
};

export async function sendContactEmail(data: {
  name: string;
  email: string;
  subject: string;
  message: string;
}) {
  const label = subjectLabel[data.subject] ?? escapeHtml(data.subject);
  const safeName    = escapeHtml(data.name);
  const safeEmail   = escapeHtml(data.email);
  const safeMessage = escapeHtml(data.message);
  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#7D9B84;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">📬 新聯絡訊息</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 20px;font-size:18px;color:#3D4A42;">您收到一則新訊息</h2>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:24px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;width:80px;">姓名</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;">${safeName}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">Email</td>
              <td style="color:#3D4A42;font-size:13px;">${safeEmail}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">主旨</td>
              <td style="color:#3D4A42;font-size:13px;">${label}</td>
            </tr>
          </table>
          <h3 style="margin:0 0 10px;font-size:13px;color:#7D9B84;font-weight:700;letter-spacing:1px;">訊息內容</h3>
          <div style="background:#F5F0E8;border-radius:10px;padding:20px;font-size:14px;color:#3D4A42;line-height:1.8;white-space:pre-wrap;">${safeMessage}</div>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">直接回覆此郵件即可回覆給 ${safeName}</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:     FROM,
    to:       ADMIN,
    replyTo:  data.email,
    subject:  `【聯絡我們】${label}｜${safeName}`,
    html,
  });
}

// ─── 風土數位報價頁：諮詢表單通知信 ──────────────────────────────────────────

const referralSourceLabel: Record<string, string> = {
  site:     "逛霧抉茶看到的",
  referral: "朋友介紹",
  search:   "搜尋找到",
  social:   "社群看到",
  other:    "其他",
};

const painPointLabel: Record<string, string> = {
  noWebsite:    "還沒有網站",
  oldWebsite:   "網站太舊想重做",
  onlineOrders: "想開始收線上訂單",
  booking:      "想要線上預約功能",
  seo:          "想被 Google 和 AI 搜到",
  other:        "其他",
};

const budgetRangeLabel: Record<string, string> = {
  under50k:   "5 萬內",
  "50to150k": "5–15 萬",
  "150to300k": "15–30 萬",
  over300k:   "30 萬以上",
  undecided:  "還不確定",
};

const timelineLabel: Record<string, string> = {
  within1m:   "1 個月內",
  within3m:   "3 個月內",
  evaluating: "還在評估",
};

export interface WebInquiryEmailData {
  referralSource: string;
  industryBrand:  string;
  painPoints:     string[];
  budgetRange:    string;
  timeline:       string;
  contactName:    string;
  contactLine?:   string;
  contactEmail?:  string;
  contactTime?:   string;
  locale:         string;
}

export async function sendWebInquiryEmail(data: WebInquiryEmailData) {
  const safeName         = escapeHtml(data.contactName);
  const safeIndustry     = escapeHtml(data.industryBrand);
  const safeLine         = data.contactLine  ? escapeHtml(data.contactLine)  : undefined;
  const safeEmail        = data.contactEmail ? escapeHtml(data.contactEmail) : undefined;
  const safeContactTime  = data.contactTime  ? escapeHtml(data.contactTime)  : undefined;
  const referralLabel    = referralSourceLabel[data.referralSource] ?? escapeHtml(data.referralSource);
  const budgetLabel      = budgetRangeLabel[data.budgetRange] ?? escapeHtml(data.budgetRange);
  const timelineLabelStr = timelineLabel[data.timeline] ?? escapeHtml(data.timeline);
  const painPointsLabel  = data.painPoints.length > 0
    ? data.painPoints.map(p => painPointLabel[p] ?? escapeHtml(p)).join("、")
    : "（未填）";

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#7D9B84;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">🌱 風土數位新諮詢</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">/web-design 報價頁</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 20px;font-size:18px;color:#3D4A42;">有新的接案諮詢</h2>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:24px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;width:100px;">認識管道</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;">${referralLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">產業／品牌</td>
              <td style="color:#3D4A42;font-size:13px;">${safeIndustry}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">預算區間</td>
              <td style="color:#3D4A42;font-size:13px;">${budgetLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">上線時程</td>
              <td style="color:#3D4A42;font-size:13px;">${timelineLabelStr}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">姓名</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;">${safeName}</td>
            </tr>
            ${safeLine ? `<tr><td style="color:#6B7B6E;font-size:13px;padding:5px 0;">LINE</td><td style="color:#3D4A42;font-size:13px;">${safeLine}</td></tr>` : ""}
            ${safeEmail ? `<tr><td style="color:#6B7B6E;font-size:13px;padding:5px 0;">Email</td><td style="color:#3D4A42;font-size:13px;">${safeEmail}</td></tr>` : ""}
            ${safeContactTime ? `<tr><td style="color:#6B7B6E;font-size:13px;padding:5px 0;">方便時段</td><td style="color:#3D4A42;font-size:13px;">${safeContactTime}</td></tr>` : ""}
          </table>
          <h3 style="margin:0 0 10px;font-size:13px;color:#7D9B84;font-weight:700;letter-spacing:1px;">想解決的痛點</h3>
          <div style="background:#F5F0E8;border-radius:10px;padding:20px;font-size:14px;color:#3D4A42;line-height:1.8;">${painPointsLabel}</div>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">請至 Supabase 後台 web_inquiries 資料表查看完整紀錄</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【風土數位】新諮詢｜${safeName}（${safeIndustry}）`,
    html,
  });
}

// ─── 出貨通知信 ───────────────────────────────────────────────────────────────

export async function sendShippingEmail(data: ShippingEmailData) {
  const safeCustomerName  = escapeHtml(data.customerName);
  const safeTrackingNote  = data.trackingNote ? escapeHtml(data.trackingNote) : undefined;
  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <!-- Header -->
        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <!-- Body -->
        <tr><td style="background:#ffffff;padding:40px;">

          <div style="display:inline-block;background:#EBF3EE;color:#5C7A67;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">已出貨</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">您的茶葉已出發囉！</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeCustomerName}，您的訂單已完成出貨，請注意簽收。</p>

          <!-- 訂單資訊 -->
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">訂單編號</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:700;text-align:right;font-family:monospace;">#${shortId(data.orderId)}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">配送方式</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${formatShipping(data.shippingAddress)}</td>
            </tr>
            ${safeTrackingNote ? `<tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">備註</td>
              <td style="color:#7D9B84;font-size:13px;font-weight:600;text-align:right;">${safeTrackingNote}</td>
            </tr>` : ""}
          </table>

          <!-- 品項明細 -->
          <h3 style="margin:0 0 12px;font-size:14px;color:#3D4A42;font-weight:700;">購買品項</h3>
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr style="border-bottom:2px solid #e8e2d8;">
              <th style="padding:8px 0;text-align:left;color:#6B7B6E;font-size:12px;font-weight:600;">品項</th>
              <th style="padding:8px 0;text-align:center;color:#6B7B6E;font-size:12px;font-weight:600;">數量</th>
              <th style="padding:8px 0;text-align:right;color:#6B7B6E;font-size:12px;font-weight:600;">小計</th>
            </tr>
            ${data.items.map(i => `
            <tr>
              <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;">${i.name}</td>
              <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;text-align:center;">${i.quantity}</td>
              <td style="padding:10px 0;border-bottom:1px solid #e8e2d8;color:#3D4A42;text-align:right;font-weight:600;">NT$${i.subtotal.toLocaleString()}</td>
            </tr>`).join("")}
          </table>

          <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;">
            <tr style="border-top:2px solid #3D4A42;">
              <td style="color:#3D4A42;font-size:16px;font-weight:700;padding:12px 0 0;">總金額</td>
              <td style="color:#7D9B84;font-size:18px;font-weight:700;text-align:right;padding-top:12px;">NT$${data.totalAmount.toLocaleString()}</td>
            </tr>
          </table>

          <div style="margin-top:32px;padding:20px;background:#F0F6F1;border-radius:10px;border-left:3px solid #7D9B84;">
            <p style="margin:0 0 6px;font-size:13px;color:#3D4A42;font-weight:600;">收貨注意事項</p>
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">宅配預計 1–3 個工作天送達；超商到店後請於 3 天內取件。如有任何問題，歡迎來電或傳訊息給我們。</p>
          </div>

        </td></tr>

        <!-- Footer -->
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.customerEmail,
    subject: `【霧抉茶】您的訂單已出貨 #${shortId(data.orderId)}`,
    html,
  });
}

// ─── 顧客確認信 ───────────────────────────────────────────────────────────────

async function sendCustomerEmail(data: EmailOrderData) {
  const safeNote = data.note ? escapeHtml(data.note) : undefined;
  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <!-- Header -->
        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <!-- Body -->
        <tr><td style="background:#ffffff;padding:40px;">

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">感謝您的訂購！</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">您的訂單已成立，我們將盡快為您備貨。</p>

          <!-- 訂單資訊 -->
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">訂單編號</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:700;text-align:right;font-family:monospace;">#${shortId(data.orderId)}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">付款方式</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${formatPayment(data.paymentMethod)}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">配送方式</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${formatShipping(data.shippingAddress)}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">預計出貨</td>
              <td style="color:#7D9B84;font-size:13px;font-weight:600;text-align:right;">3–5 個工作天</td>
            </tr>
          </table>

          <!-- 品項明細 -->
          <h3 style="margin:0 0 12px;font-size:14px;color:#3D4A42;font-weight:700;">購買品項</h3>
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr style="border-bottom:2px solid #e8e2d8;">
              <th style="padding:8px 0;text-align:left;color:#6B7B6E;font-size:12px;font-weight:600;">品項</th>
              <th style="padding:8px 0;text-align:center;color:#6B7B6E;font-size:12px;font-weight:600;">數量</th>
              <th style="padding:8px 0;text-align:right;color:#6B7B6E;font-size:12px;font-weight:600;">單價</th>
              <th style="padding:8px 0;text-align:right;color:#6B7B6E;font-size:12px;font-weight:600;">小計</th>
            </tr>
            ${itemRows(data.items)}
          </table>

          <!-- 金額合計 -->
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;">商品金額</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">NT$${(data.totalAmount - data.shippingFee).toLocaleString()}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;">運費</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${data.shippingFee === 0 ? "免費" : `NT$${data.shippingFee.toLocaleString()}`}</td>
            </tr>
            <tr style="border-top:2px solid #3D4A42;margin-top:8px;">
              <td style="color:#3D4A42;font-size:16px;font-weight:700;padding:12px 0 0;">總金額</td>
              <td style="color:#7D9B84;font-size:18px;font-weight:700;text-align:right;padding-top:12px;">NT$${data.totalAmount.toLocaleString()}</td>
            </tr>
          </table>

          ${safeNote ? `<div style="margin-top:24px;padding:14px;background:#F5F0E8;border-radius:8px;font-size:13px;color:#6B7B6E;">備註：${safeNote}</div>` : ""}

          <!-- 說明 -->
          <div style="margin-top:32px;padding:20px;background:#F0F6F1;border-radius:10px;border-left:3px solid #7D9B84;">
            <p style="margin:0 0 6px;font-size:13px;color:#3D4A42;font-weight:600;">出貨通知</p>
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">商品出貨後，我們會以簡訊或電話通知您取貨資訊。如有任何問題，歡迎來電或傳訊息給我們。</p>
          </div>

        </td></tr>

        <!-- Footer -->
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.customerEmail,
    subject: `【霧抉茶】訂單確認 #${shortId(data.orderId)}`,
    html,
  });
}

// ─── 商家通知信 ───────────────────────────────────────────────────────────────

async function sendAdminEmail(data: EmailOrderData) {
  const safeCustomerName  = escapeHtml(data.customerName);
  const safeCustomerEmail = escapeHtml(data.customerEmail);
  const safeNote          = data.note ? escapeHtml(data.note) : undefined;
  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <!-- Header -->
        <tr><td style="background:#7D9B84;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">🍃 新訂單通知</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>

        <!-- Body -->
        <tr><td style="background:#ffffff;padding:40px;">

          <h2 style="margin:0 0 20px;font-size:18px;color:#3D4A42;">有新訂單進來了！</h2>

          <!-- 顧客資訊 -->
          <h3 style="margin:0 0 10px;font-size:13px;color:#7D9B84;font-weight:700;text-transform:uppercase;letter-spacing:1px;">顧客資訊</h3>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:24px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;width:90px;">訂單編號</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:700;font-family:monospace;">#${shortId(data.orderId)}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;">姓名</td>
              <td style="color:#3D4A42;font-size:13px;">${safeCustomerName}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;">Email</td>
              <td style="color:#3D4A42;font-size:13px;">${safeCustomerEmail}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;">付款</td>
              <td style="color:#3D4A42;font-size:13px;">${formatPayment(data.paymentMethod)}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:4px 0;">配送</td>
              <td style="color:#3D4A42;font-size:13px;">${formatShipping(data.shippingAddress)}</td>
            </tr>
            ${safeNote ? `<tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">備註</td><td style="color:#e07b39;font-size:13px;font-weight:600;">${safeNote}</td></tr>` : ""}
          </table>

          <!-- 品項 -->
          <h3 style="margin:0 0 10px;font-size:13px;color:#7D9B84;font-weight:700;text-transform:uppercase;letter-spacing:1px;">購買品項</h3>
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
            <tr style="border-bottom:2px solid #e8e2d8;">
              <th style="padding:8px 0;text-align:left;color:#6B7B6E;font-size:12px;">品項</th>
              <th style="padding:8px 0;text-align:center;color:#6B7B6E;font-size:12px;">數量</th>
              <th style="padding:8px 0;text-align:right;color:#6B7B6E;font-size:12px;">單價</th>
              <th style="padding:8px 0;text-align:right;color:#6B7B6E;font-size:12px;">小計</th>
            </tr>
            ${itemRows(data.items)}
          </table>

          <!-- 金額 -->
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:3px 0;">運費</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${data.shippingFee === 0 ? "免費" : `NT$${data.shippingFee.toLocaleString()}`}</td>
            </tr>
            <tr>
              <td style="color:#3D4A42;font-size:16px;font-weight:700;padding:10px 0 0;">應收總金額</td>
              <td style="color:#7D9B84;font-size:20px;font-weight:700;text-align:right;padding-top:10px;">NT$${data.totalAmount.toLocaleString()}</td>
            </tr>
          </table>

        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">請至 Supabase 後台查看完整訂單詳情</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【新訂單】${data.customerName} 的訂單 #${shortId(data.orderId)}｜NT$${data.totalAmount.toLocaleString()}`,
    html,
  });
}

// ─── 體驗預約確認信 ────────────────────────────────────────────────────────────

export interface BookingEmailData {
  bookingId:        string;
  bookerName:       string;
  bookerEmail:      string;
  experienceName:   string;
  sessionDate:      string;   // "2026-05-10"
  startTime:        string;   // "10:00:00"
  participantCount: number;
  totalPrice:       number;
  participantsFillUrl: string; // 補填參加者資料連結
}

export async function sendBookingEmails(data: BookingEmailData) {
  await Promise.allSettled([
    sendBookingCustomerEmail(data),
    sendBookingAdminEmail(data),
  ]);
}

async function sendBookingCustomerEmail(data: BookingEmailData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);
  const shortBid = data.bookingId.replace(/-/g, "").slice(0, 10).toUpperCase();

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#EBF3EE;color:#5C7A67;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">預約確認</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">感謝您的預約！</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，您的茶山體驗預約已確認，我們期待與您在茶園相見。</p>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">預約編號</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:700;text-align:right;font-family:monospace;">#${shortBid}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">活動日期</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${dateLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">開始時間</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${timeLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">參加人數</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${data.participantCount} 人</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">已付金額</td>
              <td style="color:#7D9B84;font-size:14px;font-weight:700;text-align:right;">NT$ ${data.totalPrice.toLocaleString()}</td>
            </tr>
          </table>

          <div style="background:#F0F6F1;border-radius:10px;border-left:3px solid #7D9B84;padding:20px;margin-bottom:24px;">
            <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">📋 請補填參加者資料</p>
            <p style="margin:0 0 14px;font-size:13px;color:#6B7B6E;line-height:1.6;">請於活動前 5 天內填寫所有參加者的身分證號、生日及緊急聯絡人資料。</p>
            <a href="${data.participantsFillUrl}" style="display:inline-block;background:#7D9B84;color:#ffffff;font-size:13px;font-weight:600;padding:10px 24px;border-radius:20px;text-decoration:none;">填寫參加者資料</a>
          </div>

          <div style="background:#FFF8ED;border-radius:10px;padding:16px;">
            <p style="margin:0 0 6px;font-size:12px;color:#3D4A42;font-weight:700;">取消退款政策</p>
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:12px;color:#6B7B6E;padding:2px 0;">活動前 7 天以上取消</td><td style="font-size:12px;color:#5C7A67;font-weight:600;text-align:right;">全額退款</td></tr>
              <tr><td style="font-size:12px;color:#6B7B6E;padding:2px 0;">活動前 3–6 天取消</td><td style="font-size:12px;color:#d97706;font-weight:600;text-align:right;">退款 50%</td></tr>
              <tr><td style="font-size:12px;color:#6B7B6E;padding:2px 0;">活動前 1–2 天取消</td><td style="font-size:12px;color:#d97706;font-weight:600;text-align:right;">退款 20%</td></tr>
              <tr><td style="font-size:12px;color:#6B7B6E;padding:2px 0;">24 小時內取消</td><td style="font-size:12px;color:#dc2626;font-weight:600;text-align:right;">不退款</td></tr>
            </table>
          </div>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】體驗預約確認 — ${safeExp} #${shortBid}`,
    html,
  });
}

// ─── 排程信型別 ───────────────────────────────────────────────────────────────

export interface ParticipantReminderData {
  bookingId:        string;
  bookerName:       string;
  bookerEmail:      string;
  experienceName:   string;
  sessionDate:      string;
  startTime:        string;
  participantCount: number;
  filledCount:      number;
  participantsFillUrl: string;
}

export interface SessionConfirmData {
  bookerName:       string;
  bookerEmail:      string;
  experienceName:   string;
  sessionDate:      string;
  startTime:        string;
  participantCount: number;
  totalPrice:       number;
}

export interface SessionCancelData {
  bookerName:       string;
  bookerEmail:      string;
  experienceName:   string;
  sessionDate:      string;
  startTime:        string;
  totalPrice:       number;
}

export interface DayBeforeReminderData {
  bookerName:       string;
  bookerEmail:      string;
  experienceName:   string;
  sessionDate:      string;
  startTime:        string;
  participantCount: number;
}

// ─── 5 天前：補填參加者資料提醒 ───────────────────────────────────────────────

export async function sendParticipantFillReminder(data: ParticipantReminderData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);
  const shortBid = data.bookingId.replace(/-/g, "").slice(0, 10).toUpperCase();

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);
  const missing   = data.participantCount - data.filledCount;

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#FEF3C7;color:#92400E;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">⏰ 補填提醒</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">請盡快補填參加者資料</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，距離您的茶山體驗還有 <strong style="color:#d97706;">5 天</strong>，目前仍有 <strong style="color:#dc2626;">${missing} 位</strong>參加者資料未填寫，請盡快完成。</p>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">預約編號</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:700;text-align:right;font-family:monospace;">#${shortBid}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">活動日期</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${dateLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">開始時間</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${timeLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">已填 / 總人數</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;"><strong style="color:${data.filledCount < data.participantCount ? "#dc2626" : "#5C7A67"};">${data.filledCount} / ${data.participantCount}</strong> 人</td>
            </tr>
          </table>

          <div style="background:#FEF9EC;border-radius:10px;border-left:3px solid #d97706;padding:20px;margin-bottom:24px;text-align:center;">
            <p style="margin:0 0 14px;font-size:13px;color:#6B7B6E;line-height:1.6;">補填資料包含：姓名、身分證號、生日及緊急聯絡人。<br>活動當天須核對，請務必確認資料正確。</p>
            <a href="${data.participantsFillUrl}" style="display:inline-block;background:#7D9B84;color:#ffffff;font-size:14px;font-weight:700;padding:12px 32px;border-radius:24px;text-decoration:none;">立即補填參加者資料</a>
          </div>

          <p style="font-size:12px;color:#9CA89E;text-align:center;">如有任何問題，請來電 0972-619-391 或回覆此信</p>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】提醒：請補填 ${missing} 位參加者資料（活動前 5 天）— ${safeExp}`,
    html,
  });
}

// ─── 3 天前：開課確認通知 ──────────────────────────────────────────────────────

export async function sendSessionConfirmEmail(data: SessionConfirmData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#EBF3EE;color:#5C7A67;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">✅ 活動確認開課</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">活動確認如期舉行！</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，您參加的茶山體驗已確認開課，我們期待在茶園與您相見！</p>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">活動日期</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${dateLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">開始時間</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${timeLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">參加人數</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${data.participantCount} 人</td>
            </tr>
          </table>

          <div style="background:#F0F6F1;border-radius:10px;border-left:3px solid #7D9B84;padding:20px;margin-bottom:24px;">
            <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">📍 集合地點</p>
            <p style="margin:0 0 4px;font-size:13px;color:#6B7B6E;line-height:1.6;">嘉義縣梅山鄉太興村8鄰溪頭19號之2（霧抉茶茶園）</p>
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">請於活動開始前 15 分鐘到達，建議穿著舒適好走的鞋子。</p>
          </div>

          <p style="font-size:12px;color:#9CA89E;text-align:center;">如需取消或有任何問題，請來電 0972-619-391</p>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】活動確認 — ${safeExp} 將如期於 ${data.sessionDate} 舉行`,
    html,
  });
}

// ─── 客人自行取消預約通知 ──────────────────────────────────────────────────────

export interface BookingCancelData {
  bookerName:     string;
  bookerEmail:    string;
  experienceName: string;
  sessionDate:    string;
  startTime:      string;
  refundAmount:   number;
  wasPending:     boolean; // 取消時是否為待付款（未付款）
}

export async function sendBookingCancelEmail(data: BookingCancelData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);

  const refundBlock = data.wasPending
    ? `<div style="background:#F0F6F1;border-radius:10px;padding:16px;margin-bottom:24px;">
        <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">此預約尚未完成付款，取消後不會產生任何費用。</p>
      </div>`
    : data.refundAmount > 0
      ? `<div style="background:#FEF2F2;border-radius:10px;border-left:3px solid #ef4444;padding:20px;margin-bottom:24px;">
          <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">💰 退款說明</p>
          <p style="margin:0 0 4px;font-size:13px;color:#6B7B6E;line-height:1.6;">退款金額：<strong>NT$ ${data.refundAmount.toLocaleString()}</strong></p>
          <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">退款將於 5–7 個工作天內退回您的原付款帳號。如有疑問請回覆此信或來電洽詢。</p>
        </div>`
      : `<div style="background:#FFF7ED;border-radius:10px;border-left:3px solid #f59e0b;padding:20px;margin-bottom:24px;">
          <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">退款說明</p>
          <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">依本次取消時間距活動日不足 24 小時，依退款政策本次恕無退款。</p>
        </div>`;

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#FEE2E2;color:#991B1B;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">預約取消確認</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">您的預約已取消</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，您的茶山體驗預約已成功取消，以下為取消明細。</p>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:24px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">原訂日期</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${dateLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">原訂時間</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${timeLabel}</td>
            </tr>
          </table>

          ${refundBlock}

          <div style="background:#F0F6F1;border-radius:10px;padding:16px;">
            <p style="margin:0 0 6px;font-size:13px;color:#3D4A42;font-weight:700;">期待下次相見</p>
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">歡迎隨時至官網查看最新場次，期待未來有機會在茶山與您相見。</p>
          </div>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】預約取消確認 — ${safeExp} ${data.sessionDate}`,
    html,
  });
}

// ─── 3 天前：取消通知 ──────────────────────────────────────────────────────────

export async function sendSessionCancelEmail(data: SessionCancelData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#FEE2E2;color:#991B1B;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">⚠️ 活動取消通知</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">很遺憾，此場活動取消</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，因報名人數未達開課最低門檻，本場茶山體驗活動將取消舉行，造成不便深感抱歉。</p>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">原訂日期</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${dateLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">原訂時間</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${timeLabel}</td>
            </tr>
          </table>

          <div style="background:#FEF2F2;border-radius:10px;border-left:3px solid #ef4444;padding:20px;margin-bottom:24px;">
            <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">💰 退款說明</p>
            <p style="margin:0 0 4px;font-size:13px;color:#6B7B6E;line-height:1.6;">因活動取消，我們將於 5–7 個工作天內全額退款 <strong>NT$ ${data.totalPrice.toLocaleString()}</strong> 至您的原付款帳號。</p>
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">如有任何退款問題，請來電或回覆此信洽詢。</p>
          </div>

          <div style="background:#F0F6F1;border-radius:10px;padding:16px;">
            <p style="margin:0 0 6px;font-size:13px;color:#3D4A42;font-weight:700;">下次再來！</p>
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">歡迎隨時至官網查看最新場次，期待未來有機會在茶園與您相見。</p>
          </div>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】活動取消通知 — ${safeExp} ${data.sessionDate} 已取消`,
    html,
  });
}

// ─── 1 天前：活動提醒 ──────────────────────────────────────────────────────────

export async function sendDayBeforeReminder(data: DayBeforeReminderData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#EBF3EE;color:#5C7A67;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">🍵 明天見！</div>

          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">明天就是體驗日了！</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，您的茶山體驗就在明天，請做好準備，我們期待與您在茶園相聚！</p>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td>
              <td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">活動日期</td>
              <td style="color:#7D9B84;font-size:14px;font-weight:700;text-align:right;">${dateLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">開始時間</td>
              <td style="color:#7D9B84;font-size:14px;font-weight:700;text-align:right;">${timeLabel}</td>
            </tr>
            <tr>
              <td style="color:#6B7B6E;font-size:13px;padding:5px 0;">參加人數</td>
              <td style="color:#3D4A42;font-size:13px;text-align:right;">${data.participantCount} 人</td>
            </tr>
          </table>

          <div style="background:#F0F6F1;border-radius:10px;border-left:3px solid #7D9B84;padding:20px;margin-bottom:24px;">
            <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">📍 集合地點</p>
            <p style="margin:0 0 12px;font-size:13px;color:#6B7B6E;line-height:1.6;">嘉義縣梅山鄉太興村8鄰溪頭19號之2（霧抉茶茶園）<br>請提前 15 分鐘抵達。</p>
            <p style="margin:0 0 8px;font-size:13px;color:#3D4A42;font-weight:700;">👟 建議準備</p>
            <ul style="margin:0;padding-left:18px;font-size:13px;color:#6B7B6E;line-height:2;">
              <li>穿著舒適好走的運動鞋或登山鞋</li>
              <li>攜帶個人換洗衣物（茶園活動可能接觸土壤）</li>
              <li>自備飲水，防曬乳及帽子</li>
            </ul>
          </div>

          <p style="font-size:12px;color:#9CA89E;text-align:center;">如有任何問題，請來電 0972-619-391</p>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】明天見！${safeExp} 活動提醒 — ${data.sessionDate} ${timeLabel}`,
    html,
  });
}

// ─── 管理者取消場次通知 ────────────────────────────────────────────────────────

export async function sendAdminSessionCancelNotice(data: {
  experienceName: string;
  sessionDate: string;
  startTime: string;
  cancelledBookingCount: number;
  totalRefundAmount: number;
}) {
  const safeExp = escapeHtml(data.experienceName);
  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
        <tr><td style="background:#dc2626;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">⚠️ 場次自動取消</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 16px;font-size:18px;color:#3D4A42;">場次未達開課人數，已自動取消</h2>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;">
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">體驗</td><td style="color:#3D4A42;font-size:13px;font-weight:600;">${safeExp}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">日期</td><td style="color:#3D4A42;font-size:13px;">${data.sessionDate} ${data.startTime.slice(0, 5)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">取消預約數</td><td style="color:#dc2626;font-size:13px;font-weight:700;">${data.cancelledBookingCount} 筆</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">需退款金額</td><td style="color:#dc2626;font-size:16px;font-weight:700;">NT$ ${data.totalRefundAmount.toLocaleString()}</td></tr>
          </table>
          <p style="margin:20px 0 0;font-size:13px;color:#6B7B6E;">請至後台處理退款，並確認所有客戶已收到取消通知信。</p>
        </td></tr>
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">此為系統自動通知</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【後台】場次取消 — ${safeExp} ${data.sessionDate} 共 ${data.cancelledBookingCount} 筆需退款`,
    html,
  });
}

// ─── 未付款線上訂單：第 1 天提醒、第 8 天自動取消（openspec: unpaid-order-expiry）──────

export interface UnpaidOrderEmailData {
  orderId:       string;
  customerName:  string;
  customerEmail: string;
  paymentMethod: "online" | "paypal";
  totalAmount:   number;
  /** 國際訂單寄英文（網站目前只有國際單走英文介面） */
  isEn:          boolean;
}

function siteBase(): string {
  return process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";
}

/** 兩封信共用的版型（與預約取消信同一套配色） */
function unpaidOrderLayout(p: {
  isEn: boolean; badge: string; badgeBg: string; badgeFg: string;
  title: string; intro: string; body: string; buttonLabel: string; buttonUrl: string;
}): string {
  const footer = p.isEn
    ? `<p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">Wu Jue Tea</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">No. 19-2, Lane 8, Taixing Village, Meishan Township, Chiayi County, Taiwan</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">Tel: +886 972-619-391</p>`
    : `<p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>`;
  return `<!DOCTYPE html>
<html lang="${p.isEn ? "en" : "zh-TW"}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:${p.badgeBg};color:${p.badgeFg};font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">${p.badge}</div>
          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">${p.title}</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;line-height:1.7;">${p.intro}</p>
          ${p.body}
          <div style="text-align:center;margin-top:28px;">
            <a href="${p.buttonUrl}" style="display:inline-block;background:#3D4A42;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:999px;">${p.buttonLabel}</a>
          </div>
        </td></tr>
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          ${footer}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

const noteBox = (html: string, accent = "#7D9B84") =>
  `<div style="background:#F0F6F1;border-radius:10px;border-left:3px solid ${accent};padding:16px 20px;margin-bottom:16px;">
            <p style="margin:0;font-size:13px;color:#3D4A42;line-height:1.7;">${html}</p>
          </div>`;

// 下單（或最後一次取得繳費代碼）滿 24 小時還沒付款時寄一次。
// 綠界那段的重點是「有代碼就直接繳，不要再按重新付款」：重新付款會重新取號、覆寫交易編號，
// 拿舊代碼繳的錢目前對不到訂單（見 openspec unpaid-order-expiry「不在範圍」）。
export async function sendOrderPaymentReminderEmail(data: UnpaidOrderEmailData) {
  const { isEn } = data;
  const safeName = escapeHtml(data.customerName);
  const no       = `#${shortId(data.orderId)}`;
  const amount   = `NT$ ${data.totalAmount.toLocaleString()}`;
  const ordersUrl = `${siteBase()}${isEn ? "/en" : ""}/account?tab=orders`;

  const howToPay = data.paymentMethod === "online"
    ? (isEn
      ? noteBox(`<strong>Already have a convenience-store payment code or ATM account number from ECPay?</strong> Just pay with it — no need to click "Retry Payment", which issues a new code. ECPay payment codes are valid for 7 days (convenience store) or 3 days (ATM).`, "#f59e0b")
        + noteBox(`Don't have a code yet, or want to pay by card instead? Go to My Orders and click "Retry Payment".`)
      : noteBox(`<strong>已經在綠界取得超商代碼或 ATM 轉帳帳號了嗎？</strong>請直接用它繳費即可，<strong>不需要再按「重新付款」</strong>——重新付款會產生一組新的代碼。綠界的繳費期限：超商代碼與超商條碼 7 天、ATM 3 天。`, "#f59e0b")
        + noteBox(`還沒取得代碼、或想改用信用卡：請到會員中心的訂單頁按「重新付款」。`))
    : (isEn
      ? noteBox(`If the PayPal window was closed before you finished, go to My Orders and click "Retry Payment" to open a new one.`)
      : noteBox(`PayPal 付款視窗如果被關掉了，請到會員中心的訂單頁按「重新付款」，會開啟新的付款視窗。`));

  const expiryNote = isEn
    ? `<p style="margin:8px 0 0;font-size:12px;color:#9CA89E;line-height:1.7;">Orders that remain unpaid 8 days after they are placed are cancelled automatically, and any points or coupons used are returned to your account. If you no longer want this order, no action is needed.</p>`
    : `<p style="margin:8px 0 0;font-size:12px;color:#9CA89E;line-height:1.7;">訂單在下單（或最後一次取得繳費代碼）後 8 天內仍未付款，系統會自動取消，並退回您使用的點數與折價券。如果不需要這筆訂單，不必做任何事。</p>`;

  const html = unpaidOrderLayout({
    isEn,
    badge:   isEn ? "PAYMENT PENDING" : "尚未付款",
    badgeBg: "#FEF3C7", badgeFg: "#92400E",
    title:   isEn ? "Your order is awaiting payment" : "您的訂單還沒有完成付款",
    intro:   isEn
      ? `Hi ${safeName}, we haven't received payment for your order <strong>${no}</strong> (${amount}) yet.`
      : `親愛的 ${safeName}，您的訂單 <strong>${no}</strong>（${amount}）還沒有完成付款。`,
    body:        howToPay + expiryNote,
    buttonLabel: isEn ? "Go to My Orders" : "前往我的訂單",
    buttonUrl:   ordersUrl,
  });

  await getResend().emails.send({
    from:    FROM,
    to:      data.customerEmail,
    subject: isEn
      ? `[Wu Jue Tea] Your order ${no} is awaiting payment`
      : `【霧抉茶】您的訂單 ${no} 尚未完成付款`,
    html,
  });
}

// 起算點滿 8 天仍未付款、系統自動取消後寄出。
// 客人收不到回信（寄件人是 noreply），所以「其實已經付款」導向電話與聯絡表單。
export async function sendOrderAutoCancelledEmail(data: UnpaidOrderEmailData & { returnedPointsOrCoupon: boolean }) {
  const { isEn } = data;
  const safeName = escapeHtml(data.customerName);
  const no       = `#${shortId(data.orderId)}`;
  const amount   = `NT$ ${data.totalAmount.toLocaleString()}`;
  const lp       = isEn ? "/en" : "";

  const returned = data.returnedPointsOrCoupon
    ? noteBox(isEn
      ? "The points and coupons used on this order have been returned to your account for your next purchase."
      : "這筆訂單使用的點數與折價券已經退回您的帳戶，下次購物可以再使用。")
    : "";
  const alreadyPaid = noteBox(isEn
    ? `Already paid? Please <a href="${siteBase()}/en/contact" style="color:#3D4A42;">contact us</a> or call +886 972-619-391 and we'll sort it out right away.`
    : `如果您其實已經付款了，請<a href="${siteBase()}/contact" style="color:#3D4A42;">聯絡我們</a>或來電 0972-619-391，我們會盡快為您處理。`, "#f59e0b");

  const html = unpaidOrderLayout({
    isEn,
    badge:   isEn ? "ORDER CANCELLED" : "訂單已取消",
    badgeBg: "#FEE2E2", badgeFg: "#991B1B",
    title:   isEn ? "Your unpaid order has been cancelled" : "您的訂單已自動取消",
    intro:   isEn
      ? `Hi ${safeName}, your order <strong>${no}</strong> (${amount}) wasn't paid within 8 days, so it has been cancelled automatically. You're welcome to place a new order anytime.`
      : `親愛的 ${safeName}，您的訂單 <strong>${no}</strong>（${amount}）超過 8 天沒有完成付款，系統已自動取消。如果還想購買，歡迎重新下單。`,
    body:        returned + alreadyPaid,
    buttonLabel: isEn ? "Visit the Shop" : "回到商店",
    buttonUrl:   `${siteBase()}${lp}/products`,
  });

  await getResend().emails.send({
    from:    FROM,
    to:      data.customerEmail,
    subject: isEn
      ? `[Wu Jue Tea] Order ${no} cancelled (unpaid)`
      : `【霧抉茶】訂單 ${no} 已自動取消（逾期未付款）`,
    html,
  });
}

// ─── 已取消的訂單／預約收到付款（openspec: paid-after-cancel-guard）─────────────

// 客人取消後才在 PayPal 按付款、或過幾天才去超商繳費時，錢已經進了金流商，
// 系統擋不下來。系統會如實記成「已付款」但不扣庫存、不寄確認信給客人，
// 要靠這封信讓業主知道有一筆錢該退。
export async function sendAdminPaidAfterCancelAlert(data: {
  kind:          "order" | "booking";
  id:            string;
  provider:      "PayPal" | "綠界" | "Stripe";
  amount:        number | null;   // NT$；不知道實收金額時為 null
  customerName:  string;
  customerEmail: string;
}) {
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";
  const what = data.kind === "order" ? "訂單" : "預約";
  const adminUrl = data.kind === "order"
    ? `${base}/admin/orders/${data.id}`
    : `${base}/admin/experiences/bookings`;
  const amountLabel = data.amount === null ? "（請到金流後台確認）" : `NT$ ${data.amount.toLocaleString()}`;
  const refundStep = data.kind === "order"
    ? `到 ${data.provider} 後台退款。點數與折價券在取消時已經退回客人帳戶，客人若還想買，請他重新下單。（若決定不退款、照常出貨，記得手動扣庫存——系統沒有扣。）`
    : `到 ${data.provider} 後台退款，完成後回本站後台把這筆預約標記為「已退款」（之後每天的待退款提醒也會列出這筆，直到標記為止）。`;

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
        <tr><td style="background:#dc2626;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">⚠️ 已取消的${what}收到付款</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 16px;font-size:18px;color:#3D4A42;">這筆${what}取消之後，才收到客人的付款</h2>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;">
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">${what}編號</td><td style="color:#3D4A42;font-size:13px;font-weight:600;">${escapeHtml(data.id)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">金流</td><td style="color:#3D4A42;font-size:13px;">${data.provider}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">收到金額</td><td style="color:#dc2626;font-size:16px;font-weight:700;">${amountLabel}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">客人</td><td style="color:#3D4A42;font-size:13px;">${escapeHtml(data.customerName)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">Email</td><td style="color:#3D4A42;font-size:13px;">${escapeHtml(data.customerEmail)}</td></tr>
          </table>
          <p style="margin:20px 0 8px;font-size:13px;color:#3D4A42;line-height:1.7;">
            常見原因：客人取消後才在 PayPal 視窗按付款，或過幾天才去超商／ATM 繳費。
            系統已把這筆記為「已付款」，但<strong>沒有扣庫存，也沒有寄確認信給客人</strong>，
            所以客人可能以為付款成功、卻沒有收到任何通知。
          </p>
          <p style="margin:12px 0 0;font-size:13px;color:#3D4A42;line-height:1.7;">
            <strong>請處理：</strong>先聯絡客人說明，再${refundStep}
          </p>
          <p style="margin:20px 0 0;font-size:13px;">
            <a href="${adminUrl}" style="color:#dc2626;">到後台看這筆${what}</a>
          </p>
        </td></tr>
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">此為系統自動通知</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【後台】⚠️ 已取消的${what}收到付款 ${amountLabel}——需要退款`,
    html,
  });
}

// ─── 同一筆訂單／預約收到第二筆綠界付款（openspec: ecpay-retry-old-code）──────────

// 客人先取了超商代碼／ATM 帳號，之後又按「重新付款」取得第二組，結果兩組都繳了。
// 訂單／預約本身已經用其中一筆入帳、照常處理；多收的這筆要靠業主到綠界後台退。
export async function sendAdminDuplicatePaymentAlert(data: {
  kind:          "order" | "booking";
  id:            string;
  tradeNo:       string;          // 多收的這筆的綠界特店交易編號（退款時用它找）
  paidTradeNo:   string | null;   // 已經入帳的那筆
  amount:        number | null;   // 多收的這筆的實收金額；不知道時為 null
  customerName:  string;
  customerEmail: string;
}) {
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";
  const what = data.kind === "order" ? "訂單" : "預約";
  const adminUrl = data.kind === "order"
    ? `${base}/admin/orders/${data.id}`
    : `${base}/admin/experiences/bookings`;
  const amountLabel = data.amount === null ? "（請到綠界後台確認）" : `NT$ ${data.amount.toLocaleString()}`;

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
        <tr><td style="background:#dc2626;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">⚠️ 同一筆${what}收到兩筆付款</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 16px;font-size:18px;color:#3D4A42;">這筆${what}已經付過款，又收到一筆綠界付款</h2>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;">
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">${what}編號</td><td style="color:#3D4A42;font-size:13px;font-weight:600;">${escapeHtml(data.id)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">多收的交易編號</td><td style="color:#dc2626;font-size:13px;font-weight:700;">${escapeHtml(data.tradeNo)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">多收金額</td><td style="color:#dc2626;font-size:16px;font-weight:700;">${amountLabel}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">已入帳的交易編號</td><td style="color:#3D4A42;font-size:13px;">${escapeHtml(data.paidTradeNo ?? "（未知）")}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">客人</td><td style="color:#3D4A42;font-size:13px;">${escapeHtml(data.customerName)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">Email</td><td style="color:#3D4A42;font-size:13px;">${escapeHtml(data.customerEmail)}</td></tr>
          </table>
          <p style="margin:20px 0 8px;font-size:13px;color:#3D4A42;line-height:1.7;">
            常見原因：客人先取得超商代碼或 ATM 帳號，之後又在會員中心按「重新付款」取得第二組，結果兩組都繳了。
            這筆${what}先前已經用「已入帳的交易編號」那筆付款入帳；系統沒有因為這筆再扣庫存或寄信給客人。
            若這筆${what}已經取消，先前那筆另有一封「已取消的${what}收到付款」通知，兩筆都要退。
          </p>
          <p style="margin:12px 0 0;font-size:13px;color:#3D4A42;line-height:1.7;">
            <strong>請處理：</strong>到綠界後台用「多收的交易編號」找到這筆、辦理退款，再聯絡客人說明。
          </p>
          <p style="margin:20px 0 0;font-size:13px;">
            <a href="${adminUrl}" style="color:#dc2626;">到後台看這筆${what}</a>
          </p>
        </td></tr>
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">此為系統自動通知</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const { error } = await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【後台】⚠️ ${what}重複付款 ${amountLabel}——需要退款`,
    html,
  });
  // Resend 的 API 錯誤是「回傳」而不是丟出。這封寄失敗必須讓呼叫端知道：
  // 這筆多收的錢沒有任何欄位記錄，呼叫端會退回去重名額、回非 1|OK 讓綠界稍後重送
  if (error) throw new Error(`重複付款警示寄送失敗：${error.message}`);
}

// ─── 管理者待退款對帳提醒 ──────────────────────────────────────────────────────

// 現金退款目前是純人工（要去綠界後台操作，再回本站後台標記 processed）。
// 沒有任何機制會提醒「這筆躺很久了」，這封信就是那個機制。
export async function sendAdminPendingRefundDigest(data: {
  items: {
    bookingId:      string;
    bookerName:     string;
    experienceName: string;
    cancelledAt:    string;
    refundAmount:   number | null; // null = 全額退（場次取消那條路徑會寫 null）
    totalPrice:     number;
    daysPending:    number;
  }[];
}) {
  if (data.items.length === 0) return;

  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";
  const total = data.items.reduce((s, i) => s + (i.refundAmount ?? i.totalPrice), 0);
  const oldest = Math.max(...data.items.map(i => i.daysPending));

  const rows = data.items.map(i => {
    const amount = i.refundAmount ?? i.totalPrice;
    const amountLabel = i.refundAmount === null
      ? `NT$ ${i.totalPrice.toLocaleString()}（全額）`
      : `NT$ ${amount.toLocaleString()}`;
    return `<tr>
      <td style="padding:8px 6px;border-bottom:1px solid #E8E0D4;font-size:12px;color:#3D4A42;">${escapeHtml(i.bookerName)}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #E8E0D4;font-size:12px;color:#6B7B6E;">${escapeHtml(i.experienceName)}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #E8E0D4;font-size:12px;color:#6B7B6E;">${i.cancelledAt.slice(0, 10)}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #E8E0D4;font-size:12px;color:#dc2626;font-weight:700;">${i.daysPending} 天</td>
      <td style="padding:8px 6px;border-bottom:1px solid #E8E0D4;font-size:12px;color:#3D4A42;font-weight:600;">${amountLabel}</td>
    </tr>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;">
        <tr><td style="background:#B8860B;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">💰 待退款提醒</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 8px;font-size:18px;color:#3D4A42;">有 ${data.items.length} 筆退款尚未處理</h2>
          <p style="margin:0 0 20px;font-size:13px;color:#6B7B6E;">最久的已經等了 ${oldest} 天，合計 NT$ ${total.toLocaleString()}。</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr style="background:#F5F0E8;">
              <th align="left" style="padding:8px 6px;font-size:12px;color:#6B7B6E;">訂購人</th>
              <th align="left" style="padding:8px 6px;font-size:12px;color:#6B7B6E;">體驗</th>
              <th align="left" style="padding:8px 6px;font-size:12px;color:#6B7B6E;">取消日</th>
              <th align="left" style="padding:8px 6px;font-size:12px;color:#6B7B6E;">已等待</th>
              <th align="left" style="padding:8px 6px;font-size:12px;color:#6B7B6E;">退款金額</th>
            </tr>
            ${rows}
          </table>
          <p style="margin:24px 0 0;font-size:13px;color:#6B7B6E;">
            退款要在綠界後台操作，完成後回
            <a href="${base}/admin/experiences/bookings" style="color:#B8860B;">本站後台</a>
            把該筆標記為「已退款」，這封信才不會再提醒。
          </p>
          <p style="margin:12px 0 0;font-size:12px;color:#9CA89E;">
            折抵的點數已由系統自動退回會員帳戶，不需人工處理。
          </p>
        </td></tr>
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">此為系統自動通知</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【後台】${data.items.length} 筆退款待處理，最久 ${oldest} 天 — 合計 NT$ ${total.toLocaleString()}`,
    html,
  });
}

// ─── 候補：有名額通知 ───────────────────────────────────────────────────────────

export async function sendWaitlistNotifyEmail(data: {
  waitlistId:     string;
  bookerName:     string;
  bookerEmail:    string;
  experienceName: string;
  sessionDate:    string;
  startTime:      string;
  confirmUrl:     string;
  deadlineLabel:  string;
}) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);
  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
  const timeLabel = data.startTime.slice(0, 5);

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
        <tr><td style="background:#3D4A42;border-radius:16px 16px 0 0;padding:36px 40px;text-align:center;">
          <div style="font-size:28px;font-weight:700;color:#C8DDD0;letter-spacing:4px;margin-bottom:4px;">霧抉茶</div>
          <div style="font-size:11px;color:#7D9B84;letter-spacing:3px;text-transform:uppercase;">Wu Jue Tea</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">
          <div style="display:inline-block;background:#EBF3EE;color:#5C7A67;font-size:12px;font-weight:700;letter-spacing:2px;padding:6px 14px;border-radius:20px;margin-bottom:20px;">🎉 候補名額釋出</div>
          <h2 style="margin:0 0 8px;font-size:22px;color:#3D4A42;">有名額了！請盡快確認</h2>
          <p style="margin:0 0 24px;color:#6B7B6E;font-size:14px;">親愛的 ${safeName}，您等候的場次有名額釋出，請於 <strong style="color:#dc2626;">${data.deadlineLabel}</strong> 前確認是否參加。</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:28px;">
            <tr><td style="color:#6B7B6E;font-size:13px;padding:5px 0;">體驗項目</td><td style="color:#3D4A42;font-size:13px;font-weight:600;text-align:right;">${safeExp}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:5px 0;">活動日期</td><td style="color:#3D4A42;font-size:13px;text-align:right;">${dateLabel}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:5px 0;">開始時間</td><td style="color:#3D4A42;font-size:13px;text-align:right;">${timeLabel}</td></tr>
          </table>
          <div style="background:#FEF9EC;border-radius:10px;border-left:3px solid #d97706;padding:16px;margin-bottom:24px;">
            <p style="margin:0;font-size:13px;color:#6B7B6E;line-height:1.6;">超過截止時間未確認，名額將自動釋出給下一位候補者。</p>
          </div>
          <div style="text-align:center;">
            <a href="${data.confirmUrl}" style="display:inline-block;background:#7D9B84;color:#ffffff;font-size:15px;font-weight:700;padding:14px 40px;border-radius:28px;text-decoration:none;">確認參加並付款</a>
          </div>
          <p style="font-size:12px;color:#9CA89E;text-align:center;margin-top:20px;">如不打算參加，無須任何操作，名額將自動釋出。</p>
        </td></tr>
        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:24px 40px;text-align:center;">
          <p style="margin:0 0 4px;font-size:13px;color:#7D9B84;font-weight:600;">霧抉茶</p>
          <p style="margin:0 0 4px;font-size:12px;color:#9CA89E;">嘉義縣梅山鄉太興村8鄰溪頭19號之2</p>
          <p style="margin:0;font-size:12px;color:#9CA89E;">電話：0972-619-391</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      data.bookerEmail,
    subject: `【霧抉茶】候補通知！${safeExp} ${data.sessionDate} 有名額釋出，請在 ${data.deadlineLabel} 前確認`,
    html,
  });
}

async function sendBookingAdminEmail(data: BookingEmailData) {
  const safeName = escapeHtml(data.bookerName);
  const safeExp  = escapeHtml(data.experienceName);
  const shortBid = data.bookingId.replace(/-/g, "").slice(0, 10).toUpperCase();

  const dateLabel = new Date(`${data.sessionDate}T00:00:00`).toLocaleDateString("zh-TW", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

        <tr><td style="background:#7D9B84;border-radius:16px 16px 0 0;padding:28px 40px;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;">🍃 新體驗預約</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">霧抉茶後台</div>
        </td></tr>

        <tr><td style="background:#ffffff;padding:40px;">
          <h2 style="margin:0 0 20px;font-size:18px;color:#3D4A42;">有新的體驗預約進來了！</h2>

          <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;border-radius:10px;padding:20px;margin-bottom:24px;">
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;width:90px;">預約編號</td><td style="color:#3D4A42;font-size:13px;font-weight:700;font-family:monospace;">#${shortBid}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">訂購人</td><td style="color:#3D4A42;font-size:13px;">${safeName}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">Email</td><td style="color:#3D4A42;font-size:13px;">${escapeHtml(data.bookerEmail)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">體驗</td><td style="color:#3D4A42;font-size:13px;font-weight:600;">${safeExp}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">日期</td><td style="color:#3D4A42;font-size:13px;">${dateLabel} ${data.startTime.slice(0, 5)}</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">人數</td><td style="color:#3D4A42;font-size:13px;">${data.participantCount} 人</td></tr>
            <tr><td style="color:#6B7B6E;font-size:13px;padding:4px 0;">金額</td><td style="color:#7D9B84;font-size:16px;font-weight:700;">NT$ ${data.totalPrice.toLocaleString()}</td></tr>
          </table>
        </td></tr>

        <tr><td style="background:#F5F0E8;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9CA89E;">請至後台查看完整預約詳情</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【新預約】${safeName} — ${safeExp} ${data.sessionDate} ${data.startTime.slice(0, 5)}｜${data.participantCount}人`,
    html,
  });
}

// ─── 點數到期提醒 ─────────────────────────────────────────────────────────

export async function sendPointsExpiryEmail(data: {
  customerEmail: string;
  customerName: string;
  expiringPoints: number;
  expiryDate: string;
  daysLeft: number;
}) {
  const safeName = data.customerName.replace(/</g, "&lt;");
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:0;background:#F5F1EB;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1EB;padding:24px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:#3D4A42;padding:20px 28px;">
          <p style="margin:0;font-size:18px;font-weight:700;color:#E8E0D2;">霧抉茶 WuJue Tea</p>
        </td></tr>
        <tr><td style="padding:28px;">
          <p style="margin:0 0 12px;font-size:15px;color:#3D4A42;">親愛的 ${safeName} 您好，</p>
          <p style="margin:0 0 16px;font-size:14px;color:#5A6B5E;line-height:1.6;">
            您有 <strong style="color:#D97706;">NT$${data.expiringPoints}</strong> 的點數將於
            <strong>${data.expiryDate}</strong>（${data.daysLeft} 天後）到期。
          </p>
          <p style="margin:0 0 20px;font-size:14px;color:#5A6B5E;">到期後點數將無法使用，建議您盡快至商城選購心儀商品，使用點數折抵！</p>
          <a href="https://taiwantea.store/products" style="display:inline-block;padding:10px 24px;background:#7D9B84;color:#fff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">立即選購</a>
        </td></tr>
        <tr><td style="padding:0 28px 20px;">
          <p style="margin:0;font-size:11px;color:#9CA89E;">此為系統自動通知，如有疑問請聯繫客服。</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  await getResend().emails.send({
    from: FROM,
    to: data.customerEmail,
    subject: `【霧抉茶】您有 NT$${data.expiringPoints} 點數即將到期（${data.daysLeft} 天後）`,
    html,
  });
}

// ─── 折價券到期通知 ───────────────────────────────────────────────────────

/**
 * 券即將到期提醒。一位會員一封信（多張券彙總），不逐張轟炸。
 *
 * 用 escapeHtml 而非 points 那支的單一 `.replace(/</g, ...)`——姓名是使用者
 * 自填欄位，只擋 `<` 擋不住 `"` 造成的屬性逃逸。
 */
export async function sendCouponExpiryEmail(data: {
  customerEmail: string;
  customerName: string;
  couponCount: number;
  totalValue: number;
  minOrderAmount: number;
  expiryDate: string;
  daysLeft: number;
}) {
  const safeName = escapeHtml(data.customerName);
  const isSingle = data.couponCount === 1;
  const subjectValue = `NT$${data.totalValue}`;
  const couponPhrase = isSingle
    ? `一張 <strong style="color:#58745F;">${subjectValue}</strong> 的折價券`
    : `<strong style="color:#58745F;">${data.couponCount} 張</strong>折價券（合計 <strong style="color:#58745F;">${subjectValue}</strong>）`;

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:0;background:#F5F1EB;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1EB;padding:24px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:#3D4A42;padding:20px 28px;">
          <p style="margin:0;font-size:18px;font-weight:700;color:#E8E0D2;">霧抉茶 WuJue Tea</p>
        </td></tr>
        <tr><td style="padding:28px;">
          <p style="margin:0 0 12px;font-size:15px;color:#3D4A42;">親愛的 ${safeName} 您好，</p>
          <p style="margin:0 0 16px;font-size:14px;color:#5A6B5E;line-height:1.6;">
            您有${couponPhrase}將於 <strong>${data.expiryDate}</strong>（${data.daysLeft} 天後）到期。
          </p>
          <p style="margin:0 0 20px;font-size:14px;color:#5A6B5E;line-height:1.6;">
            單筆消費滿 NT$${data.minOrderAmount} 即可使用，結帳時會自動列出可選用的折價券。
          </p>
          <a href="https://taiwantea.store/products" style="display:inline-block;padding:10px 24px;background:#7D9B84;color:#fff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">立即選購</a>
        </td></tr>
        <tr><td style="padding:0 28px 20px;">
          <p style="margin:0;font-size:11px;color:#9CA89E;">此為系統自動通知，如有疑問請聯繫客服。</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  await getResend().emails.send({
    from: FROM,
    to: data.customerEmail,
    subject: `【霧抉茶】您有 ${subjectValue} 折價券即將到期（${data.daysLeft} 天後）`,
    html,
  });
}

// ─── 升等通知 ─────────────────────────────────────────────────────────────

export async function sendTierUpgradeEmail(data: {
  customerEmail: string;
  customerName: string;
  newTierName: string;
  pointsRate: number;
  maxDiscountRate: number;
}) {
  const safeName = data.customerName.replace(/</g, "&lt;");
  const ratePercent = Math.round(data.pointsRate * 100);
  const discountPercent = Math.round(data.maxDiscountRate * 100);
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:0;background:#F5F1EB;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1EB;padding:24px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:#3D4A42;padding:20px 28px;">
          <p style="margin:0;font-size:18px;font-weight:700;color:#E8E0D2;">霧抉茶 WuJue Tea</p>
        </td></tr>
        <tr><td style="padding:28px;text-align:center;">
          <p style="margin:0 0 8px;font-size:24px;">🎉</p>
          <p style="margin:0 0 12px;font-size:18px;font-weight:700;color:#3D4A42;">恭喜升等為${data.newTierName}！</p>
          <p style="margin:0 0 12px;font-size:15px;color:#3D4A42;">親愛的 ${safeName} 您好，</p>
          <p style="margin:0 0 16px;font-size:14px;color:#5A6B5E;line-height:1.6;">
            您已成功升等為 <strong style="color:#7D9B84;">${data.newTierName}</strong>，享有以下專屬權益：
          </p>
          <table width="100%" cellpadding="8" style="font-size:14px;color:#3D4A42;border-collapse:collapse;">
            <tr style="background:#F0EDE6;"><td>消費回饋率</td><td style="font-weight:700;">${ratePercent}%</td></tr>
            <tr><td>點數折抵上限</td><td style="font-weight:700;">${discountPercent}%</td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:0 28px 20px;text-align:center;">
          <a href="https://taiwantea.store/account" style="display:inline-block;padding:10px 24px;background:#7D9B84;color:#fff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">查看會員權益</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  await getResend().emails.send({
    from: FROM,
    to: data.customerEmail,
    subject: `【霧抉茶】恭喜！您已升等為${data.newTierName} 🎉`,
    html,
  });
}

// ─── 異常告警（寄給管理員）─────────────────────────────────────────────────

export async function sendAnomalyAlertEmail(data: {
  anomalies: { userId: string; type: string; detail: string }[];
  date: string;
}) {
  const rows = data.anomalies.map(a =>
    `<tr><td style="padding:6px 8px;border:1px solid #ddd;">${a.userId.slice(0, 8)}...</td>` +
    `<td style="padding:6px 8px;border:1px solid #ddd;">${a.type}</td>` +
    `<td style="padding:6px 8px;border:1px solid #ddd;">${a.detail}</td></tr>`
  ).join("");

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:20px;font-family:Arial,sans-serif;">
  <h2 style="color:#D97706;">點數異常告警 — ${data.date}</h2>
  <p>以下為今日偵測到的異常事件：</p>
  <table style="border-collapse:collapse;width:100%;font-size:13px;">
    <tr style="background:#f5f5f5;"><th style="padding:8px;border:1px solid #ddd;">用戶</th><th style="padding:8px;border:1px solid #ddd;">類型</th><th style="padding:8px;border:1px solid #ddd;">詳情</th></tr>
    ${rows}
  </table>
  <p style="margin-top:16px;font-size:12px;color:#999;">此為系統自動告警，請至後台查看詳情。</p>
</body></html>`;

  await getResend().emails.send({
    from: FROM,
    to: ADMIN,
    subject: `【告警】點數異常 — ${data.date}（${data.anomalies.length} 筆）`,
    html,
  });
}

/**
 * 「找不到適合的日期」的需求登記通知（客製開課請求 Phase 0）。
 *
 * 刻意做得很簡單：它的作用是讓業主當天就知道有人想來，而不是取代後台清單。
 * 寄信失敗一律 best-effort，不影響已經落庫的登記。
 */
export async function sendExperienceInterestEmail(data: {
  experienceName: string;
  contactEmail?:  string;
  contactLine?:   string;
  preferredDate?: string;
  headcount?:     number;
  note?:          string;
  source:         string;
}) {
  const row = (label: string, value?: string | number) =>
    value === undefined || value === "" || value === null
      ? ""
      : `<tr><td style="padding:6px 10px;border:1px solid #ddd;background:#faf8f4;white-space:nowrap;">${label}</td>` +
        `<td style="padding:6px 10px;border:1px solid #ddd;">${escapeHtml(String(value))}</td></tr>`;

  const sourceLabel = data.source === "off-season" ? "季節外・開放時通知我" : "找不到適合的日期";

  const html = `<!DOCTYPE html>
<html lang="zh-TW"><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;font-family:'Helvetica Neue',Arial,sans-serif;background:#F5F0E8;">
  <h2 style="color:#3D4A42;margin:0 0 4px;">有人想來，但沒訂到</h2>
  <p style="color:#7A7A72;font-size:13px;margin:0 0 16px;">${escapeHtml(sourceLabel)}</p>
  <table style="border-collapse:collapse;font-size:14px;">
    ${row("體驗", data.experienceName)}
    ${row("希望日期", data.preferredDate ?? "（未指定）")}
    ${row("人數", data.headcount)}
    ${row("Email", data.contactEmail)}
    ${row("LINE", data.contactLine)}
    ${row("備註", data.note)}
  </table>
  <p style="margin-top:20px;font-size:12px;color:#999;">後台清單：/admin/experiences/interest</p>
</body></html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【想來但沒訂到】${data.experienceName}${data.preferredDate ? `・${data.preferredDate}` : ""}`,
    html,
  });
}

// ─── 客製開課請求（openspec/changes/experience-open-class-request）─────────────

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL ?? "https://taiwantea.store";

export interface RequestEmailData {
  requestNo:          string;
  token:              string;
  experienceName:     string;
  preferredDate:      string;
  preferredStartTime: string;
  headcount:          number;
  slots:              number;
  total:              number;
  contactName:        string;
  contactPhone:       string;
  contactEmail:       string;
  locale:             string;
}

const requestRow = (label: string, value: string | number) =>
  `<tr><td style="padding:6px 10px;border:1px solid #ddd;background:#faf8f4;white-space:nowrap;">${label}</td>` +
  `<td style="padding:6px 10px;border:1px solid #ddd;">${escapeHtml(String(value))}</td></tr>`;

/**
 * 申請確認信。
 *
 * 這封信要做三件事：給查詢編號、講清楚回覆時效、**明示應付金額**。第三件最
 * 重要——成交條件在收到核准信之前就該說完，不要等到要付款才第一次看到數字。
 */
export async function sendRequestReceivedEmail(d: RequestEmailData) {
  const isEn = d.locale === "en";
  const lookupUrl = `${BASE_URL}${isEn ? "/en" : ""}/experiences/request/${d.token}`;

  const html = isEn ? `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;font-family:'Helvetica Neue',Arial,sans-serif;background:#F5F0E8;">
  <h2 style="color:#3D4A42;margin:0 0 6px;">We received your request</h2>
  <p style="color:#5A5A52;font-size:14px;">Reference <strong>${escapeHtml(d.requestNo)}</strong> — we'll reply within two business days.</p>
  <table style="border-collapse:collapse;font-size:14px;margin:16px 0;">
    ${requestRow("Experience", d.experienceName)}
    ${requestRow("Date", `${d.preferredDate} ${d.preferredStartTime}`)}
    ${requestRow("People", d.headcount)}
    ${requestRow("Places charged", d.slots)}
    ${requestRow("Amount if we open this session", `NT$ ${d.total.toLocaleString()}`)}
  </table>
  <p style="font-size:13px;color:#5A5A52;">The amount is charged per place: fewer people than the session minimum still pay the minimum, and each person above it adds one more place.</p>
  <p style="font-size:13px;"><a href="${lookupUrl}" style="color:#5B7B5A;">Check or withdraw your request</a></p>
  <p style="font-size:12px;color:#999;margin-top:20px;">This is a request, not a booking. Nothing is charged until we confirm and you complete payment.</p>
</body></html>` : `<!DOCTYPE html>
<html lang="zh-TW"><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;font-family:'Helvetica Neue',Arial,sans-serif;background:#F5F0E8;">
  <h2 style="color:#3D4A42;margin:0 0 6px;">收到你的開課申請了</h2>
  <p style="color:#5A5A52;font-size:14px;">查詢編號 <strong>${escapeHtml(d.requestNo)}</strong>——我們會在兩個工作天內回覆你。</p>
  <table style="border-collapse:collapse;font-size:14px;margin:16px 0;">
    ${requestRow("體驗", d.experienceName)}
    ${requestRow("希望日期", `${d.preferredDate} ${d.preferredStartTime}`)}
    ${requestRow("參加人數", `${d.headcount} 人`)}
    ${requestRow("收費名額", `${d.slots} 個`)}
    ${requestRow("開課的話應付金額", `NT$ ${d.total.toLocaleString()}`)}
  </table>
  <p style="font-size:13px;color:#5A5A52;">金額是按上表的名額數算的：人數少於開團最低名額仍收最低名額，超過的部分每多 1 人多收 1 個名額。</p>
  <p style="font-size:13px;"><a href="${lookupUrl}" style="color:#5B7B5A;">查詢或撤回這筆申請</a></p>
  <p style="font-size:12px;color:#999;margin-top:20px;">這是申請不是預約，在我們確認並完成付款之前不會產生任何費用。</p>
</body></html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      d.contactEmail,
    subject: isEn ? `Request received — ${d.requestNo}` : `已收到開課申請 — ${d.requestNo}`,
    html,
  });
}

/** 業主端的新申請通知。時效感是重點——標題就把日期與人數放進去 */
export async function sendAdminRequestNoticeEmail(d: RequestEmailData) {
  const html = `<!DOCTYPE html>
<html lang="zh-TW"><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;font-family:'Helvetica Neue',Arial,sans-serif;background:#F5F0E8;">
  <h2 style="color:#3D4A42;margin:0 0 6px;">有人申請開課</h2>
  <p style="color:#7A7A72;font-size:13px;margin:0 0 16px;">編號 ${escapeHtml(d.requestNo)}</p>
  <table style="border-collapse:collapse;font-size:14px;">
    ${requestRow("體驗", d.experienceName)}
    ${requestRow("希望日期", `${d.preferredDate} ${d.preferredStartTime}`)}
    ${requestRow("人數／收費名額", `${d.headcount} 人／${d.slots} 個名額`)}
    ${requestRow("預估金額", `NT$ ${d.total.toLocaleString()}`)}
    ${requestRow("聯絡人", d.contactName)}
    ${requestRow("電話", d.contactPhone)}
    ${requestRow("Email", d.contactEmail)}
  </table>
  <p style="margin-top:20px;font-size:12px;color:#999;">後台審核：${BASE_URL}/admin/experiences/requests</p>
</body></html>`;

  await getResend().emails.send({
    from:    FROM,
    to:      ADMIN,
    subject: `【開課申請】${d.experienceName}・${d.preferredDate} ${d.preferredStartTime}・${d.headcount} 人`,
    html,
  });
}

/** 信件外框：中英共用，避免每封信各寫一次版型 */
function requestShell(title: string, lead: string, body: string, footer: string, lang = "zh-TW") {
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"/></head>
<body style="margin:0;padding:24px;font-family:'Helvetica Neue',Arial,sans-serif;background:#F5F0E8;">
  <h2 style="color:#3D4A42;margin:0 0 6px;">${title}</h2>
  <p style="color:#5A5A52;font-size:14px;margin:0 0 16px;">${lead}</p>
  ${body}
  <p style="font-size:12px;color:#999;margin-top:20px;">${footer}</p>
</body></html>`;
}

/**
 * 核准通知：**這封信的唯一任務是讓他去付款**。
 *
 * 所以連結要顯眼、期限要講死。48 小時不是刁難——那個日期時段在他付款前
 * 一直被佔著，逾時要放回去給別人（design.md D1）。
 */
export async function sendRequestApprovedEmail(d: RequestEmailData & {
  sessionDate: string; sessionTime: string; expiresAt: string;
}) {
  const isEn = d.locale === "en";
  const url  = `${BASE_URL}${isEn ? "/en" : ""}/experiences/request/${d.token}`;
  const btn  = `<p style="margin:20px 0;"><a href="${url}" style="display:inline-block;background:#5B7B5A;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;">${isEn ? "Complete your booking" : "前往完成預約"}</a></p>`;

  const table = `<table style="border-collapse:collapse;font-size:14px;">
    ${requestRow(isEn ? "Experience" : "體驗", d.experienceName)}
    ${requestRow(isEn ? "Date" : "日期", `${d.sessionDate} ${d.sessionTime}`)}
    ${requestRow(isEn ? "Places" : "名額", d.slots)}
    ${requestRow(isEn ? "Amount" : "應付金額", `NT$ ${d.total.toLocaleString()}`)}
  </table>`;

  const html = isEn
    ? requestShell("We've opened this session for you",
        `Reference ${escapeHtml(d.requestNo)}. Your link is valid until <strong>${escapeHtml(d.expiresAt)}</strong>.`,
        table + btn,
        "If payment is not completed by then, the date is released and the session is withdrawn.", "en")
    : requestShell("已經為你開課了",
        `編號 ${escapeHtml(d.requestNo)}。專屬連結在 <strong>${escapeHtml(d.expiresAt)}</strong> 前有效。`,
        table + btn,
        "逾期未完成付款，這個日期會釋出、場次取消——在你付款之前它一直被保留著，所以期限不是刁難。");

  await getResend().emails.send({
    from: FROM, to: d.contactEmail,
    subject: isEn ? `Session opened — ${d.requestNo}` : `已為你開課，請完成付款 — ${d.requestNo}`,
    html,
  });
}

/** 替代方案：一鍵選，不要讓客人回信打字 */
export async function sendRequestAlternativeEmail(d: RequestEmailData & {
  alternatives: { id: string; date: string; time: string; isExistingSession: boolean }[];
}) {
  const isEn = d.locale === "en";
  const base = `${BASE_URL}${isEn ? "/en" : ""}/experiences/request/${d.token}`;

  const options = d.alternatives.map(a => `
    <p style="margin:8px 0;">
      <a href="${base}?choose=${encodeURIComponent(a.id)}" style="display:inline-block;background:#fff;border:1px solid #5B7B5A;color:#3D4A42;padding:10px 18px;border-radius:8px;text-decoration:none;">
        ${escapeHtml(a.date)} ${escapeHtml(a.time)}${a.isExistingSession ? (isEn ? " — join an existing session" : "（加入既有場次）") : ""}
      </a>
    </p>`).join("");

  const html = isEn
    ? requestShell("That date doesn't work, but these do",
        `Reference ${escapeHtml(d.requestNo)} for ${escapeHtml(d.experienceName)}. Pick whichever suits you:`,
        options, "Choosing an option confirms the session — we'll email you the payment link straight away.", "en")
    : requestShell("那天不行，但這幾天可以",
        `編號 ${escapeHtml(d.requestNo)}・${escapeHtml(d.experienceName)}。挑一個適合你的：`,
        options, "選了就等於確認開課，我們會立刻寄付款連結給你。");

  await getResend().emails.send({
    from: FROM, to: d.contactEmail,
    subject: isEn ? `Alternative dates — ${d.requestNo}` : `這幾天可以開課 — ${d.requestNo}`,
    html,
  });
}

/**
 * 婉拒。
 *
 * **一定要附上最近可預約的場次**——不讓人空手離開。一個被婉拒但看到「可是
 * 這幾場還有位子」的客人，跟一個只收到「很抱歉」的客人，回頭率差很多。
 */
export async function sendRequestDeclinedEmail(d: RequestEmailData & {
  reason?: string;
  upcoming: { date: string; time: string; slug: string }[];
}) {
  const isEn = d.locale === "en";
  const list = d.upcoming.length > 0
    ? `<p style="font-size:14px;color:#3D4A42;margin-top:16px;">${isEn ? "These sessions still have places:" : "這幾場還有位子："}</p>` +
      d.upcoming.map(u => `<p style="margin:6px 0;"><a href="${BASE_URL}${isEn ? "/en" : ""}/experiences/${u.slug}" style="color:#5B7B5A;">${escapeHtml(u.date)} ${escapeHtml(u.time)}</a></p>`).join("")
    : `<p style="font-size:14px;color:#5A5A52;margin-top:16px;">${isEn ? "Get in touch and we'll find another date together." : "再跟我們聯絡，我們一起找別的時間。"}</p>`;

  const reason = d.reason
    ? `<p style="font-size:14px;color:#5A5A52;">${escapeHtml(d.reason)}</p>`
    : "";

  const html = isEn
    ? requestShell("We can't open that date", `Reference ${escapeHtml(d.requestNo)} — sorry about this.`, reason + list, "Thanks for asking — it genuinely helps us plan.", "en")
    : requestShell("這一天沒辦法開課", `編號 ${escapeHtml(d.requestNo)}，很抱歉。`, reason + list, "還是謝謝你問我們——知道有人想來，對我們排課很有幫助。");

  await getResend().emails.send({
    from: FROM, to: d.contactEmail,
    subject: isEn ? `About your request — ${d.requestNo}` : `關於你的開課申請 — ${d.requestNo}`,
    html,
  });
}

/**
 * 業主端的待審彙整。
 *
 * 沒有這封信，這個功能會在忙起來的那週死掉——不是因為做壞了，是因為沒人
 * 記得去看後台。**無項目時不寄**：每天一封「今天沒事」的信，兩週後就沒人看了。
 */
export async function sendAdminRequestDigest(items: {
  requestNo: string; experienceName: string; date: string; time: string;
  headcount: number; waitingHours: number;
}[]) {
  if (items.length === 0) return;

  const rows = items.map(i =>
    `<tr>
      <td style="padding:6px 10px;border:1px solid #ddd;">${escapeHtml(i.requestNo)}</td>
      <td style="padding:6px 10px;border:1px solid #ddd;">${escapeHtml(i.experienceName)}</td>
      <td style="padding:6px 10px;border:1px solid #ddd;">${escapeHtml(i.date)} ${escapeHtml(i.time)}</td>
      <td style="padding:6px 10px;border:1px solid #ddd;">${i.headcount} 人</td>
      <td style="padding:6px 10px;border:1px solid #ddd;color:${i.waitingHours >= 48 ? "#C2410C" : "#5A5A52"};">已等 ${i.waitingHours} 小時</td>
    </tr>`).join("");

  const html = requestShell(
    `有 ${items.length} 筆開課申請還沒回覆`,
    "客人收到的承諾是「兩個工作天內回覆」。",
    `<table style="border-collapse:collapse;font-size:13px;">
      <tr style="background:#faf8f4;">
        <th style="padding:8px;border:1px solid #ddd;">編號</th>
        <th style="padding:8px;border:1px solid #ddd;">體驗</th>
        <th style="padding:8px;border:1px solid #ddd;">希望日期</th>
        <th style="padding:8px;border:1px solid #ddd;">人數</th>
        <th style="padding:8px;border:1px solid #ddd;">等待</th>
      </tr>${rows}
    </table>`,
    `後台審核：${BASE_URL}/admin/experiences/requests`,
  );

  await getResend().emails.send({
    from: FROM, to: ADMIN,
    subject: `【待回覆】${items.length} 筆開課申請`,
    html,
  });
}
