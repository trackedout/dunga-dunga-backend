import { describe, expect, it } from '@jest/globals';
import { formatDuration, phaseEndedMessage } from './league.phase-messages';

const MINUTE = 60 * 1000;

describe('formatDuration', () => {
  it.each([
    [20 * 1000, 'less than a minute'],
    [1 * MINUTE, '1 minute'],
    [4 * MINUTE + 50 * 1000, '5 minutes'],
    [59 * MINUTE, '59 minutes'],
    [60 * MINUTE, '1 hour'],
    [14 * 24 * 60 * MINUTE, '14 days'],
  ])('formats %p ms as %p', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});

describe('phaseEndedMessage', () => {
  const now = new Date('2026-01-15T00:00:00Z');

  it('says the season is over after the last phase', () => {
    expect(phaseEndedMessage('S3', 12, undefined, now)).toBe('[S3] Phase 12 has ended, that was the last phase of the season');
  });

  it('leaves out the break when the next phase is already open', () => {
    expect(phaseEndedMessage('S3', 1, { phase: 2, start: '2026-01-15T00:00:00Z', end: '2026-01-29T00:00:00Z' }, now)).toBe('[S3] Phase 1 has ended');
  });
});
