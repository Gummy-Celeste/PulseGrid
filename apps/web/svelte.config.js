import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  compilerOptions: {
    // 强制 Svelte 5 Runes 模式：禁用任何遗留 `$:` / `export let` 语法
    runes: true
  },
  kit: {
    // 纯 SPA：数据全部来自独立的 Edge API（CORS + SSE），产物可直接托管于 Cloudflare Pages / Workers Assets
    adapter: adapter({ pages: 'build', assets: 'build', fallback: 'index.html', precompress: false, strict: false }),
    alias: {
      $modules: 'src/modules',
      $ui: 'src/lib/ui',
      $styles: 'src/styles'
    }
  }
};

export default config;
