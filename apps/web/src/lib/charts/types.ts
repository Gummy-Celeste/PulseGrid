import type { Severity } from '$lib/api/types';

export interface TrendSeries {
  key: string;
  label: string;
  plat?: number;
  points: { t: number; v: number }[];
}

export interface TrendMarker {
  id: string;
  t: number;
  severity: Severity;
  title: string;
  simulated: boolean;
}
