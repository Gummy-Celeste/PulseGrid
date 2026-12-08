import type { AlertStatus, AlertType, Category, SentimentLabel, Severity, SourceId } from '$lib/api/types';

/* ── 数据源元信息（名称 / 简称 / 平台色板序号 data-plat） ───────────────── */
export const SOURCE_META: Record<SourceId, { name: string; short: string; plat: number }> = {
  thepaper: { name: '澎湃新闻', short: '澎湃', plat: 1 },
  baidu: { name: '百度热搜', short: '百度', plat: 2 },
  weibo: { name: '微博热搜', short: '微博', plat: 3 },
  zhihu: { name: '知乎热榜', short: '知乎', plat: 4 },
  kr36: { name: '36氪', short: '36氪', plat: 5 },
  ithome: { name: 'IT之家', short: 'IT之家', plat: 6 },
  chinanews: { name: '中国新闻网', short: '中新网', plat: 7 },
  bbc: { name: 'BBC News', short: 'BBC', plat: 8 },
  hackernews: { name: 'Hacker News', short: 'HN', plat: 9 }
};
export const SOURCE_IDS = Object.keys(SOURCE_META) as SourceId[];

export const sourceName = (id: string) => SOURCE_META[id as SourceId]?.name ?? id;
export const sourceShort = (id: string) => SOURCE_META[id as SourceId]?.short ?? id;
export const sourcePlat = (id: string) => SOURCE_META[id as SourceId]?.plat ?? 0;

export const CATEGORY_LABEL: Record<Category, string> = {
  society: '社会',
  politics: '时政',
  finance: '财经',
  tech: '科技',
  entertainment: '娱乐',
  sports: '体育',
  world: '国际',
  other: '其他'
};

export const SENTIMENT_LABEL: Record<SentimentLabel, string> = { negative: '负面', neutral: '中性', positive: '正面' };

export const ALERT_TYPE_LABEL: Record<AlertType, string> = {
  burst_spike: '热度爆发',
  rank_velocity: '排名跃升',
  cross_platform: '跨平台共振',
  sentiment_shock: '负面骤升'
};

export const ALERT_TYPE_HINT: Record<AlertType, string> = {
  burst_spike: 'Modified Z-Score / EWMA 残差',
  rank_velocity: '排名跃升 ≥15 位或空降 Top 5',
  cross_platform: '2 小时内 ≥3 平台同时上榜',
  sentiment_shock: 'Top 20% 高热事件负面占比突增'
};

export const STATUS_LABEL: Record<AlertStatus, string> = { active: '活跃', acknowledged: '已确认', resolved: '已解决' };
export const SEVERITY_ORDER: Severity[] = ['P1', 'P2', 'P3'];

/* ── 数字 / 时间 / 体量格式化（全部配合 tabular-nums 使用） ───────────────── */
const intFmt = new Intl.NumberFormat('en-US');
export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? '—' : intFmt.format(Math.round(n)));

export function fmtCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(abs >= 1e6 ? 0 : 1)} 万`;
  return intFmt.format(Math.round(n));
}

export function fmtPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

export function fmtDelta(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;
}

export const deltaDir = (n: number | null | undefined): 'up' | 'down' | 'flat' => (n === null || n === undefined || Math.abs(n) < 0.5 ? 'flat' : n > 0 ? 'up' : 'down');

export function fmtBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(2)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`;
}

export function relTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return '刚刚';
  if (s < 3600) return `${Math.round(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.round(s / 3600)} 小时前`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} 天前`;
  return absDate(iso);
}

const dtFmt = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const dateFmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
const fullFmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export const absDateTime = (iso: string | null | undefined) => (iso && !Number.isNaN(Date.parse(iso)) ? dtFmt.format(new Date(iso)) : '—');
export const absDate = (iso: string | null | undefined) => (iso && !Number.isNaN(Date.parse(iso)) ? dateFmt.format(new Date(iso)) : '—');
export const absFull = (iso: string | null | undefined) => (iso && !Number.isNaN(Date.parse(iso)) ? fullFmt.format(new Date(iso)) : '—');

/** 情感得分 → 极性条三段占比（用于 .senti 的 --neg / --neu / --pos） */
export function sentimentSegments(score: number): { neg: number; neu: number; pos: number } {
  const s = Math.max(-1, Math.min(1, score));
  const neg = Math.max(0, -s);
  const pos = Math.max(0, s);
  const neu = Math.max(0.12, 1 - Math.abs(s));
  return { neg: Math.round(neg * 100) / 100 || 0.001, neu: Math.round(neu * 100) / 100, pos: Math.round(pos * 100) / 100 || 0.001 };
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
