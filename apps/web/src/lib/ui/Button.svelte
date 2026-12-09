<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  interface Props extends HTMLButtonAttributes {
    variant?: 'default' | 'primary' | 'accent' | 'ghost';
    compact?: boolean;
    icon?: boolean;
    children?: Snippet;
  }

  let { variant = 'default', compact = false, icon = false, children, class: cls = '', type = 'button', ...rest }: Props = $props();
</script>

<button
  {type}
  class="btn {variant === 'default' ? '' : `btn--${variant}`} {compact ? 'btn--compact' : ''} {icon ? 'btn--icon' : ''} {cls}"
  {...rest}
>
  {@render children?.()}
</button>
