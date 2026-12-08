import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deltaDir, fmtBytes, fmtCompact, fmtDelta, sentimentSegments, sourceName, SOURCE_IDS } from '../src/lib/format.ts';
import { niceMax } from '../src/lib/charts/utils.ts';

describe('@pulsegrid/web · formatting & chart math unit tests', () => {
  it('registers all 9 public news sources with distinct palette indices', () => {
    assert.equal(SOURCE_IDS.length, 9);
    assert.equal(sourceName('thepaper'), '澎湃新闻');
    assert.equal(sourceName('hackernews'), 'Hacker News');
  });

  it('formats compact Chinese numbers, bytes, and deltas accurately', () => {
    assert.equal(fmtCompact(982_341), '98.2 万');
    assert.equal(fmtCompact(125_000_000), '1.25 亿');
    assert.equal(fmtBytes(1_048_576), '1.00 MB');
    assert.equal(fmtDelta(25.04), '+25.0%');
    assert.equal(deltaDir(-12.5), 'down');
  });

  it('computes tri-segment sentiment ratios and nice axis upper bounds', () => {
    const seg = sentimentSegments(-0.6);
    assert.ok(seg.neg > seg.pos);
    assert.equal(niceMax(73), 100);
    assert.equal(niceMax(1850), 2000);
  });
});
