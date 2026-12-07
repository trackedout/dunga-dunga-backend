import { describe, expect, it } from '@jest/globals';
import { PhaseStatsRow, RankingInput, rankPlayers } from './leaderboard.ranking';

const row = (phase: number, player: string, tomesSubmitted: number): PhaseStatsRow => ({
  phase,
  player,
  stats: { tomesSubmitted, total: tomesSubmitted * 2, wins: tomesSubmitted },
});

const rank = (overrides: Partial<RankingInput>) =>
  rankPlayers({ rows: [], lastPhase: 1, pointsForPosition: [10, 6, 3], excludedPlayers: [], ...overrides });

const summary = (overrides: Partial<RankingInput>) =>
  rank(overrides).map(({ rank, player, totalPoints }) => ({ rank, player, totalPoints }));

describe('rankPlayers', () => {
  it('awards points by the position of the tome count in a phase', () => {
    const rows = [row(1, 'Ann', 5), row(1, 'Bob', 3), row(1, 'Cy', 1)];

    expect(summary({ rows })).toEqual([
      { rank: 1, player: 'Ann', totalPoints: 10 },
      { rank: 2, player: 'Bob', totalPoints: 6 },
      { rank: 3, player: 'Cy', totalPoints: 3 },
    ]);
  });

  it('gives players with equal tomes the same points, and the next rank follows without a gap', () => {
    const rows = [row(1, 'Ann', 5), row(1, 'Bob', 5), row(1, 'Cy', 2)];

    expect(summary({ rows })).toEqual([
      { rank: 1, player: 'Ann', totalPoints: 10 },
      { rank: 1, player: 'Bob', totalPoints: 10 },
      { rank: 2, player: 'Cy', totalPoints: 6 },
    ]);
  });

  it('gives 0 points past the end of the points array', () => {
    const rows = [row(1, 'Ann', 4), row(1, 'Bob', 3), row(1, 'Cy', 2), row(1, 'Dee', 1)];

    expect(rank({ rows }).find((entry) => entry.player === 'Dee')?.totalPoints).toBe(0);
  });

  it('still lists a player who scored 0 points', () => {
    const rows = [row(1, 'Ann', 4), row(1, 'Bob', 3), row(1, 'Cy', 2), row(1, 'Dee', 1)];

    expect(rank({ rows })).toHaveLength(4);
  });

  it('ignores players without tomes', () => {
    expect(rank({ rows: [row(1, 'Ann', 0)] })).toEqual([]);
  });

  it('sums the points of every phase and shares a rank on equal totals', () => {
    const rows = [row(1, 'Ann', 5), row(1, 'Bob', 3), row(2, 'Ann', 1), row(2, 'Bob', 4)];

    expect(summary({ rows, lastPhase: 2 })).toEqual([
      { rank: 1, player: 'Ann', totalPoints: 16 },
      { rank: 1, player: 'Bob', totalPoints: 16 },
    ]);
  });

  it('counts a phase nobody submitted tomes in without giving rows', () => {
    const rows = [row(1, 'Ann', 5), row(3, 'Ann', 2)];

    expect(rank({ rows, lastPhase: 3 })[0]?.perPhase).toEqual({
      '1': { points: 10, tomesSubmitted: 5, runs: 10, wins: 5 },
      '3': { points: 10, tomesSubmitted: 2, runs: 4, wins: 2 },
    });
  });

  it('ignores phases after lastPhase', () => {
    const rows = [row(1, 'Ann', 5), row(2, 'Bob', 5)];

    expect(summary({ rows, lastPhase: 1 })).toEqual([{ rank: 1, player: 'Ann', totalPoints: 10 }]);
  });

  it('returns nothing before the first phase ends', () => {
    expect(rank({ rows: [row(1, 'Ann', 5)], lastPhase: 0 })).toEqual([]);
  });

  it('leaves out excluded players before positions are assigned', () => {
    const rows = [row(1, 'Staff', 9), row(1, 'Ann', 5)];

    expect(summary({ rows, excludedPlayers: ['staff'] })).toEqual([{ rank: 1, player: 'Ann', totalPoints: 10 }]);
  });

  it('sorts equal ranks by player name', () => {
    const rows = [row(1, 'Zed', 5), row(1, 'Amy', 5)];

    expect(rank({ rows }).map((entry) => entry.player)).toEqual(['Amy', 'Zed']);
  });
});
