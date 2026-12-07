import { Types } from 'mongoose';
import LeaguePhaseTransition from './league-phase-transition.model';
import { ILeaguePhaseTransitionDoc } from './league-phase-transition.interfaces';

const MONGO_DUPLICATE_KEY = 11000;

export class LeaseLostError extends Error {
  constructor(transition: Pick<ILeaguePhaseTransitionDoc, 'leagueSlug' | 'fromPhase'>) {
    super(`Lost the lease of the transition of league "${transition.leagueSlug}" phase ${transition.fromPhase}`);
  }
}

export interface OpenTransitionInput {
  leagueSlug: string;
  fromPhase: number;
  toPhase: number | null;
  window: { start: Date; end: Date };
  stepNames: string[];
}

// True when this call created the record, false when another runner already had
export const openTransition = async ({ leagueSlug, fromPhase, toPhase, window, stepNames }: OpenTransitionInput): Promise<boolean> => {
  const steps = stepNames.map((name) => ({ name, status: 'PENDING', attempts: 0 }));
  try {
    const result = await LeaguePhaseTransition.updateOne(
      { leagueSlug, fromPhase },
      { $setOnInsert: { toPhase, window, status: 'RUNNING', steps } },
      { upsert: true }
    ).exec();
    return result.upsertedCount === 1;
  } catch (e: any) {
    if (e?.code !== MONGO_DUPLICATE_KEY) {
      throw e;
    }
    return false;
  }
};

export const acquireLease = async (
  id: Types.ObjectId,
  owner: string,
  now: Date,
  leaseMs: number
): Promise<ILeaguePhaseTransitionDoc | null> =>
  LeaguePhaseTransition.findOneAndUpdate(
    {
      _id: id,
      status: 'RUNNING',
      $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }, { leaseOwner: owner }],
    },
    { $set: { leaseOwner: owner, leaseUntil: new Date(now.getTime() + leaseMs) } },
    { returnDocument: 'after' }
  ).exec();

// Writes only apply while this runner holds the lease, so a stalled runner cannot overwrite its successor
const stepFilter = (transition: ILeaguePhaseTransitionDoc, owner: string, stepName: string, status: string) => ({
  _id: transition._id,
  leaseOwner: owner,
  steps: { $elemMatch: { name: stepName, status } },
});

const assertWritten = (modifiedCount: number, transition: ILeaguePhaseTransitionDoc): void => {
  if (modifiedCount !== 1) {
    throw new LeaseLostError(transition);
  }
};

export const markStepDone = async (transition: ILeaguePhaseTransitionDoc, owner: string, stepName: string): Promise<void> => {
  const result = await LeaguePhaseTransition.updateOne(stepFilter(transition, owner, stepName, 'PENDING'), {
    $set: { 'steps.$.status': 'DONE', 'steps.$.error': null, 'steps.$.nextAttemptAt': null },
  }).exec();
  assertWritten(result.modifiedCount, transition);
};

export const markStepPlanned = async (transition: ILeaguePhaseTransitionDoc, owner: string, stepName: string): Promise<void> => {
  const result = await LeaguePhaseTransition.updateOne(stepFilter(transition, owner, stepName, 'PENDING'), {
    $set: { 'steps.$.planned': true },
  }).exec();
  assertWritten(result.modifiedCount, transition);
};

export interface StepFailure {
  error: string;
  retryAt: Date | null;
}

export const recordStepFailure = async (
  transition: ILeaguePhaseTransitionDoc,
  owner: string,
  stepName: string,
  { error, retryAt }: StepFailure
): Promise<void> => {
  const result = await LeaguePhaseTransition.updateOne(stepFilter(transition, owner, stepName, 'PENDING'), {
    $set: { 'steps.$.error': error, 'steps.$.nextAttemptAt': retryAt, 'steps.$.status': retryAt ? 'PENDING' : 'FAILED' },
    $inc: { 'steps.$.attempts': 1 },
  }).exec();
  assertWritten(result.modifiedCount, transition);
};

export const completeTransition = async (transition: ILeaguePhaseTransitionDoc, owner: string): Promise<boolean> => {
  const result = await LeaguePhaseTransition.updateOne(
    { _id: transition._id, leaseOwner: owner, steps: { $not: { $elemMatch: { status: { $ne: 'DONE' } } } } },
    { $set: { status: 'DONE', leaseOwner: null, leaseUntil: null } }
  ).exec();
  return result.modifiedCount === 1;
};

export const failTransition = async (transition: ILeaguePhaseTransitionDoc, owner: string): Promise<void> => {
  await LeaguePhaseTransition.updateOne(
    { _id: transition._id, leaseOwner: owner },
    { $set: { status: 'FAILED', leaseOwner: null, leaseUntil: null } }
  ).exec();
};

export const resetFailedTransitions = async (leagueSlug: string): Promise<number> => {
  const failed = await LeaguePhaseTransition.find({ leagueSlug, status: 'FAILED' }).exec();
  for (const transition of failed) {
    await LeaguePhaseTransition.updateOne(
      { _id: transition._id },
      {
        $set: {
          status: 'RUNNING',
          'steps.$[failed].status': 'PENDING',
          'steps.$[failed].attempts': 0,
          'steps.$[failed].nextAttemptAt': null,
        },
      },
      { arrayFilters: [{ 'failed.status': 'FAILED' }] }
    ).exec();
  }
  return failed.length;
};
