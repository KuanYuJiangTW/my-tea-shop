import { describe, it, expect } from "vitest";
import { createSchema } from "sanity";

import { schemas } from "@/sanity/schemas";

// Studio 的 schema 有錯時，業主一登入就看到錯誤畫面、什麼都不能編輯——
// 而且要登入後才看得到，本機與 CI 都不會發現。`sanity schema validate` 在本機
// （Node 24）會因 jsdom 的 ESM 問題起不來（2026-12-18），所以直接呼叫 Studio
// 開機時用的 `createSchema`。
//
// 注意：`@sanity/schema/_internal` 的 `validateSchema` 單獨呼叫時**什麼都不報**
// （欄位型別改成不存在的名字也是空結果，2026-12-18 反向驗證過），不能拿來當這個檢查。
//
// 背景：article-content-upgrade（2026-12-18）在文章段落加了 rich text、表格與圖片，
// 是 schema 有史以來最大的一次改動。

interface SchemaWithValidation {
  _validation?: Array<{
    path:     Array<{ name?: string; kind?: string }>;
    problems: Array<{ severity: string; message: string }>;
  }>;
}

describe("Sanity schema", () => {
  it("Studio 編譯得起來，且沒有 error 等級的問題", () => {
    // 型別引用錯誤（例如欄位型別寫成不存在的名字）會在這裡直接拋錯
    const schema = createSchema({ name: "default", types: schemas as never }) as unknown as SchemaWithValidation;

    const errors = (schema._validation ?? []).flatMap(group =>
      group.problems
        .filter(p => p.severity === "error")
        .map(p => `${group.path.map(s => s.name ?? s.kind).join(" > ")}：${p.message}`),
    );
    expect(errors).toEqual([]);
  });
});
