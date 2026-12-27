import { describe, expect, it } from '@jest/globals';
import { sanitizeBody } from './sanitizeBody';

describe('sanitizeBody', () => {
  it('keeps the scoreboard names of initRunWithScores', () => {
    const scores = { $dungeon: { 'do2.config.ec.level1Zones': 0 } };
    expect(sanitizeBody({ slug: 'do2-s3-pro', initRunWithScores: scores })).toEqual({ slug: 'do2-s3-pro', initRunWithScores: scores });
  });

  it('strips operators from the other fields', () => {
    expect(sanitizeBody({ slug: { $ne: null } })).toEqual({ slug: {} });
  });
});
