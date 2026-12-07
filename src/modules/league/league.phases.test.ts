import { describe, expect, it } from '@jest/globals';
import { assertLeagueIsInPhase } from './league.phases';

const league = {
  slug: 'qtest-season',
  displayName: 'Test Season',
  phases: [
    { phase: 1, start: '2026-01-01T00:00:00Z', end: '2026-01-15T00:00:00Z' },
    { phase: 2, start: '2026-01-15T01:00:00Z', end: '2026-01-29T01:00:00Z' },
  ],
};

const queueAt = (iso: string, phases = league.phases) => () => assertLeagueIsInPhase({ ...league, phases }, new Date(iso));

describe('assertLeagueIsInPhase', () => {
  it('allows queueing during a phase', () => {
    expect(queueAt('2026-01-10T00:00:00Z')).not.toThrow();
  });

  it('allows queueing at the start of a phase', () => {
    expect(queueAt('2026-01-15T01:00:00Z')).not.toThrow();
  });

  it('blocks queueing at the end of a phase', () => {
    expect(queueAt('2026-01-15T00:00:00Z')).toThrow("'Test Season' is between phases, phase 2 opens at 2026-01-15T01:00:00.000Z");
  });

  it('blocks queueing before the first phase', () => {
    expect(queueAt('2025-12-31T00:00:00Z')).toThrow('phase 1 opens at');
  });

  it('blocks queueing after the last phase', () => {
    expect(queueAt('2026-02-01T00:00:00Z')).toThrow("'Test Season' has played its last phase and can no longer be queued");
  });

  it('allows queueing a league without phases', () => {
    expect(queueAt('2026-02-01T00:00:00Z', [])).not.toThrow();
  });
});
