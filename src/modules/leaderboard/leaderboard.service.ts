import httpStatus from 'http-status';
import { ApiError } from '../errors';
import League from '../league/league.model';
import LeaguePhaseStats from '../league/league-phase-stats.model';
import { getLeaguePhases } from '../league/league.phases';
import { ILeagueDoc } from '../league/league.interfaces';
import { PhaseStatsRow, RankedPlayer, rankPlayers } from './leaderboard.ranking';

const SCORING_METRIC = 'tomes';

export interface Leaderboard {
  leagueSlug: string;
  displayName: string;
  leaderboardPhase: number | null;
  activePhase?: number;
  phases: { phase: number; start: string; end: string }[];
  players: RankedPlayer[];
}

const findLeague = async (slug: string): Promise<ILeagueDoc> => {
  const league = await League.findOne({ slug }).exec();
  if (!league) throw new ApiError(httpStatus.NOT_FOUND, `League not found: ${slug}`);
  return league;
};

const requireTomesScoring = (league: ILeagueDoc): number[] => {
  if (!league.scoring) {
    throw new ApiError(httpStatus.BAD_REQUEST, `League ${league.slug} has no scoring, so it has no leaderboard`);
  }
  if (league.scoring.metric !== SCORING_METRIC) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `League ${league.slug} scores by "${league.scoring.metric}", only "${SCORING_METRIC}" has a leaderboard`
    );
  }
  return league.scoring.pointsForPosition;
};

const findCompletedPhaseStats = async (leagueSlug: string, lastPhase: number): Promise<PhaseStatsRow[]> =>
  LeaguePhaseStats.find({ leagueSlug, phase: { $gte: 1, $lte: lastPhase } })
    .lean()
    .exec();

export const getLeaderboard = async (slug: string): Promise<Leaderboard> => {
  const league = await findLeague(slug);
  const pointsForPosition = requireTomesScoring(league);
  const { leaderboardPhase, activePhase, phases, displayName } = await getLeaguePhases(league);
  const rows = leaderboardPhase === null ? [] : await findCompletedPhaseStats(league.slug, leaderboardPhase);

  return {
    leagueSlug: league.slug,
    displayName,
    leaderboardPhase,
    ...(activePhase !== null && { activePhase }),
    phases: phases.map(({ phase, start, end }) => ({ phase, start, end })),
    players: rankPlayers({
      rows,
      lastPhase: leaderboardPhase ?? 0,
      pointsForPosition,
      excludedPlayers: league.phaseTransition?.excludedPlayers ?? [],
    }),
  };
};
