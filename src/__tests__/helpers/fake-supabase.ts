/**
 * 記憶體版 Supabase（只實作路由用得到的 PostgREST 子集合）。
 *
 * 為什麼不用 mock 鏈：金流與排程的正確性靠「條件式更新」——
 * `.eq("payment_status","pending")` 之類的條件真的過濾掉列，才驗得出「重送不重複通知」
 * 「取消前一刻已付款就跳過」。mock 鏈只能驗「有沒有呼叫」。
 *
 * 用法（vi.mock 的 factory 會被提升，要用動態 import 拿同一個單例）：
 *   vi.mock("@/lib/supabase", async () => ({ supabase: (await import("../helpers/fake-supabase")).fakeDb.client }));
 *   import { fakeDb } from "../helpers/fake-supabase";
 *   beforeEach(() => fakeDb.reset());
 */

type Row = Record<string, unknown>;
type Err = { code: string; message: string } | null;
type Result<T> = { data: T; error: Err; count?: number };

function createFakeSupabase() {
  const state = {
    tables: {} as Record<string, Row[]>,
    rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
    /** 讓測試模擬某個表的寫入失敗 */
    failUpdatesOn: new Set<string>(),
    /** 讓測試模擬某個表的查詢（select）失敗 */
    failSelectsOn: new Set<string>(),
    /** 讓測試模擬某個表的新增（insert）失敗：不寫入任何列 */
    failInsertsOn: new Set<string>(),
  };

  function from(table: string) {
    const rows = (state.tables[table] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "update" | "delete" | "insert" = "select";
    let patch: Row = {};
    let inserted: Row[] = [];
    const run = (): Result<Row[]> => {
      if (op === "update" && state.failUpdatesOn.has(table)) {
        return { data: [], error: { code: "XX000", message: `simulated update failure on ${table}` } };
      }
      if (op === "select" && state.failSelectsOn.has(table)) {
        return { data: [], error: { code: "XX000", message: `simulated select failure on ${table}` } };
      }
      if (op === "insert" && state.failInsertsOn.has(table)) {
        return { data: [], error: { code: "XX000", message: `simulated insert failure on ${table}` } };
      }
      if (op === "insert") {
        rows.push(...inserted);
        return { data: inserted.map((r) => ({ ...r })), error: null, count: inserted.length };
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (op === "delete") hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length };
    };
    const q = {
      select: () => q,
      update: (p: Row) => { op = "update"; patch = p; return q; },
      delete: () => { op = "delete"; return q; },
      // 沒給 id 就補一個（對應資料表的 id 預設值）
      insert: (r: Row | Row[]) => {
        op = "insert";
        inserted = (Array.isArray(r) ? r : [r]).map((x, i) => ({ ...x, id: x.id ?? `${table}-${rows.length + i + 1}` }));
        return q;
      },
      eq: (col: string, v: unknown) => { filters.push((r) => r[col] === v); return q; },
      is: (col: string, v: unknown) => { filters.push((r) => (r[col] ?? null) === v); return q; },
      in: (col: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[col])); return q; },
      single: async (): Promise<Result<Row | null>> => {
        const res = run();
        if (res.error) return { data: null, error: res.error };
        return res.data.length === 1
          ? { data: res.data[0], error: null }
          : { data: null, error: { code: "PGRST116", message: `expected 1 row, got ${res.data.length}` } };
      },
      maybeSingle: async (): Promise<Result<Row | null>> => {
        const res = run();
        return { data: res.data[0] ?? null, error: res.error };
      },
      then<A = Result<Row[]>, B = never>(
        onOk?: ((v: Result<Row[]>) => A | PromiseLike<A>) | null,
        onErr?: ((e: unknown) => B | PromiseLike<B>) | null,
      ): Promise<A | B> {
        return Promise.resolve().then(run).then(onOk, onErr);
      },
    };
    return q;
  }

  const client = {
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args });
      if (fn === "check_rate_limit") {
        // 與正式的 check_rate_limit 同語意：在 rate_limits 表原子遞增，回傳遞增後是否仍在上限內
        // （不模擬視窗到期）。存在表裡，rateLimitReset 的 delete 才刪得到
        const rows = (state.tables.rate_limits ??= []);
        let row = rows.find((r) => r.key === args.p_key);
        if (!row) rows.push((row = { key: args.p_key, count: 0 }));
        row.count = Number(row.count) + 1;
        return { data: Number(row.count) <= Number(args.p_max), error: null };
      }
      return { data: true, error: null };
    },
  };

  return {
    state,
    client,
    reset() {
      state.tables = {};
      state.rpcCalls = [];
      state.failUpdatesOn = new Set();
      state.failSelectsOn = new Set();
      state.failInsertsOn = new Set();
    },
    table(name: string): Row[] {
      return (state.tables[name] ??= []);
    },
  };
}

export const fakeDb = createFakeSupabase();
