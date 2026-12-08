import mongoose from 'mongoose';
import logger from '../logger/logger';
import { getLeagueBySlug } from './league.service';
import LeaguePhaseStats from './league-phase-stats.model';

// Tomes submitted to the shop are counted from trade-requested events, which
// name the scoreboard they spent from.
export const TOMES_SCOREBOARD = 'do2.lifetime.escaped.tomes';

const countEvents = (eventName: string) => ({
  $sum: { $cond: [{ $eq: ['$name', eventName] }, 1, 0] },
});

/**
 * Computes player stats for one league phase by aggregating the events of the
 * league's own runs, without the league's excluded players, and replaces the `leaguePhaseStats` documents of that
 * league and phase with the result.
 */
export async function computePhaseStats(
  leagueSlug: string,
  phaseNumber: number,
  startDate: Date,
  endDate: Date
): Promise<void> {
  const league = await getLeagueBySlug(leagueSlug);
  if (!league) {
    throw new Error(`League "${leagueSlug}" not found`);
  }
  if (!mongoose.connection.db) {
    throw new Error('No database connection available');
  }
  const db = mongoose.connection.db;

  logger.info(
    `[compute-stats] Computing stats for league "${league.slug}" phase ${phaseNumber} ` +
      `(${startDate.toISOString()} to ${endDate.toISOString()})`
  );

  // Excluded players get no stats, so they cannot take a leaderboard place. mongo-scripts/backfill-phase-stats.js
  // in davybones copies this pipeline, change both together
  const excludedPlayers = league.phaseTransition?.excludedPlayers ?? [];

  const pipeline = [
    {
      $match: {
        server: { $regex: /d[0-9]{3}|lobby/ },
        player: { $nin: excludedPlayers },
        createdAt: { $gte: startDate, $lt: endDate },
        $or: [
          { name: { $regex: /^game-(won|lost)$/ } },
          { name: 'trade-requested', 'metadata.source-scoreboard': TOMES_SCOREBOARD, 'metadata.slug': league.slug },
          { name: { $regex: /^difficulty-selected-.*/ } },
        ],
      },
    },
    {
      $lookup: {
        from: 'claims',
        localField: 'metadata.run-id',
        foreignField: 'metadata.run-id',
        as: 'claimDetails',
      },
    },
    { $unwind: { path: '$claimDetails', preserveNullAndEmptyArrays: true } },
    // Tome trades are already scoped to the league by their own slug
    {
      $match: {
        $or: [{ name: 'trade-requested' }, { 'claimDetails.metadata.slug': league.slug }],
      },
    },
    {
      $group: {
        _id: '$player',
        wins: countEvents('game-won'),
        losses: countEvents('game-lost'),
        easy: countEvents('difficulty-selected-easy'),
        medium: countEvents('difficulty-selected-medium'),
        hard: countEvents('difficulty-selected-hard'),
        deadly: countEvents('difficulty-selected-deadly'),
        deepFrost: countEvents('difficulty-selected-deepfrost'),
        tomesSubmitted: {
          $sum: { $cond: [{ $eq: ['$name', 'trade-requested'] }, { $toInt: '$metadata.source-count' }, 0] },
        },
      },
    },
    {
      $project: {
        _id: 0,
        player: '$_id',
        stats: {
          total: { $add: ['$wins', '$losses'] },
          easy: '$easy',
          medium: '$medium',
          hard: '$hard',
          deadly: '$deadly',
          deepFrost: '$deepFrost',
          wins: '$wins',
          losses: '$losses',
          tomesSubmitted: '$tomesSubmitted',
        },
      },
    },
  ];

  const playerStats = await db.collection('events').aggregate(pipeline).toArray();

  await LeaguePhaseStats.deleteMany({ leagueSlug: league.slug, phase: phaseNumber });
  if (playerStats.length > 0) {
    await LeaguePhaseStats.insertMany(
      playerStats.map(({ player, stats }) => ({ leagueSlug: league.slug, phase: phaseNumber, player, stats }))
    );
  }

  logger.info(
    `[compute-stats] Wrote ${playerStats.length} player stats for league "${league.slug}" phase ${phaseNumber}`
  );
}
