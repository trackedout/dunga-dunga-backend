export interface PhaseStatsRow {
  phase: number;
  player: string;
  stats: { tomesSubmitted: number; total: number; wins: number };
}

export interface PlayerPhaseResult {
  points: number;
  tomesSubmitted: number;
  runs: number;
  wins: number;
}

export interface RankedPlayer {
  rank: number;
  player: string;
  totalPoints: number;
  perPhase: Record<string, PlayerPhaseResult>;
}

export interface RankingInput {
  rows: PhaseStatsRow[];
  // Phases 1..lastPhase count, the same window the lobby leaderboard reads
  lastPhase: number;
  pointsForPosition: number[];
  excludedPlayers: string[];
}

const descending = (a: number, b: number): number => b - a;

const distinctDescending = (values: number[]): number[] => [...new Set(values)].sort(descending);

const byRankThenName = (a: RankedPlayer, b: RankedPlayer): number =>
  a.rank - b.rank || a.player.localeCompare(b.player);

// Same points as the lobby: the position is the index of the player's tome count among the distinct
// counts of the phase, and positions past the end of the array earn nothing
const pointsForTomes = (tomes: number, distinctTomes: number[], pointsForPosition: number[]): number =>
  pointsForPosition[distinctTomes.indexOf(tomes)] ?? 0;

const phaseNumbers = (lastPhase: number): number[] => Array.from({ length: lastPhase }, (_, index) => index + 1);

export const rankPlayers = ({ rows, lastPhase, pointsForPosition, excludedPlayers }: RankingInput): RankedPlayer[] => {
  const excluded = new Set(excludedPlayers.map((name) => name.toLowerCase()));
  const scoringRows = rows.filter((row) => row.stats.tomesSubmitted > 0 && !excluded.has(row.player.toLowerCase()));
  const perPlayer = new Map<string, Record<string, PlayerPhaseResult>>();

  for (const phase of phaseNumbers(lastPhase)) {
    const phaseRows = scoringRows.filter((row) => row.phase === phase);
    const distinctTomes = distinctDescending(phaseRows.map((row) => row.stats.tomesSubmitted));

    for (const { player, stats } of phaseRows) {
      const results = perPlayer.get(player) ?? {};
      results[String(phase)] = {
        points: pointsForTomes(stats.tomesSubmitted, distinctTomes, pointsForPosition),
        tomesSubmitted: stats.tomesSubmitted,
        runs: stats.total,
        wins: stats.wins,
      };
      perPlayer.set(player, results);
    }
  }

  const totals = [...perPlayer].map(([player, perPhase]) => ({
    player,
    perPhase,
    totalPoints: Object.values(perPhase).reduce((sum, result) => sum + result.points, 0),
  }));
  const distinctTotals = distinctDescending(totals.map((entry) => entry.totalPoints));

  return totals
    .map((entry) => ({ ...entry, rank: distinctTotals.indexOf(entry.totalPoints) + 1 }))
    .sort(byRankThenName);
};
