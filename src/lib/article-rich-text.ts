/**
 * 文章 rich text 內文的純函式（openspec change `article-content-upgrade`）。
 *
 * 不 import Sanity、不 import React：全部是資料進、資料出，方便單元測試。
 * 算繪在 `src/components/article/RichTextBody.tsx`。
 */

import { linkifyParagraph, type LinkableName } from "@/lib/article-links";

// ─── 型別：只描述 schema 允許的東西（design D2） ─────────────────────────────

export interface RichSpan {
  _type:  "span";
  _key?:  string;
  text:   string;
  marks?: string[];
}

export interface RichMarkDef {
  _type: string;
  _key:  string;
  href?: string;
}

export interface RichTextBlock {
  _type:     "block";
  _key?:     string;
  style?:    string;
  listItem?: "bullet" | "number";
  level?:    number;
  children:  RichSpan[];
  markDefs?: RichMarkDef[];
}

export interface RichImage {
  _type:    "image";
  _key?:    string;
  url?:     string;
  width?:   number;
  height?:  number;
  alt?:     string;
  caption?: string;
}

export interface RichTable {
  _type:         "simpleTable";
  _key?:         string;
  caption?:      string;
  hasHeaderRow?: boolean;
  rows?:         { _key?: string; cells?: string[] }[];
}

export type RichNode = RichTextBlock | RichImage | RichTable;

/** 段落內文的兩種格式 */
export type SectionContent =
  | { kind: "rich";  blocks: RichNode[] }
  | { kind: "plain"; paragraphs: string[] };

export interface SectionSource {
  body?:         RichNode[] | null;
  bodyEn?:       RichNode[] | null;
  paragraphs?:   string[] | null;
  paragraphsEn?: string[] | null;
}

// ─── 取內文（design D1） ───────────────────────────────────────────────────

function blockText(block: RichTextBlock): string {
  return (block.children ?? []).map(c => c.text ?? "").join("");
}

/** rich text 有沒有實際內容。Studio 清空後可能留下一個空白段落，那不算有內容 */
export function hasRichContent(blocks: RichNode[] | null | undefined): blocks is RichNode[] {
  if (!blocks || blocks.length === 0) return false;
  return blocks.some(node =>
    node._type === "block" ? blockText(node).trim().length > 0 : true,
  );
}

function hasParagraphs(list: string[] | null | undefined): list is string[] {
  return !!list && list.some(p => p.trim().length > 0);
}

/**
 * 挑出這個段落在這個語言要顯示的內文。
 *
 * 中文：body → paragraphs。
 * 英文：bodyEn → paragraphsEn → body → paragraphs——先找英文內容（不管哪種格式），
 * 都沒有才退回中文。否則中文改用 rich text、英文還是舊欄位時，英文頁會掉回中文。
 */
export function sectionContent(section: SectionSource, isEn: boolean): SectionContent {
  if (isEn) {
    if (hasRichContent(section.bodyEn))     return { kind: "rich",  blocks: section.bodyEn };
    if (hasParagraphs(section.paragraphsEn)) return { kind: "plain", paragraphs: section.paragraphsEn };
  }
  if (hasRichContent(section.body))     return { kind: "rich",  blocks: section.body };
  if (hasParagraphs(section.paragraphs)) return { kind: "plain", paragraphs: section.paragraphs };
  return { kind: "plain", paragraphs: [] };
}

// ─── 轉純文字給結構化資料（design D5） ───────────────────────────────────────

/**
 * 內文轉成純文字段落：給 FAQPage 用，不帶任何連結標記。
 * 一般區塊與清單項目各一行；表格每列一行、儲存格以「 / 」相連；圖片略過。
 */
export function contentToPlainParagraphs(content: SectionContent): string[] {
  if (content.kind === "plain") return content.paragraphs;

  const lines: string[] = [];
  for (const node of content.blocks) {
    if (node._type === "block") {
      const text = blockText(node).trim();
      if (text) lines.push(text);
    } else if (node._type === "simpleTable") {
      for (const row of node.rows ?? []) {
        const text = (row.cells ?? []).map(c => c.trim()).filter(Boolean).join(" / ");
        if (text) lines.push(text);
      }
    }
  }
  return lines;
}

