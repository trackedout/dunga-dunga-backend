import { Model, Document, Types } from 'mongoose';

// PENDING: not applied. APPLYING: the event is being created, so after a crash it must be checked.
// APPLIED: the shards are on the player's scoreboard. FAILED: ran out of attempts
export type AllocationStatus = 'PENDING' | 'APPLYING' | 'APPLIED' | 'FAILED';

// The shards one player gets at the start of a phase. The plan is stored before anything is applied,
// because the formula reads shard scores that applying changes
export interface ILeaguePhaseAllocation {
  leagueSlug: string;
  // The phase the shards are for
  phase: number;
  player: string;
  // The shards scoreboard key the shards are added to
  scoreboard: string;
  shards: number;
  remainingShards: number;
  potentialEmberValue: number;
  status: AllocationStatus;
  attempts: number;
  error?: string | null;
}

export interface ILeaguePhaseAllocationDoc extends ILeaguePhaseAllocation, Document<Types.ObjectId> {
  createdAt: Date;
  updatedAt: Date;
}

export interface ILeaguePhaseAllocationModel extends Model<ILeaguePhaseAllocationDoc> {}
