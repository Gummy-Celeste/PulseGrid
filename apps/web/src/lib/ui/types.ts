export interface Column {
  key: string;
  label: string;
  /** CSS 轨道尺寸，如 '3rem' / 'minmax(14rem, 1fr)' */
  width: string;
  /** 1 = 始终显示；2 = 窄容器隐藏；3 = 中等容器起隐藏 */
  prio?: 1 | 2 | 3;
  align?: 'start' | 'end';
  /** 骨架占位宽度（与真实内容几何 1:1，避免 CLS） */
  skeleton?: string;
}
