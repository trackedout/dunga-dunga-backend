import { describe, expect, it } from '@jest/globals';
import { dropScoresOfResetRuns } from './league.run-scores';

const score = (key: string, runId?: string) => ({
  player: 'ArghosMC',
  slug: 'do2-s3-hardcore',
  key,
  value: 24,
  metadata: new Map(runId ? [['run-id', runId]] : []),
});

const resetRuns =
  (...runIds: string[]) =>
  async (runId: string) =>
    runIds.includes(runId);

const keysOf = (scores: { key: string }[]) => scores.map((s) => s.key);

describe('dropScoresOfResetRuns', () => {
  it('drops the scores of a run whose scores were reset', async () => {
    const kept = await dropScoresOfResetRuns([score('do2.lifetime.escaped.crowns', 'lost-run')], resetRuns('lost-run'));
    expect(kept).toEqual([]);
  });

  it('keeps the scores of a run that was not reset', async () => {
    const kept = await dropScoresOfResetRuns([score('do2.lifetime.escaped.crowns', 'won-run')], resetRuns('lost-run'));
    expect(keysOf(kept)).toEqual(['do2.lifetime.escaped.crowns']);
  });

  it('keeps the scores that name no run', async () => {
    const kept = await dropScoresOfResetRuns([score('do2.lifetime.escaped.crowns')], resetRuns('lost-run'));
    expect(keysOf(kept)).toEqual(['do2.lifetime.escaped.crowns']);
  });

  it('reads a run id stored in a plain object', async () => {
    const plain = { ...score('do2.wins'), metadata: { 'run-id': 'lost-run' } as never };
    const kept = await dropScoresOfResetRuns([plain], resetRuns('lost-run'));
    expect(kept).toEqual([]);
  });

  it('looks up each run once', async () => {
    const lookedUp: string[] = [];
    const lookup = async (runId: string) => {
      lookedUp.push(runId);
      return false;
    };
    await dropScoresOfResetRuns([score('do2.wins', 'run'), score('do2.runs', 'run')], lookup);
    expect(lookedUp).toEqual(['run']);
  });
});
