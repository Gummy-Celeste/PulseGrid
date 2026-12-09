/**
 * 管理 Token 会话（轻量解锁，非强制登录）：
 *  · 浏览/监测零门槛；仅写操作（确认告警、改规则、注入演练、清缓存）需要右上角 Token 解锁
 *  · Token 仅存 sessionStorage（标签页关闭即失效）
 */
import { apiVerify, setTokenProvider, ApiRequestError } from './client';

const KEY = 'pg-admin-token';

class SessionStore {
  token = $state<string | null>(null);
  unlocked = $state(false);
  simulationEnabled = $state(false);
  verifying = $state(false);
  error = $state<string | null>(null);

  constructor() {
    setTokenProvider(() => this.token);
  }

  /** 应用启动时恢复并静默校验 */
  async restore(): Promise<void> {
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(KEY);
    } catch {
      /* 隐私模式 */
    }
    if (saved) await this.unlock(saved, true);
  }

  async unlock(candidate: string, silent = false): Promise<boolean> {
    const t = candidate.trim();
    if (!t) {
      this.error = '请输入管理 Token';
      return false;
    }
    this.verifying = true;
    this.error = null;
    try {
      const res = await apiVerify(t);
      this.token = t;
      this.unlocked = res.unlocked;
      this.simulationEnabled = res.simulation_enabled;
      try {
        sessionStorage.setItem(KEY, t);
      } catch {
        /* 忽略 */
      }
      return true;
    } catch (e) {
      this.token = null;
      this.unlocked = false;
      if (!silent) this.error = e instanceof ApiRequestError && e.status === 403 ? 'Token 无效' : '无法验证 Token（服务不可达？）';
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        /* 忽略 */
      }
      return false;
    } finally {
      this.verifying = false;
    }
  }

  lock(): void {
    this.token = null;
    this.unlocked = false;
    this.error = null;
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* 忽略 */
    }
  }
}

export const session = new SessionStore();