// ─── 自動連結延伸到 rich text（design D3） ────────────────────────────────────

/**
 * 對 rich text 裡**沒有手動連結**的文字套用 `linkifyParagraph`（電話、體驗名稱）。
 *
 * - `linked` 與純文字段落共用同一個 Set，「體驗名稱全文只連第一次」跨格式成立
 * - 手動連結裡的文字原封不動，不會出現連結套連結
 * - 粗體、斜體等標記保留在拆開的每個片段上
 * - 不修改傳入的資料
 */
export function linkifyRichBlocks(
  blocks: RichNode[],
  names: LinkableName[],
  linked: Set<string>,
): RichNode[] {
  return blocks.map((node, blockIndex) => {
    if (node._type !== "block") return node;

    const markDefs = [...(node.markDefs ?? [])];
    const manualLinks = new Set(markDefs.filter(d => d._type === "link").map(d => d._key));
    const blockKey = node._key ?? `b${blockIndex}`;
    let autoCount = 0;
    let changed = false;

    const children: RichSpan[] = [];
    (node.children ?? []).forEach((span, spanIndex) => {
      const marks = span.marks ?? [];
      if (span._type !== "span" || marks.some(m => manualLinks.has(m))) {
        children.push(span);
        return;
      }

      const segments = linkifyParagraph(span.text ?? "", names, linked);
      if (segments.length === 1 && typeof segments[0] === "string") {
        children.push(span);
        return;
      }

      changed = true;
      const spanKey = span._key ?? `s${spanIndex}`;
      segments.forEach((seg, i) => {
        if (typeof seg === "string") {
          children.push({ ...span, _key: `${spanKey}-${i}`, text: seg, marks });
        } else {
          const defKey = `auto-${blockKey}-${autoCount++}`;
          markDefs.push({ _type: "link", _key: defKey, href: seg.href });
          children.push({ ...span, _key: `${spanKey}-${i}`, text: seg.text, marks: [...marks, defKey] });
        }
      });
    });

    return changed ? { ...node, children, markDefs } : node;
  });
}

// ─── 連結（design D4） ──────────────────────────────────────────────────────

export type LinkKind = "internal" | "plain" | "external";

/** `/` 開頭（但不是 `//` 開頭）是站內；tel／mailto 是一般連結；其餘是外部網站 */
export function linkKind(href: string): LinkKind {
  if (href.startsWith("/") && !href.startsWith("//")) return "internal";
  if (/^(tel|mailto):/i.test(href)) return "plain";
  return "external";
}

/** 站內連結在英文頁加 `/en`；已經是 `/en` 開頭的不重複加，其他種類原樣回傳 */
export function localizeHref(href: string, isEn: boolean): string {
  if (!isEn || linkKind(href) !== "internal") return href;
  if (/^\/en(?:[/?#]|$)/.test(href)) return href;
  return href === "/" ? "/en" : `/en${href}`;
}

// ─── 文末推薦茶葉（design D6） ──────────────────────────────────────────────

/**
 * 依文章填的產品代稱挑出要顯示的茶：保留填寫順序、去重、查不到就略過。
 * `products` 應只含上架中的茶（`getProducts()`），所以下架的也會被略過。
 */
export function resolveRelatedProducts<T extends { slug?: string }>(
  slugs: string[] | null | undefined,
  products: T[],
): T[] {
  if (!slugs || slugs.length === 0) return [];
  const bySlug = new Map(products.filter(p => p.slug).map(p => [p.slug as string, p]));
  const seen = new Set<string>();
  const result: T[] = [];
  for (const raw of slugs) {
    const slug = raw?.trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const product = bySlug.get(slug);
    if (product) result.push(product);
  }
  return result;
}
