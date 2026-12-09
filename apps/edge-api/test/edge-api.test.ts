import { SELF, env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { INGEST_HEADERS } from '@pulsegrid/shared-types';
import { hmacSha256Hex, sha256Hex, signingString } from '../src/lib/crypto';
import { _resetL1 } from '../src/storage/kv';

const HMAC_SECRET = 'test-hmac-secret-0123456789abcdef';
const ADMIN_TOKEN = 'test-admin-token-0123456789abcdef';
const encoder = new TextEncoder();

async function gzipBytes(text: string): Promise<Uint8Array> {
  const stream = new Blob([encoder.encode(text)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

let nonceSeq = 0;

async function signedHeaders(
  method: string,
  path: string,
  body: Uint8Array,
  overrides: { timestamp?: string; nonce?: string; secret?: string } = {}
): Promise<Record<string, string>> {
  const timestamp = overrides.timestamp ?? String(Math.floor(Date.now() / 1000));
  const nonce = overrides.nonce ?? `testnonce_${Date.now()}_${++nonceSeq}`;
  const bodySha256 = await sha256Hex(body);
  const sig = await hmacSha256Hex(
    overrides.secret ?? HMAC_SECRET,
    signingString({ method, path, timestamp, nonce, bodySha256 })
  );
  return {
    [INGEST_HEADERS.timestamp]: timestamp,
    [INGEST_HEADERS.nonce]: nonce,
    [INGEST_HEADERS.signature]: sig
  };
}

async function makeFingerprint(sourceId: string, title: string): Promise<{ id: string; fingerprint: string; content_hash: string }> {
  const fingerprint = await sha256Hex(`${sourceId}:${title}`);
  const content_hash = await sha256Hex(title);
  return { id: fingerprint.slice(0, 24), fingerprint, content_hash };
}

describe('PulseGrid Edge API · Phase 1 Full Integration Suite', () => {
  beforeEach(() => {
    _resetL1();
  });

  it('1) /api/health confirms D1 schema + 9 seeded sources', async () => {
    const res = await SELF.fetch('http://localhost/api/health');
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { d1_ready: boolean; sources_registered: number; service: string } };
    expect(json.ok).toBe(true);
    expect(json.data.d1_ready).toBe(true);
    expect(json.data.sources_registered).toBe(9);
  });

  it('2) HMAC middleware rejects unsigned, skewed, tampered, and replayed requests', async () => {
    const payload = encoder.encode(JSON.stringify({ batch_id: 'batch_auth_01', items: [] }));

    // a) 无签名 → 401
    const rUnsigned = await SELF.fetch('http://localhost/api/ingest/batches', { method: 'POST', body: payload });
    await rUnsigned.text();
    expect(rUnsigned.status).toBe(401);

    // b) 时间戳过期 → 401
    const oldTs = String(Math.floor(Date.now() / 1000) - 999);
    const hSkew = await signedHeaders('POST', '/api/ingest/batches', payload, { timestamp: oldTs });
    const rSkew = await SELF.fetch('http://localhost/api/ingest/batches', { method: 'POST', headers: hSkew, body: payload });
    await rSkew.text();
    expect(rSkew.status).toBe(401);

    // c) 篡改报文 → 401
    const hValidForOriginal = await signedHeaders('POST', '/api/ingest/batches', payload);
    const tampered = encoder.encode(JSON.stringify({ batch_id: 'batch_tampered', items: [] }));
    const rTamper = await SELF.fetch('http://localhost/api/ingest/batches', {
      method: 'POST',
      headers: hValidForOriginal,
      body: tampered
    });
    await rTamper.text();
    expect(rTamper.status).toBe(401);

    // d) 合法签名首次通过 → 200；同一 nonce 重放 → 409
    const fixedNonce = `replay_nonce_${Date.now()}`;
    const hOnce = await signedHeaders('POST', '/api/ingest/batches', payload, { nonce: fixedNonce });
    const rOk = await SELF.fetch('http://localhost/api/ingest/batches', { method: 'POST', headers: hOnce, body: payload });
    await rOk.text();
    expect(rOk.status).toBe(200);

    const rReplay = await SELF.fetch('http://localhost/api/ingest/batches', { method: 'POST', headers: hOnce, body: payload });
    await rReplay.text();
    expect(rReplay.status).toBe(409);
  });

  it('3) R2 unstructured objects + gzipped batch ingestion + D1/FTS5/KV/Alert loop', async () => {
    const now = new Date();
    const h1Ago = new Date(now.getTime() - 3_600_000).toISOString();
    const nowIso = now.toISOString();
    const datePrefix = nowIso.slice(0, 10);

    const fp1 = await makeFingerprint('thepaper', '量子计算原型机实现新突破引发多方热议');
    const fp2 = await makeFingerprint('baidu', '量子计算原型机突破登上热榜第一');
    const fp3 = await makeFingerprint('kr36', '新能源汽车电池回收产业新规落地');

    // a) 非法对象键拦截
    const badKeyBytes = encoder.encode('illegal');
    const hBadKey = await signedHeaders('PUT', '/api/ingest/objects', badKeyBytes);
    const rBadKey = await SELF.fetch('http://localhost/api/ingest/objects?key=../etc/passwd', {
      method: 'PUT',
      headers: hBadKey,
      body: badKeyBytes
    });
    await rBadKey.text();
    expect(rBadKey.status).toBe(400);

    // b) 上传 R2 原始抓取报文 (.json.gz) 与封面图 (.webp)
    const rawKey = `raw/${datePrefix}/thepaper/batch_main_001.json.gz`;
    const rawGz = await gzipBytes(
      JSON.stringify({
        batch_id: 'batch_main_001',
        source: 'thepaper',
        fetched_at: nowIso,
        records: [
          { source_item_id: 'tp_9001', url: 'https://www.thepaper.cn/newsDetail_forward_9001', raw_heat: '985,200' }
        ]
      })
    );
    const hRaw = await signedHeaders('PUT', '/api/ingest/objects', rawGz);
    const rRaw = await SELF.fetch(`http://localhost/api/ingest/objects?key=${encodeURIComponent(rawKey)}`, {
      method: 'PUT',
      headers: hRaw,
      body: rawGz
    });
    await rRaw.text();
    expect(rRaw.status).toBe(200);

    const imageKey = `media/${fp1.id}.webp`;
    const fakeWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const hImg = await signedHeaders('PUT', '/api/ingest/objects', fakeWebp);
    const rImg = await SELF.fetch(`http://localhost/api/ingest/objects?key=${encodeURIComponent(imageKey)}`, {
      method: 'PUT',
      headers: hImg,
      body: fakeWebp
    });
    await rImg.text();
    expect(rImg.status).toBe(200);

    // c) 以 gzip 压缩报文推送完整批次（topics + items + snapshots + alerts + sources + run）
    const batchPayload = {
      batch_id: 'batch_main_001',
      r2_raw_key: rawKey,
      topics: [
        {
          id: 'topic_quantum_01',
          label: '量子计算 · 原型机 · 突破',
          keywords: [
            { term: '量子计算', weight: 0.94 },
            { term: '原型机', weight: 0.81 }
          ],
          item_count: 2,
          platform_count: 2,
          resonance_index: 78.5,
          heat_total: 1850000,
          sentiment_avg: 0.42,
          first_seen_at: h1Ago,
          last_seen_at: nowIso
        }
      ],
      items: [
        {
          ...fp1,
          simhash: 'a1b2c3d4e5f60718',
          source_id: 'thepaper',
          source_item_id: 'tp_9001',
          url: 'https://www.thepaper.cn/newsDetail_forward_9001',
          title: '量子计算原型机实现新突破引发多方热议',
          summary: '科研团队发布最新超导量子计算原型机实验成果，算力能效比显著提升。',
          category: 'tech',
          author: '澎湃科技记者',
          published_at: h1Ago,
          first_seen_at: h1Ago,
          last_seen_at: nowIso,
          heat: 985200,
          rank_current: 1,
          rank_best: 1,
          sentiment_score: 0.56,
          sentiment_label: 'positive',
          entities: ['量子计算', '原型机', '超导'],
          title_tokens: '量子 计算 量子计算 原型 原型机 实现 新 突破 引发 多方 热议',
          topic_id: 'topic_quantum_01',
          comment_count: 342,
          content_md: '## 事件正文\n\n最新实验数据显示，新一代量子计算原型机在特定采样任务上取得数量级提速。\n\n## 评论抽样\n\n- 网友A：基础科研稳扎稳打！',
          r2_image_key: imageKey
        },
        {
          ...fp2,
          simhash: 'a1b2c3d4e5f60719',
          source_id: 'baidu',
          source_item_id: 'bd_101',
          url: 'https://top.baidu.com/board?word=quantum',
          title: '量子计算原型机突破登上热榜第一',
          summary: '百度热搜实时榜首话题。',
          category: 'tech',
          published_at: nowIso,
          first_seen_at: nowIso,
          last_seen_at: nowIso,
          heat: 864800,
          rank_current: 1,
          rank_best: 1,
          sentiment_score: 0.28,
          sentiment_label: 'positive',
          entities: ['量子计算', '热榜'],
          title_tokens: '量子 计算 量子计算 原型机 突破 登上 热榜 第一',
          topic_id: 'topic_quantum_01',
          comment_count: 120,
          content_md: '百度热搜词条聚合报道正文。'
        },
        {
          ...fp3,
          simhash: '1122334455667788',
          source_id: 'kr36',
          source_item_id: 'kr_55',
          url: 'https://36kr.com/p/55001',
          title: '新能源汽车电池回收产业新规落地',
          summary: '动力电池全生命周期溯源管理进一步规范。',
          category: 'finance',
          published_at: h1Ago,
          first_seen_at: h1Ago,
          last_seen_at: nowIso,
          heat: 420000,
          sentiment_score: -0.35,
          sentiment_label: 'negative',
          entities: ['新能源', '电池回收'],
          title_tokens: '新能源 汽车 电池 回收 产业 新规 落地',
          topic_id: null,
          content_md: '动力电池回收行业面临合规洗牌，部分小作坊产能出清。'
        }
      ],
      snapshots: [
        {
          subject_type: 'item',
          subject_id: fp1.id,
          source_id: 'thepaper',
          granularity: 'hour',
          bucket_start: h1Ago.slice(0, 13) + ':00:00.000Z',
          heat: 310000,
          rank: 9,
          slope: 1.0
        },
        {
          subject_type: 'item',
          subject_id: fp1.id,
          source_id: 'thepaper',
          granularity: 'hour',
          bucket_start: nowIso.slice(0, 13) + ':00:00.000Z',
          heat: 985200,
          rank: 1,
          slope: 2.18
        }
      ],
      alerts: [
        {
          id: 'alert_burst_tp9001',
          type: 'burst_spike',
          severity: 'P1',
          subject_type: 'item',
          subject_id: fp1.id,
          title: '量子计算原型机实现新突破引发多方热议',
          metric: 'heat',
          z_score: 6.42,
          baseline_mean: 240000,
          observed_value: 985200,
          surge_ratio: 4.1,
          triggered_at: nowIso
        }
      ],
      sources: [
        {
          id: 'thepaper',
          health_status: 'healthy',
          circuit_state: 'closed',
          last_success_at: nowIso,
          consecutive_failures: 0
        }
      ],
      run: {
        id: 'run_main_001',
        source_id: null,
        trigger: 'manual',
        status: 'success',
        started_at: h1Ago,
        finished_at: nowIso,
        duration_ms: 4820,
        fetched_count: 5,
        duplicate_count: 2,
        error_count: 0,
        bytes_raw: rawGz.byteLength,
        bytes_content: 512,
        etl_ms_per_10k: 340.5,
        note: 'vitest e2e batch'
      }
    };

    const gzBatch = await gzipBytes(JSON.stringify(batchPayload));
    const hBatch = await signedHeaders('POST', '/api/ingest/batches', gzBatch);
    const rBatch = await SELF.fetch('http://localhost/api/ingest/batches', {
      method: 'POST',
      headers: { ...hBatch, 'content-encoding': 'gzip', 'content-type': 'application/json' },
      body: gzBatch
    });
    expect(rBatch.status).toBe(200);
    const bJson = (await rBatch.json()) as {
      ok: boolean;
      data: { items_inserted: number; items_updated: number; alerts_new: number; r2_objects_written: number };
    };
    expect(bJson.ok).toBe(true);
    expect(bJson.data.items_inserted).toBe(3);
    expect(bJson.data.alerts_new).toBe(1);
    expect(bJson.data.r2_objects_written).toBe(3);

    // d) KV 缓存：首次请求 /api/board 为 MISS，再次请求为 HIT
    const rBoard1 = await SELF.fetch('http://localhost/api/board?scope=all&window=24h');
    expect(rBoard1.status).toBe(200);
    expect(rBoard1.headers.get('X-PG-Cache')).toBe('MISS');
    const board1 = (await rBoard1.json()) as {
      data: { items: { id: string; spark: number[]; delta_pct: number | null; alert_severity: string | null }[] };
    };
    expect(board1.data.items.length).toBe(3);
    expect(board1.data.items[0]?.id).toBe(fp1.id);
    expect(board1.data.items[0]?.alert_severity).toBe('P1');
    expect(board1.data.items[0]?.spark.length).toBeGreaterThanOrEqual(1);

    _resetL1(); // 清掉 L1 以验证真正的 KV L2 命中
    const rBoard2 = await SELF.fetch('http://localhost/api/board?scope=all&window=24h');
    await rBoard2.text();
    expect(rBoard2.headers.get('X-PG-Cache')).toBe('HIT');

    // e) FTS5 中文全文检索 + 键集游标分页
    const rSearch = await SELF.fetch('http://localhost/api/search?q=' + encodeURIComponent('量子计算'));
    expect(rSearch.status).toBe(200);
    const sJson = (await rSearch.json()) as { data: { items: { id: string }[] } };
    expect(sJson.data.items.length).toBe(2);

    const rPage1 = await SELF.fetch('http://localhost/api/news?sort=heat&limit=2');
    const p1 = (await rPage1.json()) as { data: { items: { id: string }[] }; meta: { next_cursor: string | null } };
    expect(p1.data.items.length).toBe(2);
    expect(p1.meta.next_cursor).toBeTruthy();

    const rPage2 = await SELF.fetch(`http://localhost/api/news?sort=heat&limit=2&cursor=${encodeURIComponent(p1.meta.next_cursor!)}`);
    const p2 = (await rPage2.json()) as { data: { items: { id: string }[] }; meta: { next_cursor: string | null } };
    expect(p2.data.items.length).toBe(1);
    expect(p2.meta.next_cursor).toBeNull();

    // f) Inspector 详情 + R2 正文 (含 Range 206) + R2 原始快照解压提取 + 封面图 (含 ETag 304)
    const rDetail = await SELF.fetch(`http://localhost/api/news/${fp1.id}`);
    expect(rDetail.status).toBe(200);
    const detail = (await rDetail.json()) as {
      data: { entities: string[]; related: unknown[]; alerts: { ai_summary: string; ai_summary_source: string }[] };
    };
    expect(detail.data.entities).toContain('量子计算');
    expect(detail.data.related.length).toBe(1); // 跨平台同簇的百度条目
    expect(detail.data.alerts[0]?.ai_summary_source).toBe('rule');
    expect(detail.data.alerts[0]?.ai_summary).toContain('热度短时爆发');

    const rContent = await SELF.fetch(`http://localhost/api/news/${fp1.id}/content`);
    expect(rContent.status).toBe(200);
    expect(await rContent.text()).toContain('评论抽样');

    const rRange = await SELF.fetch(`http://localhost/api/news/${fp1.id}/content`, {
      headers: { Range: 'bytes=0-31' }
    });
    expect(rRange.status).toBe(206);
    expect((await rRange.arrayBuffer()).byteLength).toBe(32);

    const rRawRead = await SELF.fetch(`http://localhost/api/news/${fp1.id}/raw`);
    expect(rRawRead.status).toBe(200);
    const rawRead = (await rRawRead.json()) as { data: { record_found: boolean; record: { raw_heat: string } } };
    expect(rawRead.data.record_found).toBe(true);
    expect(rawRead.data.record.raw_heat).toBe('985,200');

    const rMedia = await SELF.fetch(`http://localhost/api/media/${fp1.id}`);
    await rMedia.arrayBuffer();
    expect(rMedia.status).toBe(200);
    expect(rMedia.headers.get('cache-control')).toContain('immutable');
    const etag = rMedia.headers.get('etag')!;
    const rMedia304 = await SELF.fetch(`http://localhost/api/media/${fp1.id}`, {
      headers: { 'if-none-match': etag }
    });
    await rMedia304.text();
    expect(rMedia304.status).toBe(304);

    // g) 幂等重推：更新热度但绝不产生重复行，且不覆盖管理员已确认的告警状态
    const rPatchUnauthorized = await SELF.fetch('http://localhost/api/alerts/alert_burst_tp9001', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'acknowledged', note: '值班员已核实' })
    });
    await rPatchUnauthorized.text();
    expect(rPatchUnauthorized.status).toBe(401);

    const rPatchOk = await SELF.fetch('http://localhost/api/alerts/alert_burst_tp9001', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({ status: 'acknowledged', note: '值班员已核实' })
    });
    await rPatchOk.text();
    expect(rPatchOk.status).toBe(200);

    // 重推同一批次（仅第 1 条热度升至 999000，其余 2 条完全未变应被先读后写去重跳过）
    batchPayload.batch_id = 'batch_main_002';
    batchPayload.items[0]!.heat = 999000;
    const rawRe = encoder.encode(JSON.stringify(batchPayload));
    const hRe = await signedHeaders('POST', '/api/ingest/batches', rawRe);
    const rRe = await SELF.fetch('http://localhost/api/ingest/batches', { method: 'POST', headers: hRe, body: rawRe });
    const reJson = (await rRe.json()) as {
      data: {
        received: number;
        skipped: number;
        inserted: number;
        updated: number;
        items_inserted: number;
        items_updated: number;
        items_skipped: number;
        alerts_new: number;
        d1_rows_written: number;
        d1_changes: number;
      };
    };
    expect(reJson.data.items_inserted).toBe(0);
    expect(reJson.data.items_updated).toBe(1);
    expect(reJson.data.items_skipped).toBe(2);
    expect(reJson.data.alerts_new).toBe(0);
    expect(reJson.data.received).toBe(7); // 1 topic + 3 items + 2 snapshots + 1 alert
    expect(reJson.data.skipped).toBeGreaterThanOrEqual(5);

    // 完全无变化的第三次推送（不含 run）：应实现 0 行 D1 业务变更写入
    const noOpPayload = { batch_id: 'batch_main_003', items: batchPayload.items, topics: batchPayload.topics };
    const rawNoOp = encoder.encode(JSON.stringify(noOpPayload));
    const hNoOp = await signedHeaders('POST', '/api/ingest/batches', rawNoOp);
    const rNoOp = await SELF.fetch('http://localhost/api/ingest/batches', { method: 'POST', headers: hNoOp, body: rawNoOp });
    const noOpJson = (await rNoOp.json()) as {
      data: { received: number; skipped: number; inserted: number; updated: number; d1_changes: number; r2_objects_written: number };
    };
    expect(noOpJson.data.received).toBe(4);
    expect(noOpJson.data.skipped).toBe(4);
    expect(noOpJson.data.inserted).toBe(0);
    expect(noOpJson.data.updated).toBe(0);
    expect(noOpJson.data.d1_changes).toBe(0);
    expect(noOpJson.data.r2_objects_written).toBe(0);

    const rAlertCheck = await SELF.fetch('http://localhost/api/alerts/alert_burst_tp9001');
    const alertCheck = (await rAlertCheck.json()) as { data: { status: string; note: string } };
    expect(alertCheck.data.status).toBe('acknowledged');
    expect(alertCheck.data.note).toBe('值班员已核实');
  });

  it('4) Topics, KPI, Stats (trends/resonance/facets), Ops, Simulation Mode, SSE & Exports', async () => {
    // KPI / Topics / Stats / Ops
    for (const ep of [
      '/api/kpi',
      '/api/topics',
      '/api/topics/topic_quantum_01',
      '/api/stats/trends?window=24h',
      '/api/stats/resonance',
      '/api/stats/facets',
      '/api/ops/sources',
      '/api/ops/runs',
      '/api/admin/rules'
    ]) {
      const r = await SELF.fetch(`http://localhost${ep}`);
      await r.text();
      expect(r.status, `endpoint ${ep}`).toBe(200);
    }

    // [模拟演练模式] 注入告警 → SSE Last-Event-ID 断线补发验证 → 清理演练告警
    const rSseInit = await SELF.fetch('http://localhost/api/stream?once=1');
    expect(rSseInit.status).toBe(200);
    expect(rSseInit.headers.get('content-type')).toContain('text/event-stream');
    expect(await rSseInit.text()).toContain('event: hello');

    const beforeSeq = ((await env.CACHE.get<{ seq: number }>('stream:state', 'json')) ?? { seq: 0 }).seq;

    const rSim = await SELF.fetch('http://localhost/api/admin/alerts/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({ kind: 'sentiment_shock', severity: 'P1' })
    });
    expect(rSim.status).toBe(200);
    const simJson = (await rSim.json()) as { data: { id: string; simulated: boolean } };
    expect(simJson.data.simulated).toBe(true);

    // 携带 Last-Event-ID 重连 SSE，应立即补发刚才注入的模拟告警事件
    const rSseReplay = await SELF.fetch('http://localhost/api/stream?once=1', {
      headers: { 'Last-Event-ID': String(beforeSeq) }
    });
    const sseText = await rSseReplay.text();
    expect(sseText).toContain('event: alert');
    expect(sseText).toContain(simJson.data.id);

    // 真实统计报告必须排除 simulated=1 的演练告警
    const rReportMd = await SELF.fetch('http://localhost/api/export/report?format=md');
    expect(rReportMd.status).toBe(200);
    const reportMd = await rReportMd.text();
    expect(reportMd).toContain('全量数据集统计说明报告');
    expect(reportMd).toContain('thepaper');

    const rTopCsv = await SELF.fetch('http://localhost/api/export/top100?format=csv');
    expect(rTopCsv.status).toBe(200);
    const csvText = await rTopCsv.text();
    expect(csvText.startsWith('\uFEFFrank,id,')).toBe(true);
    expect(csvText).toContain('量子计算原型机');

    const rTopMd = await SELF.fetch('http://localhost/api/export/top100?format=md');
    expect(rTopMd.status).toBe(200);
    expect(await rTopMd.text()).toContain('前 100 条结构化 + 非结构化关联样本');

    // 清除所有演练告警
    const rClearSim = await SELF.fetch('http://localhost/api/admin/alerts/simulated', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` }
    });
    expect(rClearSim.status).toBe(200);
    const clearJson = (await rClearSim.json()) as { data: { removed: number } };
    expect(clearJson.data.removed).toBe(1);
  });
});
