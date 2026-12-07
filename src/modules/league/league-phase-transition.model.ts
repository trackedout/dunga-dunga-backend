import mongoose from 'mongoose';
import { ILeaguePhaseTransitionDoc, ILeaguePhaseTransitionModel } from './league-phase-transition.interfaces';

const stepSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    status: { type: String, required: true, enum: ['PENDING', 'DONE', 'FAILED'], default: 'PENDING' },
    attempts: { type: Number, required: true, default: 0 },
    error: { type: String, default: null },
    nextAttemptAt: { type: Date, default: null },
    planned: { type: Boolean, default: false },
  },
  { _id: false }
);

const leaguePhaseTransitionSchema = new mongoose.Schema<ILeaguePhaseTransitionDoc, ILeaguePhaseTransitionModel>(
  {
    leagueSlug: { type: String, required: true },
    fromPhase: { type: Number, required: true },
    toPhase: { type: Number, default: null },
    window: {
      start: { type: Date, required: true },
      end: { type: Date, required: true },
    },
    status: { type: String, required: true, enum: ['RUNNING', 'DONE', 'FAILED'], default: 'RUNNING' },
    steps: { type: [stepSchema], default: [] },
    leaseOwner: { type: String, default: null },
    leaseUntil: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'leaguePhaseTransitions',
  }
);

leaguePhaseTransitionSchema.index({ leagueSlug: 1, fromPhase: 1 }, { unique: true });
leaguePhaseTransitionSchema.index({ status: 1 });

const LeaguePhaseTransition = mongoose.model<ILeaguePhaseTransitionDoc, ILeaguePhaseTransitionModel>(
  'LeaguePhaseTransition',
  leaguePhaseTransitionSchema
);

export default LeaguePhaseTransition;
