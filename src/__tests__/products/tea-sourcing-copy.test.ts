import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { getTeaProcess } from "@/data/tea-process";

/**
 * 茶葉來源的文案不變量。
 *
 * 起因（2026-12-17）：`/products` 的搜尋摘要寫「每一款都來自自家茶園」，首頁摘要與
 * llms.txt 把紅烏龍、四季春列進「自產自銷」。實際上這兩款來自合作茶農
 * （台東鹿野、南投名間；店主 2026-07-25 回覆，見 docs/owner-source-quotes.md §3A）。
 * 搜尋摘要與 llms.txt 是 AI 檢索器原樣引用的來源，型別、lint、build 都抓不到這種錯。
 *
 * 規則：「自產自銷／自家茶園／親手種」這類宣稱只能接自家三款。
 * 一句話裡如果同時出現這類宣稱與紅烏龍／四季春，同一句必須講明「合作茶農」；
 * 也不能用「每一款／全部／it all／every tea」把五款包進去。
 */

const root = (p: string) => join(__dirname, "../../../", p);
const read = (p: string) => readFileSync(root(p), "utf8");

function flatten(o: unknown, out: string[] = []): string[] {
  if (typeof o === "string") out.push(o);
  else if (Array.isArray(o)) o.forEach(v => flatten(v, out));
  else if (o && typeof o === "object") Object.values(o).forEach(v => flatten(v, out));
  return out;
}

/** 對外文案來源：兩個語系的訊息檔、llms.txt、首頁 JSON-LD */
function copySources(): { name: string; text: string }[] {
  return [
    ...flatten(JSON.parse(read("messages/zh.json"))).map(text => ({ name: "messages/zh.json", text })),
    ...flatten(JSON.parse(read("messages/en.json"))).map(text => ({ name: "messages/en.json", text })),
    { name: "public/llms.txt", text: read("public/llms.txt") },
    { name: "src/app/page.tsx", text: read("src/app/page.tsx") },
  ];
}

/** 以句號、分號、換行切句；英文以「. 」切 */
const sentences = (s: string) => s.split(/[。；;！？!?\n]|\.\s/).map(x => x.trim()).filter(Boolean);

const OWN_CLAIM = /自產自銷|自家茶園|自家種|grow(n)?[^.;]{0,40}ourselves|(growing|selling)[^.;]{0,20}our own|our own (tea )?garden|family garden|grown, crafted and sold/i;
const PARTNER_TEA = /紅烏龍|四季春|red oolong|four seasons spring/i;
const PARTNER_WORD = /合作茶農|partner grower/i;
const SWEEPING = /每一款|全部|所有茶|every tea|it all|all of our teas/i;

describe("茶葉來源：資料本身", () => {
  it("紅烏龍、四季春是合作茶農；高山烏龍、金萱、蜜香紅茶是自家茶園", () => {
    expect(getTeaProcess("redOolong").sourcing).toBe("partner");
    expect(getTeaProcess("sijichun").sourcing).toBe("partner");
    expect(getTeaProcess("oolong").sourcing).toBe("own");
    expect(getTeaProcess("jinxuan").sourcing).toBe("own");
    expect(getTeaProcess("black").sourcing).toBe("own");
  });
});

describe("茶葉來源：對外文案", () => {
  it("同一句裡把紅烏龍／四季春跟自產自銷放在一起時，必須講明合作茶農", () => {
    const bad = copySources().flatMap(({ name, text }) =>
      sentences(text)
        .filter(s => OWN_CLAIM.test(s) && PARTNER_TEA.test(s) && !PARTNER_WORD.test(s))
        .map(s => `${name}: ${s}`),
    );
    expect(bad).toEqual([]);
  });

  it("不能用「每一款／全部／it all」把五款都說成自家的", () => {
    const bad = copySources().flatMap(({ name, text }) =>
      sentences(text)
        .filter(s => OWN_CLAIM.test(s) && SWEEPING.test(s))
        .map(s => `${name}: ${s}`),
    );
    expect(bad).toEqual([]);
  });

  it("英文不再寫 No middlemen", () => {
    const en = flatten(JSON.parse(read("messages/en.json"))).join("\n");
    expect(en).not.toMatch(/no middlemen/i);
  });

  it("出貨說明講自家出貨，不講自家茶園直送（五款都適用）", () => {
    const zh = findKey(JSON.parse(read("messages/zh.json")), "dispatchNote");
    const en = findKey(JSON.parse(read("messages/en.json")), "dispatchNote");
    expect(zh).toContain("自家出貨");
    expect(zh).not.toContain("自家茶園");
    expect(en).not.toMatch(/own (tea )?garden/i);
  });

  it("茶葉系列頁的搜尋摘要兩個語系都講明合作茶農", () => {
    const zh = JSON.parse(read("messages/zh.json")).products.meta.description as string;
    const en = JSON.parse(read("messages/en.json")).products.meta.description as string;
    expect(zh).toMatch(/合作茶農/);
    expect(zh).toMatch(/紅烏龍/);
    expect(zh).toMatch(/四季春/);
    expect(en).toMatch(/partner growers/i);
  });

  it("llms.txt 中英都標出合作茶農", () => {
    const llms = read("public/llms.txt");
    expect(llms).toMatch(/合作茶農的紅烏龍（台東鹿野）與四季春（南投名間）/);
    expect(llms).toMatch(/from partner growers/);
  });
});

function findKey(o: unknown, key: string): string {
  if (o && typeof o === "object") {
    for (const [k, v] of Object.entries(o)) {
      if (k === key && typeof v === "string") return v;
      const hit = findKey(v, key);
      if (hit) return hit;
    }
  }
  return "";
}
