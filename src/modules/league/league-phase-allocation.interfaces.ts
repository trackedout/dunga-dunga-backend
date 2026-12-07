import { Model, Document, Types } from 'mongoose';

// PENDING: not applied. APPLYING: the event is being created, so after a crash it must be checked.
// APPLIED: the shards are on the player's scoreboard. FAILED: ran out of attempts
export type AllocationStatus = 'PENDING' | 'APPLYING' | 'APPLIED' | 'FAILED';

export interface ILeaguePhaseAllocation {
  leagueSlug: string;
  phase: number;
  player: string;
  scoreboard: string;
  shards: number;
  remainingShards: number;
  potentialEmberValue: number;
  status: AllocationStatus;
  attempts: number;
  error?: string | null;
  // When the player was first found in a dungeon, null when they never were
  waitingSince?: Date | null;
}

export interface ILeaguePhaseAllocationDoc extends ILeaguePhaseAllocation, Document<Types.ObjectId> {
  createdAt: Date;
  updatedAt: Date;
}

export interface ILeaguePhaseAllocationModel extends Model<ILeaguePhaseAllocationDoc> {}
