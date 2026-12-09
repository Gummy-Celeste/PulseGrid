import path from 'node:path';
import { defineWorkersConfig, readD1Migrations } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig(async () => {
  const migrationsPath = path.join(__dirname, 'migrations');
  const migrations = await readD1Migrations(migrationsPath);

  return {
    test: {
      setupFiles: ['./test/setup.ts'],
      poolOptions: {
        workers: {
          singleWorker: true,
          isolatedStorage: false,
          wrangler: { configPath: './wrangler.toml' },
          miniflare: {
            bindings: {
              TEST_MIGRATIONS: migrations,
              INGEST_HMAC_SECRET: 'test-hmac-secret-0123456789abcdef',
              ADMIN_API_TOKEN: 'test-admin-token-0123456789abcdef',
              SSE_POLL_SECONDS: '1',
              SSE_HEARTBEAT_SECONDS: '3',
              SSE_MAX_LIFETIME_SECONDS: '10'
            }
          }
        }
      }
    }
  };
});
