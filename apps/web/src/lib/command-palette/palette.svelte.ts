/** Cmd/Ctrl + K 全局命令面板状态（单例）。 */
class CommandPaletteStore {
  open = $state(false);
  initialQuery = $state('');

  show(q = ''): void {
    this.initialQuery = q;
    this.open = true;
  }

  hide(): void {
    this.open = false;
  }

  toggle(): void {
    this.open = !this.open;
  }
}

export const palette = new CommandPaletteStore();
