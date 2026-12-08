import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const proxyTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8787';

  return {
    plugins: [sveltekit()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          configure(_proxy, options) {
            const httpMod = 'node:' + 'http';
            void import(httpMod).then(
              (m: { Agent: new (opts: Record<string, unknown>) => ProxyOptions['agent'] }) => {
                options.agent = new m.Agent({
                  keepAlive: true,
                  keepAliveMsecs: 30_000,
                  maxSockets: 32,
                  maxFreeSockets: 16
                });
              }
            );
          }
        }
      }
    },
    build: {
      target: 'es2022',
      cssTarget: 'chrome111',
      cssMinify: 'esbuild'
    },
    css: {
      devSourcemap: true
    }
  };
});
