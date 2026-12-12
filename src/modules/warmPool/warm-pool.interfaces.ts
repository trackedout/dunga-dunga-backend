import { Model, Document, Types } from 'mongoose';

// One launched warm dungeon. It is live while it waits for a player: a dungeon that a player took, or
// that is gone, ends its record, and the pool launches a replacement when it is below its target
export interface IWarmPoolDungeon {
  // The pool the dungeon belongs to, see WarmPool.key
  poolKey: string;
  dungeonName: string;
  launchedAt: Date;
  // When the dungeon was first seen registered with the backend, null while it boots
  registeredAt: Date | null;
  live: boolean;
  endedAt: Date | null;
  endReason: WarmPoolEndReason | null;
}

// drained: stopped by hand, as the pool held more than its floor
export type WarmPoolEndReason = 'taken' | 'lost' | 'gone' | 'pool-ended' | 'drained';

export interface IWarmPoolDungeonDoc extends IWarmPoolDungeon, Document {
  _id: Types.ObjectId;
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IWarmPoolDungeonModel extends Model<IWarmPoolDungeonDoc> {}

// An ad-hoc pool: keep `count` dungeons of a world unused from `from` until `until`, whatever league plays it
export interface IWarmPoolRequest {
  world: string;
  count: number;
  from: Date;
  until: Date;
  note: string;
  cancelledAt: Date | null;
}

export interface IWarmPoolRequestDoc extends IWarmPoolRequest, Document {
  _id: Types.ObjectId;
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IWarmPoolRequestModel extends Model<IWarmPoolRequestDoc> {}

// Held while a worker reconciles a pool, so two workers do not launch for it at once
export interface IWarmPoolLease {
  poolKey: string;
  until: Date;
}

export interface IWarmPoolLeaseDoc extends IWarmPoolLease, Document {}

export interface IWarmPoolLeaseModel extends Model<IWarmPoolLeaseDoc> {}

// The burst of a window of a pool is done once the pool held its burst of unused dungeons. It is not topped up
// again, the pool keeps its minSustain from then on
export interface IWarmPoolBurst {
  poolKey: string;
  // The start of the window, see PoolWindow.key
  windowKey: string;
  reachedAt: Date;
}

export interface IWarmPoolBurstDoc extends IWarmPoolBurst, Document {}

export interface IWarmPoolBurstModel extends Model<IWarmPoolBurstDoc> {}
