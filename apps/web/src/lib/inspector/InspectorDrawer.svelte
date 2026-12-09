<script lang="ts">
  import { API_BASE, apiGet, apiPatch, apiText, invalidateCache, peekCache } from '$lib/api/client';
  import { session } from '$lib/api/session.svelte';
  import type { AlertItem, AlertStatus, NewsDetail, NewsListItem, RawSnapshot, SeriesPoint, TopicDetail } from '$lib/api/types';
  import TrendChart from '$lib/charts/TrendChart.svelte';
  import {
    absFull,
    ALERT_TYPE_LABEL,
    CATEGORY_LABEL,
    fmtCompact,
    fmtInt,
    relTime,
    SENTIMENT_LABEL,
    sourceName,
    sourcePlat,
    STATUS_LABEL
  } from '$lib/format';
  import Button from '$lib/ui/Button.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import SegmentedControl from '$lib/ui/SegmentedControl.svelte';
  import SentimentBar from '$lib/ui/SentimentBar.svelte';
  import SeverityBadge from '$lib/ui/SeverityBadge.svelte';
  import Skeleton from '$lib/ui/Skeleton.svelte';
  import SlideOverDrawer from '$lib/ui/SlideOverDrawer.svelte';
  import SourceBadge from '$lib/ui/SourceBadge.svelte';
  import { goto } from '$app/navigation';
  import { inspector } from './inspector.svelte';

  type ItemTab = 'overview' | 'cross' | 'body' | 'raw';

  let activeTab = $state<ItemTab>('overview');
  let loading = $state(false);
  let error = $state<string | null>(null);

  let itemDetail = $state<NewsDetail | null>(null);
  let itemSeries = $state<SeriesPoint[]>([]);
  let topicDetail = $state<TopicDetail | null>(null);
  let alertDetail = $state<AlertItem | null>(null);

  // 全文归档与采集快照按页签惰性加载（渐进式披露：不浪费带宽）
  let bodyMd = $state<string | null>(null);
  let bodyLoading = $state(false);
  let bodyError = $state<string | null>(null);

  let rawSnap = $state<RawSnapshot | null>(null);
  let rawLoading = $state(false);
  let rawError = $state<string | null>(null);
  let copied = $state(false);

  // 告警处置表单
  let noteDraft = $state('');
  let savingAlert = $state(false);
  let actionMsg = $state<string | null>(null);
  let reloadTick = $state(0);

  let reqSeq = 0;

  /** 用列表行种子在 0ms 构建首屏乐观详情快照，点击即开，无需等待网络往返 */
  function seedToDetail(s: NewsListItem): NewsDetail {
    return {
      id: s.id,
      source_id: s.source_id,
      source_item_id: null,
      url: s.url,
      title: s.title,
      summary: s.summary,
      category: s.category,
      author: s.author,
      published_at: s.published_at,
      first_seen_at: s.published_at,
      last_seen_at: s.last_seen_at,
      heat: s.heat,
      rank_current: s.rank_current,
      rank_best: s.rank_best,
      sentiment_score: s.sentiment_score,
      sentiment_label: s.sentiment_label,
      entities: [],
      topic_id: s.topic_id,
      comment_count: s.comment_count,
      r2_raw_key: null,
      r2_content_key: null,
      r2_image_key: null,
      content_chars: s.content_chars,
      has_body: s.has_body ? 1 : 0,
      topic: null,
      related: [],
      alerts: [],
      links: {
        content: s.has_body ? `/api/news/${s.id}/content` : null,
        raw: `/api/news/${s.id}/raw`,
        image: s.has_image ? `/api/media/${s.id}` : null
      }
    };
  }

  $effect(() => {
    const sub = inspector.subject;
    void reloadTick;
    if (!sub) return;
    const seq = ++reqSeq;
    error = null;
    actionMsg = null;
    bodyMd = null;
    bodyError = null;
    rawSnap = null;
    rawError = null;

    if (sub.kind === 'item') {
      activeTab = sub.tab ?? 'overview';
      const cachedDetail = peekCache<NewsDetail>(`/api/news/${sub.id}`, Infinity);
      const cachedSeries = peekCache<{ points: SeriesPoint[] }>(`/api/news/${sub.id}/series?granularity=hour&limit=72`, Infinity);
      const initialDetail = cachedDetail?.data ?? (sub.seed ? seedToDetail(sub.seed) : null);
      const initialSeries =
        cachedSeries?.data.points ??
        (sub.seed && sub.seed.spark.length > 0
          ? sub.seed.spark.map((v, i, arr) => ({
              bucket_start: new Date(Date.now() - (arr.length - 1 - i) * 3_600_000).toISOString(),
              heat: v
            }))
          : []);
      itemDetail = initialDetail;
      itemSeries = initialSeries;
      loading = initialDetail === null;

      Promise.allSettled([
        apiGet<NewsDetail>(`/api/news/${sub.id}`, { ttl: 45_000 }),
        apiGet<{ points: SeriesPoint[] }>(`/api/news/${sub.id}/series?granularity=hour&limit=72`, { ttl: 45_000 })
      ])
        .then(([dRes, sRes]) => {
          if (seq !== reqSeq) return;
          if (dRes.status === 'fulfilled') {
            itemDetail = dRes.value.data;
          } else if (initialDetail === null) {
            error = dRes.reason instanceof Error ? dRes.reason.message : '加载详情失败';
          }
          if (sRes.status === 'fulfilled' && sRes.value.data.points.length > 0) {
            itemSeries = sRes.value.data.points;
          }
        })
        .finally(() => {
          if (seq === reqSeq) loading = false;
        });
    } else if (sub.kind === 'topic') {
      const cachedTopic = peekCache<TopicDetail>(`/api/topics/${sub.id}`, Infinity);
      const initialTopic = cachedTopic?.data ?? null;
      topicDetail = initialTopic;
      loading = initialTopic === null;
      apiGet<TopicDetail>(`/api/topics/${sub.id}`, { ttl: 45_000 })
        .then((res) => {
          if (seq !== reqSeq) return;
          topicDetail = res.data;
        })
        .catch((e: unknown) => {
          if (seq !== reqSeq || initialTopic !== null) return;
          error = e instanceof Error ? e.message : '加载话题共振详情失败';
        })
        .finally(() => {
          if (seq === reqSeq) loading = false;
        });
    } else if (sub.kind === 'alert') {
      const cachedAlert = peekCache<AlertItem>(`/api/alerts/${sub.id}`, Infinity);
      const initialAlert = cachedAlert?.data ?? sub.seed ?? null;
      alertDetail = initialAlert;
      noteDraft = initialAlert?.note ?? '';
      loading = initialAlert === null;
      apiGet<AlertItem>(`/api/alerts/${sub.id}`, { ttl: 15_000 })
        .then((res) => {
          if (seq !== reqSeq) return;
          alertDetail = res.data;
          noteDraft = res.data.note ?? '';
        })
        .catch((e: unknown) => {
          if (seq !== reqSeq || initialAlert !== null) return;
          error = e instanceof Error ? e.message : '加载告警详情失败';
        })
        .finally(() => {
          if (seq === reqSeq) loading = false;
        });
    }
  });

  // 惰性读取归档正文 Markdown
  $effect(() => {
    if (inspector.subject?.kind !== 'item' || activeTab !== 'body' || !itemDetail) return;
    if (bodyMd !== null || bodyLoading || bodyError !== null) return;
    if (!itemDetail.links.content) {
      bodyError = 'NO_BODY';
      return;
    }
    const id = itemDetail.id;
    bodyLoading = true;
    apiText(`/api/news/${id}/content`)
      .then((txt) => {
        if (itemDetail?.id === id) bodyMd = txt;
      })
      .catch((e: unknown) => {
        if (itemDetail?.id === id) bodyError = e instanceof Error ? e.message : '读取归档正文失败';
      })
      .finally(() => {
        if (itemDetail?.id === id) bodyLoading = false;
      });
  });

  // 惰性读取原始抓取快照
  $effect(() => {
    if (inspector.subject?.kind !== 'item' || activeTab !== 'raw' || !itemDetail) return;
    if (rawSnap !== null || rawLoading || rawError !== null) return;
    if (!itemDetail.links.raw) {
      rawError = 'NO_RAW';
      return;
    }
    const id = itemDetail.id;
    rawLoading = true;
    apiGet<RawSnapshot>(`/api/news/${id}/raw`, { ttl: 60_000 })
      .then((res) => {
        if (itemDetail?.id === id) rawSnap = res.data;
      })
      .catch((e: unknown) => {
        if (itemDetail?.id === id) rawError = e instanceof Error ? e.message : '读取原始采集快照失败';
      })
      .finally(() => {
        if (itemDetail?.id === id) rawLoading = false;
      });
  });

  /** 拆分归档 Markdown 的头部元数据、正文段落与评论抽样 */
  const parsedBody = $derived.by(() => {
    if (!bodyMd) return null;
    let body = bodyMd;
    const meta: [string, string][] = [];
    const fmMatch = /^---\n([\s\S]*?)\n---\s*/.exec(body);
    if (fmMatch?.[1]) {
      body = body.slice(fmMatch[0].length);
      for (const ln of fmMatch[1].split('\n')) {
        const idx = ln.indexOf(':');
        if (idx > 0) meta.push([ln.slice(0, idx).trim(), ln.slice(idx + 1).trim()]);
      }
    }
    let comments: string[] = [];
    const cSplit = body.split(/\n##\s*评论抽样\s*\n/);
    if (cSplit.length > 1) {
      body = cSplit[0] ?? '';
      comments = (cSplit[1] ?? '')
        .split('\n')
        .map((l) => l.replace(/^[-*]\s*/, '').trim())
        .filter(Boolean);
    }
    const paragraphs = body
      .split(/\n{2,}/)
      .map((p) => p.replace(/^#+\s*/, '').trim())
      .filter(Boolean);
    return { meta, paragraphs, comments };
  });

  async function copyRawJson() {
    if (!rawSnap) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(rawSnap, null, 2));
      copied = true;
      setTimeout(() => (copied = false), 1600);
    } catch {
      /* 忽略剪贴板权限受限 */
    }
  }

  async function updateAlertStatus(status: AlertStatus) {
    if (!alertDetail) return;
    savingAlert = true;
    actionMsg = null;
    try {
      const updated = await apiPatch<AlertItem>(`/api/alerts/${alertDetail.id}`, {
        status,
        note: noteDraft.trim() || null
      });
      alertDetail = updated;
      invalidateCache('/api/alerts');
      invalidateCache('/api/kpi');
      actionMsg = `状态已更新为「${STATUS_LABEL[status]}」`;
    } catch (e) {
      actionMsg = e instanceof Error ? e.message : '操作失败';
    } finally {
      savingAlert = false;
    }
  }

  function searchEntity(term: string) {
    inspector.close();
    void goto(`/corpus?q=${encodeURIComponent(term)}`);
  }
</script>

<SlideOverDrawer open={inspector.open} label="热点事件详情面板" onclose={() => inspector.close()}>
  <header class="ins-head">
    <div class="cluster">
      {#if inspector.history.length > 0}
        <Button variant="ghost" compact icon onclick={() => inspector.back()} aria-label="返回上一层">
          <Icon name="back" size={16} />
        </Button>
      {/if}
      <span class="ins-head__title">
        {#if inspector.subject?.kind === 'topic'}
          话题共振详情
        {:else if inspector.subject?.kind === 'alert'}
          异常告警详情
        {:else}
          事件溯源详情
        {/if}
      </span>
    </div>
    <Button variant="ghost" compact icon onclick={() => inspector.close()} aria-label="关闭详情面板 (Esc)">
      <Icon name="close" size={16} />
    </Button>
  </header>

  <div class="inspector__body">
    {#if error}
      <EmptyState
        tone="error"
        title="无法读取详情数据"
        detail={error}
        action={{ label: '重新加载', run: () => (reloadTick += 1) }}
      />
    {:else if inspector.subject?.kind === 'item'}
      {#if loading || !itemDetail}
        <div class="stack">
          <Skeleton width="40%" height="1.1rem" />
          <Skeleton width="95%" height="1.6rem" />
          <Skeleton width="75%" height="1.6rem" />
          <Skeleton width="100%" height="8rem" />
          <Skeleton width="100%" height="10rem" />
        </div>
      {:else}
        <section class="stack">
          <div class="cluster">
            <SourceBadge id={itemDetail.source_id} long />
            <span class="badge">{CATEGORY_LABEL[itemDetail.category] ?? itemDetail.category}</span>
            {#if itemDetail.rank_current}
              <span class="badge badge--outline mono">当前 #{itemDetail.rank_current}</span>
            {/if}
            <time class="text-xs text-3 mono" datetime={itemDetail.published_at} title={absFull(itemDetail.published_at)}>
              {relTime(itemDetail.published_at)} · {absFull(itemDetail.published_at)}
            </time>
          </div>

          <h2 class="ins-title wrap-anywhere">{itemDetail.title}</h2>

          <div class="cluster">
            <a class="btn btn--compact btn--primary" href={itemDetail.url} target="_blank" rel="noopener noreferrer">
              <span>查看源站报道</span>
              <Icon name="external" size={14} />
            </a>
            {#if itemDetail.topic}
              <Button compact variant="default" onclick={() => inspector.show({ kind: 'topic', id: itemDetail!.topic!.id }, { push: true })}>
                <span>所属话题：{itemDetail.topic.label}（{itemDetail.topic.platform_count} 平台）</span>
              </Button>
            {/if}
          </div>
        </section>

        <SegmentedControl
          compact
          label="事件详情视图"
          bind:value={activeTab}
          options={[
            { value: 'overview', label: '态势概览' },
            { value: 'cross', label: '跨平台报道', count: itemDetail.related.length },
            { value: 'body', label: '全文正文' },
            { value: 'raw', label: '采集快照' }
          ]}
        />

        {#if activeTab === 'overview'}
          {#if itemDetail.links.image}
            <figure class="cover">
              <img src="{API_BASE}{itemDetail.links.image}" alt={itemDetail.title} loading="lazy" />
            </figure>
          {/if}

          <div class="mini-kpis">
            <div><span class="text-xs text-2">综合热度</span><strong class="num">{fmtInt(itemDetail.heat)}</strong></div>
            <div><span class="text-xs text-2">历史最高位次</span><strong class="num">{itemDetail.rank_best ? `#${itemDetail.rank_best}` : '—'}</strong></div>
            <div><span class="text-xs text-2">互动与讨论量</span><strong class="num">{fmtInt(itemDetail.comment_count)}</strong></div>
            <div>
              <span class="text-xs text-2">情感倾向（{SENTIMENT_LABEL[itemDetail.sentiment_label]}）</span>
              <div class="senti-box">
                <strong class="num">{itemDetail.sentiment_score >= 0 ? '+' : ''}{itemDetail.sentiment_score.toFixed(2)}</strong>
                <SentimentBar score={itemDetail.sentiment_score} label={itemDetail.sentiment_label} />
              </div>
            </div>
          </div>

          {#if itemDetail.summary}
            <section class="section">
              <h3 class="section__title">核心摘要</h3>
              <p class="ins-prose">{itemDetail.summary}</p>
            </section>
          {/if}

          <section class="section">
            <div class="section__head">
              <h3 class="section__title">热度演化轨迹</h3>
              <span class="text-xs text-3 num">{itemSeries.length} 个采样时段</span>
            </div>
            <div class="panel panel__body">
              <TrendChart
                compact
                height={170}
                series={[
                  {
                    key: itemDetail.source_id,
                    label: sourceName(itemDetail.source_id),
                    plat: sourcePlat(itemDetail.source_id),
                    points: itemSeries.map((p) => ({ t: Date.parse(p.bucket_start), v: p.heat }))
                  }
                ]}
              />
            </div>
          </section>

          {#if itemDetail.entities.length > 0}
            <section class="section">
              <div class="section__head">
                <h3 class="section__title">核心实体关键词</h3>
                <span class="text-xs text-3">点击穿透检索相关报道</span>
              </div>
              <div class="cluster">
                {#each itemDetail.entities as ent (ent)}
                  <button type="button" class="filter-chip" onclick={() => searchEntity(ent)}>#{ent}</button>
                {/each}
              </div>
            </section>
          {/if}

          {#if itemDetail.alerts.length > 0}
            <section class="section">
              <h3 class="section__title">关联异常告警 ({itemDetail.alerts.length})</h3>
              <div class="stack">
                {#each itemDetail.alerts as al (al.id)}
                  <button type="button" class="rel-card" onclick={() => inspector.show({ kind: 'alert', id: al.id }, { push: true })}>
                    <div class="cluster">
                      <SeverityBadge level={al.severity} simulated={al.simulated} />
                      <strong>{ALERT_TYPE_LABEL[al.type]}</strong>
                      {#if al.simulated}<span class="badge">[模拟演练]</span>{/if}
                      <span class="text-xs text-3 num">{relTime(al.triggered_at)}</span>
                    </div>
                    {#if al.ai_summary}<p class="text-sm text-2">{al.ai_summary}</p>{/if}
                  </button>
                {/each}
              </div>
            </section>
          {/if}
        {:else if activeTab === 'cross'}
          {#if itemDetail.topic}
            <div class="panel panel__body stack">
              <div class="cluster">
                <span class="badge">所属共振议题</span>
                <span class="badge badge--outline num">共振指数 {itemDetail.topic.resonance_index.toFixed(1)}</span>
                <span class="badge num">{itemDetail.topic.platform_count} 平台 · {itemDetail.topic.item_count} 篇</span>
              </div>
              <h4>{itemDetail.topic.label}</h4>
              {#if itemDetail.topic.summary}<p class="text-sm text-2">{itemDetail.topic.summary}</p>{/if}
              <div>
                <Button compact onclick={() => inspector.show({ kind: 'topic', id: itemDetail!.topic!.id }, { push: true })}>
                  查看完整话题共振分布 →
                </Button>
              </div>
            </div>
          {/if}

          {#if itemDetail.related.length === 0}
            <EmptyState title="暂无跨平台关联报道" detail="该条目当前属于独立报道，尚未与其他平台形成高重合度的共振事件簇。" />
          {:else}
            <div class="stack">
              {#each itemDetail.related as rel (rel.id)}
                <button type="button" class="rel-card" onclick={() => inspector.show({ kind: 'item', id: rel.id }, { push: true })}>
                  <div class="cluster">
                    <SourceBadge id={rel.source_id} />
                    <span class="text-xs text-3 num">热度 {fmtCompact(rel.heat)}</span>
                    <span class="text-xs text-3 num">{relTime(rel.published_at)}</span>
                  </div>
                  <p class="wrap-anywhere">{rel.title}</p>
                </button>
              {/each}
            </div>
          {/if}
        {:else if activeTab === 'body'}
          <div class="cluster">
            <span class="badge">{itemDetail.links.content ? '全文归档已就绪' : '摘要模式'}</span>
            {#if itemDetail.content_chars > 0}
              <span class="badge badge--outline num">共 {fmtInt(itemDetail.content_chars)} 字</span>
            {/if}
          </div>
          {#if bodyLoading}
            <div class="stack">
              <Skeleton width="100%" height="1rem" />
              <Skeleton width="92%" height="1rem" />
              <Skeleton width="96%" height="1rem" />
              <Skeleton width="80%" height="1rem" />
            </div>
          {:else if bodyError === 'NO_BODY'}
            <EmptyState
              title="该热榜条目仅收录标题与摘要"
              detail={itemDetail.summary ?? '源站热榜未附带长文正文，可点击上方「查看源站报道」访问原始页面。'}
            />
          {:else if bodyError}
            <EmptyState tone="error" title="读取归档正文失败" detail={bodyError} />
          {:else if parsedBody}
            <article class="r2-article">
              {#each parsedBody.paragraphs as para, idx (idx)}
                <p>{para}</p>
              {/each}
            </article>
            {#if parsedBody.comments.length > 0}
              <section class="section">
                <h3 class="section__title">精选观点与评论抽样 ({parsedBody.comments.length})</h3>
                <ul class="comment-list" role="list">
                  {#each parsedBody.comments as cmt, idx (idx)}
                    <li>{cmt}</li>
                  {/each}
                </ul>
              </section>
            {/if}
          {/if}
        {:else if activeTab === 'raw'}
          <div class="section__head">
            <span class="badge">原始采集报文快照</span>
            {#if rawSnap}
              <Button compact onclick={copyRawJson}>
                <Icon name={copied ? 'check' : 'copy'} size={14} />
                <span>{copied ? '已复制' : '复制 JSON'}</span>
              </Button>
            {/if}
          </div>
          {#if rawLoading}
            <Skeleton width="100%" height="14rem" block />
          {:else if rawError}
            <EmptyState title="原始采集快照暂不可用" detail={rawError} />
          {:else if rawSnap}
            <pre class="raw-json">{JSON.stringify(rawSnap, null, 2)}</pre>
          {/if}
        {/if}
      {/if}
    {:else if inspector.subject?.kind === 'topic'}
      {#if loading || !topicDetail}
        <div class="stack">
          <Skeleton width="60%" height="1.5rem" />
          <Skeleton width="100%" height="8rem" />
          <Skeleton width="100%" height="12rem" />
        </div>
      {:else}
        <section class="stack">
          <div class="cluster">
            <span class="badge badge--outline num">共振指数 {topicDetail.topic.resonance_index.toFixed(1)} / 100</span>
            <span class="badge num">{topicDetail.topic.platform_count} 平台联动</span>
            <span class="badge num">{topicDetail.topic.item_count} 篇报道</span>
          </div>
          <h2 class="ins-title">{topicDetail.topic.label}</h2>
          {#if topicDetail.topic.summary}<p class="text-sm text-2">{topicDetail.topic.summary}</p>{/if}
        </section>

        <section class="section">
          <h3 class="section__title">话题综合热度走势</h3>
          <div class="panel panel__body">
            <TrendChart
              compact
              height={170}
              series={[
                {
                  key: 'topic',
                  label: topicDetail.topic.label,
                  plat: 1,
                  points: topicDetail.series.map((p) => ({ t: Date.parse(p.bucket_start), v: p.heat }))
                }
              ]}
            />
          </div>
        </section>

        <section class="section">
          <h3 class="section__title">各平台报道覆盖分布</h3>
          <div class="stack">
            {#each topicDetail.per_platform as pp (pp.source_id)}
              <div class="plat-bar">
                <SourceBadge id={pp.source_id} />
                <span class="num text-xs">{pp.items} 篇</span>
                <span class="num text-xs text-2">累计热度 {fmtCompact(pp.heat)}</span>
              </div>
            {/each}
          </div>
        </section>

        <section class="section">
          <h3 class="section__title">关联报道明细 ({topicDetail.items.length})</h3>
          <div class="stack">
            {#each topicDetail.items as it (it.id)}
              <button type="button" class="rel-card" onclick={() => inspector.show({ kind: 'item', id: it.id }, { push: true })}>
                <div class="cluster">
                  <SourceBadge id={it.source_id} />
                  <span class="text-xs text-3 num">热度 {fmtCompact(it.heat)}</span>
                  <span class="text-xs text-3 num">{relTime(it.published_at)}</span>
                </div>
                <p class="wrap-anywhere">{it.title}</p>
              </button>
            {/each}
          </div>
        </section>
      {/if}
    {:else if inspector.subject?.kind === 'alert'}
      {#if loading || !alertDetail}
        <div class="stack">
          <Skeleton width="50%" height="1.5rem" />
          <Skeleton width="100%" height="8rem" />
        </div>
      {:else}
        {#if alertDetail.simulated}
          <div class="sim-banner">
            <Icon name="flask" size={16} />
            <span>[模拟演练模式] 该记录为演练沙盒注入的测试告警，不计入正式统计数据。</span>
          </div>
        {/if}

        <section class="stack">
          <div class="cluster">
            <SeverityBadge level={alertDetail.severity} simulated={alertDetail.simulated} />
            <span class="badge">{ALERT_TYPE_LABEL[alertDetail.type]}</span>
            <span class="badge badge--outline">{STATUS_LABEL[alertDetail.status]}</span>
            <time class="text-xs text-3 num" datetime={alertDetail.triggered_at}>{absFull(alertDetail.triggered_at)}</time>
          </div>
          <h2 class="ins-title wrap-anywhere">{alertDetail.title}</h2>
        </section>

        <div class="mini-kpis">
          <div><span class="text-xs text-2">监测维度</span><strong class="mono">{alertDetail.metric}</strong></div>
          <div><span class="text-xs text-2">当前观测值</span><strong class="num">{fmtCompact(alertDetail.observed_value)}</strong></div>
          <div><span class="text-xs text-2">动态参考基线</span><strong class="num">{alertDetail.baseline_mean !== null ? fmtCompact(alertDetail.baseline_mean) : '—'}</strong></div>
          <div>
            <span class="text-xs text-2">{alertDetail.z_score !== null ? '异常偏离度 (Z)' : '突增倍率'}</span>
            <strong class="num">{alertDetail.z_score !== null ? alertDetail.z_score.toFixed(2) : alertDetail.surge_ratio !== null ? `${alertDetail.surge_ratio.toFixed(2)}×` : '—'}</strong>
          </div>
        </div>

        {#if alertDetail.ai_summary}
          <section class="section">
            <div class="section__head">
              <h3 class="section__title">事件脉络与舆情研判</h3>
              <span class="badge">{alertDetail.ai_summary_source === 'workers_ai' ? '智能摘要研判' : '多维规则研判'}</span>
            </div>
            <div class="panel panel__body">
              <p class="ins-prose">{alertDetail.ai_summary}</p>
            </div>
          </section>
        {/if}

        <div>
          <Button
            compact
            onclick={() =>
              inspector.show(
                { kind: alertDetail!.subject_type === 'topic' ? 'topic' : 'item', id: alertDetail!.subject_id },
                { push: true }
              )}
          >
            查看触发该告警的{alertDetail.subject_type === 'topic' ? '共振话题' : '热点报道'} →
          </Button>
        </div>

        <section class="section">
          <h3 class="section__title">值班处置记录</h3>
          {#if !session.unlocked}
            <p class="text-xs text-2">提示：浏览与溯源无需登录；如需确认或归档告警，请点击右上角「管理模式」验证管理员权限。</p>
          {:else}
            <textarea class="ins-note" rows="3" placeholder="填写研判结论或处置备注（可选）…" bind:value={noteDraft}></textarea>
            <div class="cluster">
              <Button compact variant="primary" disabled={savingAlert} onclick={() => updateAlertStatus('acknowledged')}>确认告警</Button>
              <Button compact variant="default" disabled={savingAlert} onclick={() => updateAlertStatus('resolved')}>标记已解决</Button>
              {#if alertDetail.status !== 'active'}
                <Button compact variant="ghost" disabled={savingAlert} onclick={() => updateAlertStatus('active')}>重新激活</Button>
              {/if}
            </div>
            {#if actionMsg}<p class="text-xs text-2">{actionMsg}</p>{/if}
          {/if}
        </section>
      {/if}
    {/if}
  </div>
</SlideOverDrawer>

<style>
  @layer components {
    .ins-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-2);
      min-block-size: var(--topbar-h);
      padding-inline: var(--sp-5);
      border-block-end: var(--hairline) solid var(--line-1);
    }
    .ins-head__title {
      font-size: var(--fs-md);
      font-weight: var(--fw-semibold);
      color: var(--ink-1);
      letter-spacing: -0.01em;
    }
    .ins-title {
      font-size: 1.1875rem;
      font-weight: var(--fw-bold);
      line-height: var(--lh-snug);
    }
    .ins-prose {
      font-size: var(--fs-md);
      line-height: var(--lh-body);
      color: var(--ink-1);
    }
    .cover {
      border-radius: var(--radius-3);
      overflow: clip;
      background: var(--bg-surface);
      box-shadow: var(--shadow-card);
    }
    .cover img {
      inline-size: 100%;
      max-block-size: 14.5rem;
      object-fit: cover;
    }
    .mini-kpis {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--sp-3);
    }
    .mini-kpis > div {
      display: grid;
      gap: var(--sp-1);
      padding: var(--sp-3) var(--sp-4);
      background: var(--bg-surface);
      border-radius: var(--radius-2);
      box-shadow: var(--shadow-card);
    }
    .mini-kpis strong {
      font-size: 1.0625rem;
      font-weight: var(--fw-bold);
    }
    .senti-box {
      display: grid;
      gap: 5px;
    }
    .rel-card {
      display: grid;
      gap: 0.35rem;
      padding: var(--sp-3) var(--sp-4);
      border-radius: var(--radius-2);
      background: var(--bg-surface);
      box-shadow: var(--shadow-card);
      text-align: start;
      transition:
        background-color var(--dur-instant) var(--ease-standard),
        transform var(--dur-instant) var(--ease-standard);
    }
    .rel-card:hover {
      background: var(--surface-2);
    }
    .r2-article {
      display: grid;
      gap: var(--sp-4);
      padding: var(--sp-5);
      background: var(--bg-surface);
      border-radius: var(--radius-3);
      box-shadow: var(--shadow-card);
      font-size: var(--fs-md);
      line-height: 1.78;
    }
    .comment-list {
      display: grid;
      gap: var(--sp-2);
    }
    .comment-list li {
      padding: var(--sp-3) var(--sp-4);
      background: var(--bg-surface);
      border-inline-start: 3px solid var(--accent);
      border-radius: 0 var(--radius-2) var(--radius-2) 0;
      box-shadow: var(--shadow-card);
      font-size: var(--fs-sm);
      color: var(--ink-2);
    }
    .raw-json {
      max-block-size: 26rem;
      font-size: var(--fs-xs);
      background: var(--bg-surface);
      box-shadow: var(--shadow-card);
    }
    .plat-bar {
      display: grid;
      grid-template-columns: 6.5rem 4rem 1fr;
      align-items: center;
      gap: var(--sp-3);
      padding: 0.6rem var(--sp-4);
      background: var(--bg-surface);
      border-radius: var(--radius-2);
      box-shadow: var(--shadow-card);
    }
    .ins-note {
      padding: var(--sp-3);
      inline-size: 100%;
      font-size: var(--fs-sm);
    }
  }
</style>
