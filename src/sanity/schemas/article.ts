import { defineArrayMember, defineField, defineType } from "sanity";

/**
 * 攻略文章（茶知識與阿里山・梅山旅遊共用）。
 *
 * 結構是「段落＝小標＋內文」：`/alishan-tea` 與萬鷺朝鳳攻略都驗證過，
 * 問句小標＋數段內文對搜尋與 AI 引用有效，而且錨點、段落配圖、FAQPage 都綁在
 * 段落與小標上（見 openspec change `article-content-upgrade` design D1）。
 *
 * 內文有兩種格式：
 *   - `body`／`bodyEn`：rich text（PortableText），可放連結、清單、表格、圖片。**新文章用這個**
 *   - `paragraphs`／`paragraphsEn`：純文字，只為 2026-12 以前的文章保留，網站照常顯示
 * 兩種都填時網站顯示 rich text。
 */

/** 段落內文用的 rich text：只開放攻略文真的需要的東西（design D2） */
function richTextField(name: string, title: string, description: string) {
  return defineField({
    name,
    title,
    type: "array",
    description,
    of: [
      defineArrayMember({
        type: "block",
        styles: [
          { title: "內文", value: "normal" },
          { title: "小標", value: "h3" },
        ],
        lists: [
          { title: "項目清單", value: "bullet" },
          { title: "編號清單", value: "number" },
        ],
        marks: {
          decorators: [
            { title: "粗體", value: "strong" },
            { title: "斜體", value: "em" },
          ],
          annotations: [
            defineArrayMember({
              name:  "link",
              title: "連結",
              type:  "object",
              fields: [
                defineField({
                  name:        "href",
                  title:       "網址",
                  type:        "url",
                  description: "站內頁面寫 / 開頭的路徑（例如 /products/alishan-jin-xuan），英文頁會自動加 /en；也可以填 https://、tel:、mailto:",
                  validation:  (r) => r.required().uri({ allowRelative: true, scheme: ["http", "https", "tel", "mailto"] }),
                }),
              ],
            }),
          ],
        },
      }),
      defineArrayMember({
        type:    "image",
        name:    "image",
        title:   "圖片",
        options: { hotspot: true },
        fields: [
          defineField({
            name:        "alt",
            title:       "替代文字",
            type:        "string",
            description: "描述圖片內容，給讀螢幕的人與搜尋引擎看（英文內文裡的圖片請寫英文）",
            validation:  (r) => r.required(),
          }),
          defineField({ name: "caption", title: "圖說（選填）", type: "string" }),
        ],
      }),
      defineArrayMember({
        type:  "object",
        name:  "simpleTable",
        title: "表格",
        fields: [
          defineField({ name: "caption", title: "表格說明（選填）", type: "string" }),
          defineField({
            name:         "hasHeaderRow",
            title:        "第一列是表頭",
            type:         "boolean",
            initialValue: true,
          }),
          defineField({
            name:       "rows",
            title:      "列",
            type:       "array",
            validation: (r) => r.required().min(1),
            of: [
              // Sanity 不允許陣列直接套陣列，所以每一列包成物件
              defineArrayMember({
                type:  "object",
                name:  "row",
                title: "列",
                fields: [
                  defineField({
                    name:       "cells",
                    title:      "儲存格",
                    type:       "array",
                    of:         [defineArrayMember({ type: "string" })],
                    validation: (r) => r.required().min(1),
                  }),
                ],
                preview: {
                  select:  { cells: "cells" },
                  prepare: ({ cells }) => ({ title: Array.isArray(cells) ? cells.join(" | ") : "" }),
                },
              }),
            ],
          }),
        ],
        preview: {
          select:  { caption: "caption" },
          prepare: ({ caption }) => ({ title: caption || "表格" }),
        },
      }),
    ],
  });
}

