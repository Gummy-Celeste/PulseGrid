/**
 * D1 薄封装。D1 单语句最多 100 个绑定参数 → IN 列表必须分块。
 */
export interface QueryWithMeta<T> {
  results: T[];
  rowsRead: number;
}

export async function all<T>(db: D1Database, sql: string, params: unknown[] = []): Promise<T[]> {
  const res = await db.prepare(sql).bind(...params).all<T>();
  return res.results ?? [];
}

export async function allWithMeta<T>(db: D1Database, sql: string, params: unknown[] = []): Promise<QueryWithMeta<T>> {
  const res = await db.prepare(sql).bind(...params).all<T>();
  const meta = res.meta as { rows_read?: number } | undefined;
  return {
    results: res.results ?? [],
    rowsRead: meta?.rows_read ?? (res.results?.length ?? 0)
  };
}

export async function first<T>(db: D1Database, sql: string, params: unknown[] = []): Promise<T | null> {
  return (await db.prepare(sql).bind(...params).first<T>()) ?? null;
}

export function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(',');

/** 分块执行 `... WHERE col IN (...)` 并合并结果；每块 ≤ 80 参数（预留非 IN 参数空间） */
export async function allIn<T>(
  db: D1Database,
  buildSql: (ph: string) => string,
  ids: readonly (string | number)[],
  extraParams: unknown[] = [],
  size = 80
): Promise<T[]> {
  if (ids.length === 0) return [];
  const groups = await Promise.all(
    chunk(ids, size).map((part) => all<T>(db, buildSql(placeholders(part.length)), [...part, ...extraParams]))
  );
  return groups.flat();
}

export async function allInWithMeta<T>(
  db: D1Database,
  buildSql: (ph: string) => string,
  ids: readonly (string | number)[],
  extraParams: unknown[] = [],
  size = 80
): Promise<QueryWithMeta<T>> {
  if (ids.length === 0) return { results: [], rowsRead: 0 };
  const groups = await Promise.all(
    chunk(ids, size).map((part) => allWithMeta<T>(db, buildSql(placeholders(part.length)), [...part, ...extraParams]))
  );
  return {
    results: groups.flatMap((g) => g.results),
    rowsRead: groups.reduce((acc, g) => acc + g.rowsRead, 0)
  };
}

export const nowIso = () => new Date().toISOString();
