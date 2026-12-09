/**
 * 查询词 → FTS5 MATCH 表达式。
 * Worker 内没有 jieba；这里用 V8 内置的 Intl.Segmenter（ICU 词典分词）对中文切词，
 * 与容器侧 jieba 的 cut_for_search 产出大体一致。每个词做前缀匹配并以 AND 连接。
 * 若 FTS 无命中，调用方会回退到 LIKE 查询兜底。
 */
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });

export function tokenizeQuery(q: string, maxTokens = 8): string[] {
  const tokens: string[] = [];
  for (const seg of segmenter.segment(q.normalize('NFKC').toLowerCase())) {
    if (!seg.isWordLike) continue;
    const t = seg.segment.trim();
    if (t) tokens.push(t);
    if (tokens.length >= maxTokens) break;
  }
  return tokens;
}

export function toFtsMatch(q: string): string | null {
  const tokens = tokenizeQuery(q);
  if (tokens.length === 0) return null;
  // 双引号包裹以转义 FTS5 运算符；内部双引号加倍
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' AND ');
}

/** LIKE 兜底：转义通配符 */
export function toLikePattern(q: string): string {
  return `%${q.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}