export const articleSchema = defineType({
  name:  "article",
  title: "攻略文章",
  type:  "document",
  fields: [
    defineField({
      name:         "category",
      title:        "分類",
      type:         "string",
      description:  "決定文章放在哪一區：茶知識 → /tea-guide/…，阿里山・梅山旅遊 → /travel/…。發布後不要再改，網址會跟著變",
      options: {
        list: [
          { title: "茶知識", value: "tea" },
          { title: "阿里山・梅山旅遊", value: "travel" },
        ],
        layout: "radio",
      },
      initialValue: "tea",
    }),
    defineField({
      name:        "slug",
      title:       "網址代稱（slug）",
      type:        "slug",
      description: "會變成 /tea-guide/你填的內容（旅遊文章是 /travel/…），只能用英文小寫與連字號",
      validation:  (r) => r.required(),
      options:     { source: "title", maxLength: 96 },
    }),
    defineField({
      name:       "title",
      title:      "標題（中文）",
      type:       "string",
      validation: (r) => r.required(),
    }),
    defineField({
      name:  "titleEn",
      title: "標題（英文）",
      type:  "string",
    }),
    defineField({
      name:        "excerpt",
      title:       "摘要（中文）",
      type:        "text",
      rows:        3,
      description: "會當作搜尋結果的描述，建議 80–120 字，前面就要講重點",
      validation:  (r) => r.required(),
    }),
    defineField({
      name:        "excerptEn",
      title:       "摘要（英文）",
      type:        "text",
      rows:        3,
      description: "留空時英文頁會退回中文摘要——建議填",
    }),
    defineField({
      name:  "coverImage",
      title: "封面圖",
      type:  "image",
      options: { hotspot: true },
    }),
    defineField({
      name:        "coverImageAlt",
      title:       "封面圖替代文字（中文）",
      type:        "string",
      description: "描述圖片內容，給讀螢幕的人與搜尋引擎看",
    }),
    defineField({
      name:  "coverImageAltEn",
      title: "封面圖替代文字（英文）",
      type:  "string",
    }),
    defineField({
      name:        "publishedAt",
      title:       "發布日期",
      type:        "datetime",
      description: "會寫進 Article 結構化資料，影響搜尋結果顯示的日期",
      validation:  (r) => r.required(),
    }),
    defineField({
      name:        "updatedAt",
      title:       "最後更新日期",
      type:        "datetime",
      description: "季節性文章每年更新後記得改這裡，搜尋引擎會知道內容是新的",
    }),
    defineField({
      name:        "keywords",
      title:       "關鍵字（中文）",
      type:        "array",
      of:          [defineArrayMember({ type: "string" })],
      description: "5–10 個就夠，寫真的有人會搜的詞，不要堆砌",
      options:     { layout: "tags" },
    }),
    defineField({
      name:    "keywordsEn",
      title:   "關鍵字（英文）",
      type:    "array",
      of:      [defineArrayMember({ type: "string" })],
      options: { layout: "tags" },
    }),
    defineField({
      name:        "sections",
      title:       "內文段落",
      type:        "array",
      description: "一個段落＝一個小標＋內文。小標請寫成讀者會問的問題",
      validation:  (r) => r.required().min(1),
      of: [
        defineArrayMember({
          type:  "object",
          name:  "section",
          title: "段落",
          // 新文章填 body，舊文章只有 paragraphs——兩個至少要有一個（design D1）
          validation: (r) =>
            r.custom((section) => {
              const s = section as { body?: unknown[]; paragraphs?: unknown[] } | undefined;
              return (s?.body?.length ?? 0) > 0 || (s?.paragraphs?.length ?? 0) > 0
                ? true
                : "請填內文（rich text）";
            }),
          fields: [
            defineField({ name: "heading",   title: "小標（中文）", type: "string", validation: (r) => r.required() }),
            defineField({ name: "headingEn", title: "小標（英文）", type: "string" }),
            richTextField("body",   "內文（中文）", "可以加粗、清單、連結、圖片、表格"),
            richTextField("bodyEn", "內文（英文）", "留空時英文頁會退回中文內文"),
            defineField({
              name:        "paragraphs",
              title:       "舊版內文（中文，純文字，一段一列）",
              type:        "array",
              description: "只為 2026-12 以前的文章保留。新文章請填上面的「內文」；兩個都填時網站顯示上面那個",
              of:          [defineArrayMember({ type: "text", rows: 4 })],
            }),
            defineField({
              name:        "paragraphsEn",
              title:       "舊版內文（英文，純文字，一段一列）",
              type:        "array",
              description: "只為既有文章保留",
              of:          [defineArrayMember({ type: "text", rows: 4 })],
            }),
          ],
          preview: { select: { title: "heading" } },
        }),
      ],
    }),
    defineField({
      name:        "relatedProducts",
      title:       "文末推薦的茶葉",
      type:        "array",
      description: "填產品網址 /products/ 後面那段，例如 alishan-high-mountain-oolong。填錯或已下架的茶不會顯示",
      of: [
        defineArrayMember({
          type:       "string",
          validation: (r) => r.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { name: "產品網址代稱" }),
        }),
      ],
    }),
    defineField({
      name:        "relatedExperiences",
      title:       "文末推薦的體驗",
      type:        "array",
      description: "文章看完之後要導去哪裡預約。挑 1–2 個就好",
      of:          [defineArrayMember({ type: "reference", to: [{ type: "experience" }] })],
    }),
  ],
  orderings: [
    { title: "發布日期（新到舊）", name: "publishedAtDesc", by: [{ field: "publishedAt", direction: "desc" }] },
  ],
  preview: {
    select: { title: "title", subtitle: "slug.current", media: "coverImage" },
  },
});
