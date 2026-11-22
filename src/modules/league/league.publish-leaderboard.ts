import logger from '../logger/logger';
import LeaguePhaseState from './league-phase.model';
import { getServerSettings } from '../settings/settings.service';

/**
 * Publishes the leaderboard of a league up to a completed phase.
 *
 * The lobby leaderboard reaches up to the league's highest COMPLETED phase
 * (GET /leagues/phases/current, leaderboardPhase) and reads the
 * `leaguePhaseStats` documents of the league for phases 1..N. Phase automation marks the
 * phase COMPLETED before running its actions; this makes sure of it. Whether the
 * lobby shows the leaderboard is the authored settings' lobby.showLeaderboard,
 * which this does not change.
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

  const settings = await getServerSettings();
  if (!settings.lobby.showLeaderboard) {
    logger.warn(`[publish-leaderboard] Settings '${settings.slug}' have lobby.showLeaderboard false, the lobby hides the leaderboard`);
  }

  logger.info(`[publish-leaderboard] Leaderboard of league "${leagueSlug}" reaches phase ${phaseNumber}`);
}
