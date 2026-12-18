import { sanityFetch } from "@/sanity/client";
import {
  ALL_ARTICLES_QUERY,
  ARTICLE_BY_SLUG_QUERY,
  ARTICLES_FOR_EXPERIENCE_QUERY,
} from "@/sanity/queries";
import { articleCategory, type ArticleCategory } from "@/lib/article-paths";
import type { RichNode } from "@/lib/article-rich-text";

/**
 * 茶知識文章的讀取層。
 *
 * 沒有靜態備援（不像 experiences 的 FALLBACK_CONTENT）——文章完全由 Sanity
 * 產生，Sanity 掛掉時列表為空、單篇 404，而不是顯示過時的硬編內容。
 */

export interface ArticleSection {
  /** Sanity 陣列項目的 key。當段落錨點用：插入新段落時不會讓其他段的錨點位移 */
  _key?:         string;
  heading:       string;
  headingEn?:    string;
  /** rich text 內文（新文章用這個）。顯示順序見 article-rich-text.ts 的 sectionContent */
  body?:         RichNode[] | null;
  bodyEn?:       RichNode[] | null;
  /** 純文字內文，只為 2026-12 以前的文章保留 */
  paragraphs?:   string[] | null;
  paragraphsEn?: string[] | null;
}

export interface ArticleSummary {
  slug:             string;
  /** 未填＝茶知識（見 article-paths.ts 的 articleCategory） */
  category?:        string | null;
  title:            string;
  titleEn?:         string;
  excerpt:          string;
  excerptEn?:       string;
  coverImage:       string | null;
  coverImageAlt?:   string;
  coverImageAltEn?: string;
  publishedAt:      string;
  updatedAt?:       string;
}

export interface Article extends ArticleSummary {
  keywords?:   string[];
  keywordsEn?: string[];
  sections:    ArticleSection[];
  /** 文末推薦的茶葉：產品網址代稱，顯示時只留上架中的（resolveRelatedProducts） */
  relatedProducts?: string[] | null;
  relatedExperiences?: {
    slug:       string;
    name:       string;
    nameEn?:    string;
    coverImage: string | null;
  }[];
}

/**
 * 已發布文章。給分類時只回那一區的。
 *
 * 分類在這裡篩而不是寫進 GROQ：同一句查詢只佔一筆快取，列表頁、sitemap、
 * 兩個分類共用，不會因為多一個參數就多一份要清的快取
 */
export async function getArticles(category?: ArticleCategory): Promise<ArticleSummary[]> {
  let all: ArticleSummary[];
  try {
    all = (await sanityFetch<ArticleSummary[]>(ALL_ARTICLES_QUERY)) ?? [];
  } catch {
    return [];
  }
  return category ? all.filter(a => articleCategory(a) === category) : all;
}

export async function getArticle(slug: string): Promise<Article | null> {
  try {
    return (await sanityFetch<Article>(ARTICLE_BY_SLUG_QUERY, { slug })) ?? null;
  } catch {
    return null;
  }
}

/** 某款體驗的相關文章。查不到或 Sanity 出問題時回空陣列，呼叫端不顯示任何東西 */
export async function getArticlesForExperience(slug: string): Promise<ArticleSummary[]> {
  try {
    return (await sanityFetch<ArticleSummary[]>(ARTICLES_FOR_EXPERIENCE_QUERY, { slug })) ?? [];
  } catch {
    return [];
  }
}

/** 依語系挑欄位。英文缺漏時退回中文——寧可顯示中文，也不要空白 */
export function pick(zh: string, en: string | undefined, isEn: boolean): string {
  return isEn ? (en || zh) : zh;
}

export function pickList(zh: string[], en: string[] | undefined, isEn: boolean): string[] {
  return isEn && en && en.length > 0 ? en : zh;
}
