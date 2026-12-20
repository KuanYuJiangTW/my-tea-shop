#!/usr/bin/env node
// 把全站三支字型從 Google Fonts 下載進 repo，產生自架用的 CSS 與 preload 清單。
//
// 為什麼不再用 next/font/google：它在「每次 build」都去 fonts.googleapis.com／fonts.gstatic.com
// 下載 221 個檔，任何一個失敗整個 build 就中斷（2026-12-19～20 一天三次，含 Vercel 預覽）。
// main 的正式部署若碰上，新版本不會上線。改成這支腳本「只在要換字型時手動跑一次」，
// 產物 commit 進 repo，build 完全不連網。
//
// 產物（都是產生的，不要手改，要改就改這支腳本再重跑）：
//   public/fonts/<slug>/*.woff2      字型檔（Google 原檔，檔名即 Google 的內容雜湊）
//   src/app/fonts.css                @font-face（unicode-range 切片與 Google 回傳完全相同）＋ fallback ＋ CSS 變數
//   src/lib/font-preloads.ts         每支字型 latin 切片的網址，layout 用來 preload（等同 next/font 的 subsets: ["latin"]）
//
// 用法：node scripts/sync-google-fonts.mjs
// 參數與 Turbopack 版 next/font/google 送出的請求一致：相同的 css2 查詢字串、相同的 UA（取自 @next/swc 二進位檔；UA 不同 Google 會回不同建置的 woff2）。

import { mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/104.0.0.0 Safari/537.36";

// fallback 的 metrics 是 next/font 依字型檔算出的值（從改用前的 build 產物原樣抄過來），
// 作用是字型還沒載完時，用系統字模擬同樣的行高與字寬，減少版面跳動。
const FONTS = [
  {
    slug: "geist",
    family: "Geist",
    query: "Geist:wght@100..900",
    variable: "--font-latin",
    fallback: { local: "Arial", ascent: "95.94%", descent: "28.16%", lineGap: "0.0%", sizeAdjust: "104.76%" },
  },
  {
    // 字重依實際用量而定：300 全站 0 處不載；600 全站 81 處要載（否則中文 semibold 是瀏覽器假造的）
    slug: "noto-sans-tc",
    family: "Noto Sans TC",
    query: "Noto+Sans+TC:wght@400;500;600;700",
    variable: "--font-sans",
    fallback: { local: "Arial", ascent: "110.73%", descent: "27.49%", lineGap: "0.0%", sizeAdjust: "104.76%" },
  },
  {
    slug: "noto-serif-tc",
    family: "Noto Serif TC",
    query: "Noto+Serif+TC:wght@400;600;700",
    variable: "--font-serif",
    fallback: { local: "Times New Roman", ascent: "95.04%", descent: "23.62%", lineGap: "0.0%", sizeAdjust: "121.11%" },
  },
];

async function fetchWithRetry(url, asBuffer) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return asBuffer ? Buffer.from(await res.arrayBuffer()) : await res.text();
    } catch (err) {
      if (attempt >= 4) throw new Error(`下載失敗 ${url}：${err.message}`);
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

async function main() {
  const cssParts = [];
  const preloads = [];
  let fileCount = 0;
  let totalBytes = 0;

  for (const font of FONTS) {
    const css = await fetchWithRetry(
      `https://fonts.googleapis.com/css2?family=${font.query}&display=swap`,
      false,
    );
    const outDir = path.join(ROOT, "public", "fonts", font.slug);
    if (existsSync(outDir)) await rm(outDir, { recursive: true });
    await mkdir(outDir, { recursive: true });

    // 同一個 URL 會被多個字重共用（可變字型），只下載一次
    const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]))];
    const local = new Map();
    const queue = [...urls];
    const workers = Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        const name = path.basename(new URL(url).pathname);
        if ([...local.values()].includes(`/fonts/${font.slug}/${name}`)) {
          throw new Error(`檔名重複：${name}`);
        }
        const buf = await fetchWithRetry(url, true);
        await writeFile(path.join(outDir, name), buf);
        local.set(url, `/fonts/${font.slug}/${name}`);
        fileCount++;
        totalBytes += buf.length;
      }
    });
    await Promise.all(workers);

    const rewritten = css.replace(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g, (_, u) => `url(${local.get(u)})`);

    // 對應 next/font 的 subsets: ["latin"]：preload 註解為 /* latin */ 的那個切片
    const latin = rewritten.match(/\/\* latin \*\/\s*@font-face\s*{[^}]*url\(([^)]+)\)/);
    if (!latin) throw new Error(`${font.family} 找不到 latin 切片`);
    preloads.push(latin[1]);

    const fb = font.fallback;
    cssParts.push(
      `/* ===== ${font.family}（${urls.length} 檔）===== */\n${rewritten.trim()}\n` +
        `@font-face {\n  font-family: '${font.family} Fallback';\n  src: local("${fb.local}");\n` +
        `  ascent-override: ${fb.ascent};\n  descent-override: ${fb.descent};\n` +
        `  line-gap-override: ${fb.lineGap};\n  size-adjust: ${fb.sizeAdjust};\n}\n`,
    );
  }

  const vars = FONTS.map((f) => `  ${f.variable}: "${f.family}", "${f.family} Fallback";`).join("\n");
  const header =
    "/* 由 scripts/sync-google-fonts.mjs 產生，不要手改。\n" +
    "   自架字型（public/fonts/），build 不連網。變數供 tailwind.config.ts 的 fontFamily 使用。 */\n";
  await writeFile(
    path.join(ROOT, "src", "app", "fonts.css"),
    `${header}\n:root {\n${vars}\n}\n\n${cssParts.join("\n")}`,
  );

  await writeFile(
    path.join(ROOT, "src", "lib", "font-preloads.ts"),
    "// 由 scripts/sync-google-fonts.mjs 產生，不要手改。\n" +
      "// 每支字型 latin 切片的網址：首屏一定用到（數字、英文、標點），layout 以 preload 提早下載。\n" +
      `export const FONT_PRELOADS = ${JSON.stringify(preloads, null, 2)} as const;\n`,
  );

  console.log(`完成：${fileCount} 個字型檔，共 ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log("preload：", preloads.join(", "));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
