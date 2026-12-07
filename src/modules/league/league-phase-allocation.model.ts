import mongoose from 'mongoose';
import { ILeaguePhaseAllocationDoc, ILeaguePhaseAllocationModel } from './league-phase-allocation.interfaces';

const leaguePhaseAllocationSchema = new mongoose.Schema<ILeaguePhaseAllocationDoc, ILeaguePhaseAllocationModel>(
  {
    leagueSlug: { type: String, required: true },
    phase: { type: Number, required: true },
    player: { type: String, required: true },
    scoreboard: { type: String, required: true },
    shards: { type: Number, required: true },
    remainingShards: { type: Number, required: true },
    potentialEmberValue: { type: Number, required: true },
    status: { type: String, required: true, enum: ['PENDING', 'APPLYING', 'APPLIED', 'FAILED'], default: 'PENDING' },
    attempts: { type: Number, required: true, default: 0 },
    error: { type: String, default: null },
    waitingSince: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'leaguePhaseAllocations',
  }
);

leaguePhaseAllocationSchema.index({ leagueSlug: 1, phase: 1, player: 1 }, { unique: true });

const LeaguePhaseAllocation = mongoose.model<ILeaguePhaseAllocationDoc, ILeaguePhaseAllocationModel>(
  'LeaguePhaseAllocation',
  leaguePhaseAllocationSchema
);

export default LeaguePhaseAllocation;
