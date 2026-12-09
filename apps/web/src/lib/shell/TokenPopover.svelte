<script lang="ts">
  import { apiDelete, apiPost, invalidateCache } from '$lib/api/client';
  import { session } from '$lib/api/session.svelte';
  import type { AlertType, Severity } from '$lib/api/types';
  import { inspector } from '$lib/inspector/inspector.svelte';
  import Button from '$lib/ui/Button.svelte';
  import Icon from '$lib/ui/Icon.svelte';

  let { onchanged }: { onchanged?: () => void } = $props();

  let open = $state(false);
  let draft = $state('');
  let simKind = $state<AlertType>('burst_spike');
  let simSeverity = $state<Severity>('P1');
  let busy = $state(false);
  let feedback = $state<string | null>(null);

  async function submitUnlock(e: SubmitEvent) {
    e.preventDefault();
    const ok = await session.unlock(draft);
    if (ok) {
      draft = '';
      feedback = '已开启管理与演练沙盒权限';
    }
  }

  async function runSimulate() {
    busy = true;
    feedback = null;
    try {
      const res = await apiPost<{ id: string; title: string }>('/api/admin/alerts/simulate', {
        kind: simKind,
        severity: simSeverity
      });
      invalidateCache();
      onchanged?.();
      feedback = `已生成演练告警：${res.id}`;
      open = false;
      inspector.show({ kind: 'alert', id: res.id });
    } catch (e) {
      feedback = e instanceof Error ? e.message : '生成失败';
    } finally {
      busy = false;
    }
  }

  async function clearSimulated() {
    busy = true;
    feedback = null;
    try {
      const res = await apiDelete<{ removed: number }>('/api/admin/alerts/simulated');
      invalidateCache();
      onchanged?.();
      feedback = `已清理 ${res.removed} 条演练记录`;
    } catch (e) {
      feedback = e instanceof Error ? e.message : '清理失败';
    } finally {
      busy = false;
    }
  }
</script>

<div class="tok-wrap">
  <Button
    compact
    variant={session.unlocked ? 'primary' : 'default'}
    onclick={() => (open = !open)}
    aria-expanded={open}
    aria-label="管理员权限与演练沙盒"
    title="管理员权限解锁"
  >
    <Icon name={session.unlocked ? 'unlock' : 'lock'} size={14} />
    <span>{session.unlocked ? '管理已开启' : '管理模式'}</span>
  </Button>

  {#if open}
    <div class="tok-pop" role="dialog" aria-label="管理员权限与演练控制">
      <div class="section__head">
        <strong class="text-sm">管理员权限验证</strong>
        <Button variant="ghost" compact icon onclick={() => (open = false)} aria-label="收起"><Icon name="close" size={14} /></Button>
      </div>

      {#if !session.unlocked}
        <p class="text-xs text-2">浏览监测数据与下载报告无需登录。处置告警、调整预警阈值或运行演练沙盒需验证管理员密钥。</p>
        <form class="stack" onsubmit={submitUnlock}>
          <input
            type="password"
            placeholder="输入管理员访问密钥…"
            autocomplete="off"
            bind:value={draft}
          />
          <div class="cluster">
            <Button compact variant="primary" type="submit" disabled={session.verifying}>
              {session.verifying ? '验证中…' : '验证开启'}
            </Button>
            <Button
              compact
              variant="ghost"
              onclick={() => {
                draft = 'dev-only-admin-token';
              }}
            >
              填入本地测试密钥
            </Button>
          </div>
          {#if session.error}<p class="text-xs text-down">{session.error}</p>{/if}
        </form>
      {:else}
        <div class="stack">
          <div class="cluster">
            <span class="badge">管理员会话已激活</span>
            <Button
              compact
              variant="ghost"
              onclick={() => {
                feedback = null;
                session.lock();
                open = false;
              }}
            >
              退出管理模式
            </Button>
          </div>

          <hr />

          <div class="stack">
            <div class="cluster">
              <Icon name="flask" size={15} />
              <strong class="text-sm">异常演练与推送测试</strong>
            </div>
            <p class="text-xs text-2">生成带「模拟演练」标记的测试告警并验证实时推送链路，与正式监测数据及统计报告严格隔离。</p>

            <div class="sim-controls">
              <select bind:value={simKind} aria-label="演练异常维度">
                <option value="burst_spike">热度爆发 (Burst Spike)</option>
                <option value="rank_velocity">排名跃升 (Rank Velocity)</option>
                <option value="cross_platform">跨平台共振 (Resonance)</option>
                <option value="sentiment_shock">负面舆情骤升 (Sentiment)</option>
              </select>
              <select bind:value={simSeverity} aria-label="演练告警等级">
                <option value="P1">P1 危急</option>
                <option value="P2">P2 重要</option>
                <option value="P3">P3 关注</option>
              </select>
            </div>

            <div class="cluster">
              <Button compact variant="primary" disabled={busy} onclick={runSimulate}>触发演练告警</Button>
              <Button compact disabled={busy} onclick={clearSimulated}>清理演练记录</Button>
            </div>
          </div>
        </div>
      {/if}

      {#if feedback}<p class="text-xs text-2">{feedback}</p>{/if}
    </div>
  {/if}
</div>

<style>
  @layer components {
    .tok-wrap {
      position: relative;
    }
    .tok-pop {
      position: absolute;
      inset-block-start: calc(100% + var(--sp-2));
      inset-inline-end: 0;
      inline-size: min(22.5rem, 92vw);
      padding: var(--sp-5);
      background: var(--bg-glass);
      backdrop-filter: saturate(180%) blur(24px);
      -webkit-backdrop-filter: saturate(180%) blur(24px);
      border-radius: var(--radius-3);
      box-shadow: var(--elev-float);
      display: grid;
      gap: var(--sp-3);
      z-index: var(--z-palette);
    }
    .sim-controls {
      display: grid;
      grid-template-columns: 1fr 6.5rem;
      gap: var(--sp-2);
    }
    .sim-controls select {
      min-block-size: var(--hit-compact);
      font-size: var(--fs-xs);
    }
  }
</style>
