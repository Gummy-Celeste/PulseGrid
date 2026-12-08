<script lang="ts">
  interface Props {
    checked: boolean;
    label: string;
    onchange?: (v: boolean) => void;
    disabled?: boolean;
    /** 开启时的强调色：default 为 iOS 原生绿 / warn 为琥珀橙（演练模式） */
    tone?: 'default' | 'warn';
  }
  let { checked = $bindable(), label, onchange, disabled = false, tone = 'default' }: Props = $props();

  function toggle() {
    if (disabled) return;
    checked = !checked;
    onchange?.(checked);
  }
</script>

<button
  type="button"
  role="switch"
  aria-checked={checked}
  class="switch"
  class:switch--warn={tone === 'warn'}
  {disabled}
  onclick={toggle}
>
  <span class="switch__track" aria-hidden="true">
    <span class="switch__thumb"></span>
  </span>
  <span class="switch__label">{label}</span>
</button>

<style>
  @layer components {
    .switch {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      min-block-size: var(--hit-min);
      padding-inline: var(--sp-2);
      border-radius: var(--radius-2);
      font-size: var(--fs-sm);
      font-weight: var(--fw-medium);
      color: var(--ink-2);
      user-select: none;
    }
    .switch:hover:not(:disabled) {
      color: var(--ink-1);
    }
    .switch:disabled {
      opacity: 0.45;
    }
    .switch__track {
      position: relative;
      display: inline-flex;
      align-items: center;
      inline-size: 2.625rem; /* 42px */
      block-size: 1.5rem;    /* 24px */
      padding: 2px;
      background: var(--bg-control-hover);
      border-radius: var(--radius-full);
      flex-shrink: 0;
      transition: background-color 220ms var(--ease-spring);
    }
    .switch__thumb {
      display: block;
      inline-size: 1.25rem; /* 20px */
      block-size: 1.25rem;  /* 20px */
      background: #ffffff;
      border-radius: 50%;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.20), 0 1px 1px rgba(0, 0, 0, 0.08);
      transition: transform 240ms var(--ease-spring);
    }
    .switch[aria-checked="true"] {
      color: var(--ink-1);
    }
    .switch[aria-checked="true"] .switch__track {
      background: var(--signal-online);
    }
    .switch--warn[aria-checked="true"] .switch__track {
      background: var(--sev-p2);
    }
    .switch[aria-checked="true"] .switch__thumb {
      transform: translate3d(1.125rem, 0, 0);
    }
  }
</style>
