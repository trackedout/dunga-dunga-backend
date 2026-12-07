import { Model, Document, Types } from 'mongoose';

export type TransitionStepStatus = 'PENDING' | 'DONE' | 'FAILED';

// RUNNING: has steps left to run. DONE: every step is done. FAILED: a step ran out of attempts and needs an operator
export type TransitionStatus = 'RUNNING' | 'DONE' | 'FAILED';

export interface ITransitionStep {
  name: string;
  status: TransitionStepStatus;
  attempts: number;
  error?: string | null;
  nextAttemptAt?: Date | null;
  planned?: boolean;
}

export interface ILeaguePhaseTransition {
  leagueSlug: string;
  fromPhase: number;
  toPhase: number | null;
  // Kept from when the transition opened, so editing the league later does not move the stats window
  window: { start: Date; end: Date };
  status: TransitionStatus;
  steps: ITransitionStep[];
  leaseOwner?: string | null;
  leaseUntil?: Date | null;
}

export interface ILeaguePhaseTransitionDoc extends ILeaguePhaseTransition, Document<Types.ObjectId> {
  createdAt: Date;
  updatedAt: Date;
}

export interface ILeaguePhaseTransitionModel extends Model<ILeaguePhaseTransitionDoc> {}
