import { Model, Document, Types } from 'mongoose';

export type TransitionStepStatus = 'PENDING' | 'DONE' | 'FAILED';

// RUNNING: has steps left to run. DONE: every step is done. FAILED: a step ran out of attempts and needs an operator
export type TransitionStatus = 'RUNNING' | 'DONE' | 'FAILED';

export interface ITransitionStep {
  name: string;
  status: TransitionStepStatus;
  attempts: number;
  error?: string | null;
  // The step is not retried before this time
  nextAttemptAt?: Date | null;
  // Set by steps that compute a plan once and apply it over several attempts
  planned?: boolean;
}

// One end of a phase. The unique key (leagueSlug, fromPhase) makes the transition happen once
export interface ILeaguePhaseTransition {
  leagueSlug: string;
  fromPhase: number;
  // Null when fromPhase is the last phase
  toPhase: number | null;
  // The schedule of fromPhase when the transition opened, so a later edit of the league does not move the stats window
  window: { start: Date; end: Date };
  status: TransitionStatus;
  steps: ITransitionStep[];
  // The runner that may write to this record, until leaseUntil
  leaseOwner?: string | null;
  leaseUntil?: Date | null;
}

export interface ILeaguePhaseTransitionDoc extends ILeaguePhaseTransition, Document<Types.ObjectId> {
  createdAt: Date;
  updatedAt: Date;
}

export interface ILeaguePhaseTransitionModel extends Model<ILeaguePhaseTransitionDoc> {}
