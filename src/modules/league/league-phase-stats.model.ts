import mongoose from 'mongoose';
import { ILeaguePhaseStatsDoc, ILeaguePhaseStatsModel } from './league-phase-stats.interfaces';

const statNumber = { type: Number, required: true, default: 0 };

const leaguePhaseStatsSchema = new mongoose.Schema<ILeaguePhaseStatsDoc, ILeaguePhaseStatsModel>(
  {
    leagueSlug: { type: String, required: true },
    phase: { type: Number, required: true },
    player: { type: String, required: true },
    stats: {
      total: statNumber,
      easy: statNumber,
      medium: statNumber,
      hard: statNumber,
      deadly: statNumber,
      deepFrost: statNumber,
      wins: statNumber,
      losses: statNumber,
      tomesSubmitted: statNumber,
    },
  },
  {
    collection: 'leaguePhaseStats',
  }
);

leaguePhaseStatsSchema.index({ leagueSlug: 1, phase: 1, player: 1 }, { unique: true });

const LeaguePhaseStats = mongoose.model<ILeaguePhaseStatsDoc, ILeaguePhaseStatsModel>(
  'LeaguePhaseStats',
  leaguePhaseStatsSchema
);

export default LeaguePhaseStats;
