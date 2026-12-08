import { z } from 'zod';
import { alertStatusSchema, alertTypeSchema, categorySchema, qBool, sentimentSchema, severitySchema, sourceIdSchema } from './common';

const limit = (def: number, max: number) => z.coerce.number().int().min(1).max(max).default(def);

export const windowSchema = z.enum(['1h', '6h', '24h', '7d', 'all']).default('24h');
export const WINDOW_MS: Record<string, number> = { '1h': 3_600_000, '6h': 21_600_000, '24h': 86_400_000, '7d': 604_800_000 };

export const boardQuery = z.object({
  scope: z.union([z.literal('all'), sourceIdSchema]).default('all'),
  category: categorySchema.optional(),
  window: windowSchema,
  limit: limit(50, 100)
});

export const newsQuery = z.object({
  source: sourceIdSchema.optional(),
  category: categorySchema.optional(),
  sentiment: sentimentSchema.optional(),
  topic_id: z.string().max(64).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  has_body: qBool.optional(),
  since: z.string().datetime().optional(),
  until: z.string().datetime().optional(),
  sort: z.enum(['time', 'heat']).default('time'),
  limit: limit(30, 100),
  cursor: z.string().max(400).optional()
});

export const searchQuery = z.object({
  q: z.string().trim().min(1).max(100),
  limit: limit(10, 30)
});

export const seriesQuery = z.object({
  granularity: z.enum(['minute', 'hour']).default('hour'),
  limit: limit(48, 500)
});

export const topicsQuery = z.object({
  min_platforms: z.coerce.number().int().min(1).max(20).default(1),
  sort: z.enum(['resonance', 'recent', 'heat']).default('resonance'),
  limit: limit(30, 100)
});

export const alertsQuery = z.object({
  status: alertStatusSchema.optional(),
  severity: severitySchema.optional(),
  type: alertTypeSchema.optional(),
  simulated: qBool.optional(),
  limit: limit(30, 100),
  cursor: z.string().max(400).optional()
});

export const alertPatch = z
  .object({
    status: alertStatusSchema.optional(),
    note: z.string().max(1000).nullable().optional()
  })
  .refine((v) => v.status !== undefined || v.note !== undefined, { message: '至少提供 status 或 note' });

export const runsQuery = z.object({
  source: sourceIdSchema.optional(),
  limit: limit(30, 100)
});

export const simulateBody = z
  .object({
    kind: alertTypeSchema.default('burst_spike'),
    severity: severitySchema.default('P1'),
    item_id: z.string().max(64).optional()
  })
  .default({});
