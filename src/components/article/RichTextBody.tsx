import Image from "next/image";
import Link from "next/link";
import { PortableText, type PortableTextComponents } from "@portabletext/react";

import {
  linkKind,
  localizeHref,
  type RichImage,
  type RichNode,
  type RichTable,
} from "@/lib/article-rich-text";

/**
 * 內文連結：用 green-ink（#58745F）而不是 tea-green（#7D9B84）。
 * 後者當文字在米白上只有 2.85，讀者根本看不出那是連結。
 */
export const INLINE_LINK =
  "text-tea-green-ink underline underline-offset-2 decoration-tea-green-pale " +
  "hover:decoration-tea-green-ink transition-colors duration-base ease-standard";

// 內文一律 tea-text-muted：tea-text-light 在米白上只有 3.43，低於 AA（見詳細頁註解）
const BODY_TEXT = "text-body text-tea-text-muted leading-relaxed";

function components(isEn: boolean): PortableTextComponents {
  return {
    block: {
      normal: ({ children }) => <p className={BODY_TEXT}>{children}</p>,
      h3: ({ children }) => (
        <h3 className="font-serif text-body-lg font-semibold text-tea-text pt-2 tracking-display">{children}</h3>
      ),
    },
    list: {
      bullet: ({ children }) => (
        <ul className={`${BODY_TEXT} list-disc pl-6 space-y-2 marker:text-tea-green-ink`}>{children}</ul>
      ),
      number: ({ children }) => (
        <ol className={`${BODY_TEXT} list-decimal pl-6 space-y-2 marker:text-tea-green-ink`}>{children}</ol>
      ),
    },
    listItem: ({ children }) => <li className="pl-1">{children}</li>,
    marks: {
      strong: ({ children }) => <strong className="font-semibold text-tea-text">{children}</strong>,
      em:     ({ children }) => <em>{children}</em>,
      link: ({ value, children }) => {
        const raw = typeof value?.href === "string" ? value.href : "";
        if (!raw) return <>{children}</>;
        const kind = linkKind(raw);
        if (kind === "internal") {
          return <Link href={localizeHref(raw, isEn)} className={INLINE_LINK}>{children}</Link>;
        }
        if (kind === "plain") {
          // tel:／mailto: 不走 next/link——它們不是路由
          return <a href={raw} className={INLINE_LINK}>{children}</a>;
        }
        return (
          <a href={raw} target="_blank" rel="noopener noreferrer" className={INLINE_LINK}>
            {children}
          </a>
        );
      },
    },
    types: {
      image: ({ value }: { value: RichImage }) => {
        if (!value?.url) return null;
        // Sanity 有尺寸就照原比例排版；沒有就退回 16:9，至少不會跳版
        const width  = value.width  ?? 1600;
        const height = value.height ?? 900;
        return (
          <figure>
            <Image
              src={value.url}
              alt={value.alt ?? ""}
              width={width}
              height={height}
              loading="lazy"
              sizes="(max-width: 768px) 100vw, 768px"
              className="w-full h-auto rounded-2xl bg-tea-cream"
            />
            {value.caption && (
              <figcaption className="text-caption text-tea-text-muted mt-2.5">{value.caption}</figcaption>
            )}
          </figure>
        );
      },
      simpleTable: ({ value }: { value: RichTable }) => {
        const rows = (value?.rows ?? []).filter(r => (r.cells ?? []).length > 0);
        if (rows.length === 0) return null;
        const hasHeader = value.hasHeaderRow !== false && rows.length > 1;
        const [head, ...rest] = rows;
        const bodyRows = hasHeader ? rest : rows;
        return (
          // 手機寬度下表格可以橫向捲動，不撐破整頁版面
          <div className="overflow-x-auto rounded-2xl border border-tea-green-pale">
            <table className="w-full min-w-[28rem] border-collapse text-left text-body text-tea-text-muted">
              {value.caption && (
                <caption className="caption-bottom text-caption text-tea-text-muted px-4 py-2.5 text-left">
                  {value.caption}
                </caption>
              )}
              {hasHeader && (
                <thead className="bg-tea-cream">
                  <tr>
                    {(head.cells ?? []).map((cell, i) => (
                      <th key={i} scope="col" className="px-4 py-2.5 font-semibold text-tea-text border-b border-tea-green-pale">
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {bodyRows.map((row, r) => (
                  <tr key={row._key ?? r} className="border-b border-tea-green-pale/60 last:border-b-0">
                    {(row.cells ?? []).map((cell, i) => (
                      <td key={i} className="px-4 py-2.5 align-top">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      },
    },
  };
}

/**
 * 段落的 rich text 內文。
 *
 * 傳進來的 blocks 應該已經過 `linkifyRichBlocks`（電話、體驗名稱的自動連結），
 * 這裡只負責算繪。
 */
export default function RichTextBody({ blocks, isEn }: { blocks: RichNode[]; isEn: boolean }) {
  return (
    <div className="space-y-4">
      <PortableText value={blocks} components={components(isEn)} />
    </div>
  );
}
