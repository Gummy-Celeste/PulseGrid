<script lang="ts">
  import { sentimentSegments, SENTIMENT_LABEL } from '$lib/format';
  import type { SentimentLabel } from '$lib/api/types';

  let { score, label }: { score: number; label?: SentimentLabel } = $props();
  const seg = $derived(sentimentSegments(score));
  const text = $derived(`${label ? SENTIMENT_LABEL[label] : ''} ${score >= 0 ? '+' : '−'}${Math.abs(score).toFixed(2)}`.trim());
</script>

<span class="senti" style:--neg={seg.neg} style:--neu={seg.neu} style:--pos={seg.pos} role="img" aria-label="情感极性 {text}" title={text}>
  <i></i><i></i><i></i>
</span>
