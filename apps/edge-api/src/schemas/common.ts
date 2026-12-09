import { z } from 'zod';
import {
  ALERT_STATUSES,
  ALERT_TYPES,
  CATEGORIES,
  SENTIMENT_LABELS,
  SEVERITIES,
  SOURCE_IDS
} from '@pulsegrid/shared-types';

export const sourceIdSchema = z.enum(SOURCE_IDS);
export const categorySchema = z.enum(CATEGORIES);
export const sentimentSchema = z.enum(SENTIMENT_LABELS);
export const alertTypeSchema = z.enum(ALERT_TYPES);
export const severitySchema = z.enum(SEVERITIES);
export const alertStatusSchema = z.enum(ALERT_STATUSES);

/** UTC ISO-8601（允许 `Z` 或 `+00:00`），统一归一为 `toISOString()` 形式便于字典序比较 */
export const isoUtc = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)) && /(Z|[+-]00:?00)$/.test(s), { message: '必须是 UTC ISO-8601 时间' })
  .transform((s) => new Date(s).toISOString());

export const hex = (len: number) => z.string().regex(new RegExp(`^[a-f0-9]{${len}}$`), `必须是 ${len} 位小写 hex`);

export const idSchema = hex(24);

/** 查询串布尔 */
export const qBool = z.enum(['1', '0', 'true', 'false']).transform((v) => v === '1' || v === 'true');
