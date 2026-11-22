import logger from '../logger/logger';
import Config from '../config/config.model';
import LeaguePhaseState from './league-phase.model';

/**
 * Publishes the leaderboard of a league up to a completed phase.
 *
 * The lobby leaderboard reaches up to the league's highest COMPLETED phase
 * (GET /leagues/phases/current, leaderboardPhase) and reads the
 * `playerStatsPhaseN` collections for phases 1..N. Phase automation marks the
 * phase COMPLETED before running its actions; this makes sure of it and turns
 * the leaderboard on.
 */
export async function publishLeaderboard(
  leagueSlug: string,
  phaseNumber: number
): Promise<void> {
  logger.info(`[publish-leaderboard] Publishing phase ${phaseNumber} of league "${leagueSlug}"`);

  await LeaguePhaseState.updateOne(
    { leagueSlug, phase: phaseNumber },
    { $set: { state: 'COMPLETED' } },
    { upsert: true }
  ).exec();

  await Config.findOneAndUpdate(
    { entity: 'lobby', key: 'show-leaderboard' },
    { $set: { value: 'true' } },
    { upsert: true }
  ).exec();

  logger.info(`[publish-leaderboard] Leaderboard of league "${leagueSlug}" reaches phase ${phaseNumber}`);
}
