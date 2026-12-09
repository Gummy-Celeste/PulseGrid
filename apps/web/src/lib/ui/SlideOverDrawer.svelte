<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    open: boolean;
    label: string;
    onclose: () => void;
    children: Snippet;
  }
  let { open, label, onclose, children }: Props = $props();

  let el: HTMLElement | undefined = $state();
  let returnFocus: HTMLElement | null = null;
  let wasOpen = false;

  $effect(() => {
    if (!el) return;
    if (open && !wasOpen) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      queueMicrotask(() => el?.focus({ preventScroll: true }));
    } else if (!open && wasOpen) {
      const target = returnFocus;
      returnFocus = null;
      if (target && document.contains(target)) {
        queueMicrotask(() => target.focus({ preventScroll: true }));
      }
    }
    wasOpen = open;
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      onclose();
    }
  }
</script>

<div class="inspector-backdrop" data-open={open} aria-hidden="true" onclick={onclose}></div>

<aside
  class="inspector"
  data-open={open}
  aria-label={label}
  aria-hidden={!open}
  inert={!open}
  tabindex="-1"
  bind:this={el}
  {onkeydown}
>
  {@render children()}
</aside>

<style>
  @layer components {
    .inspector:focus,
    .inspector:focus-visible {
      outline: none;
      box-shadow: var(--shadow-drawer);
    }
  }
</style>
