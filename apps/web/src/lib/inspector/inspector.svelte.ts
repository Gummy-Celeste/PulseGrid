/**
 * Inspector 精查抽屉的全局状态（单例）：
 *  · 任意模块调用 inspector.show(...) 即从右侧滑出，不跳转路由、不重置滚动
 *  · 支持携带列表行快照（seed），实现点击瞬间 0ms 乐观渲染，后台静默补全关联报道与时序明细
 */
import type { AlertItem, NewsListItem } from '$lib/api/types';

export type InspectorSubject =
  | { kind: 'item'; id: string; tab?: 'overview' | 'cross' | 'body' | 'raw'; seed?: NewsListItem }
  | { kind: 'topic'; id: string }
  | { kind: 'alert'; id: string; seed?: AlertItem };

export const subjectKey = (s: InspectorSubject | null) => (s ? `${s.kind}:${s.id}` : null);

class InspectorStore {
  open = $state(false);
  subject = $state<InspectorSubject | null>(null);
  history = $state<InspectorSubject[]>([]);
  #closeTimer: ReturnType<typeof setTimeout> | null = null;

  /** 打开 / 切换主体。push=true 表示从当前主体下钻（可返回） */
  show(next: InspectorSubject, opts: { push?: boolean } = {}): void {
    if (this.#closeTimer) {
      clearTimeout(this.#closeTimer);
      this.#closeTimer = null;
    }
    if (opts.push && this.subject && subjectKey(this.subject) !== subjectKey(next)) {
      this.history = [...this.history, this.subject].slice(-12);
    } else if (!opts.push) {
      this.history = [];
    }
    this.subject = next;
    this.open = true;
  }

  back(): void {
    const prev = this.history.at(-1);
    if (!prev) return;
    this.history = this.history.slice(0, -1);
    this.subject = prev;
  }

  close(): void {
    this.open = false;
    // 动画结束后再卸载内容，避免关闭过程中内容闪空
    this.#closeTimer = setTimeout(() => {
      if (!this.open) {
        this.subject = null;
        this.history = [];
      }
    }, 360);
  }

  toggle(next: InspectorSubject): void {
    if (this.open && subjectKey(this.subject) === subjectKey(next)) this.close();
    else this.show(next);
  }
}

export const inspector = new InspectorStore();
