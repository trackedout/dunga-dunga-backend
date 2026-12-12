import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import {
  IWarmPoolBurstDoc,
  IWarmPoolBurstModel,
  IWarmPoolDungeonDoc,
  IWarmPoolDungeonModel,
  IWarmPoolLeaseDoc,
  IWarmPoolLeaseModel,
  IWarmPoolRequestDoc,
  IWarmPoolRequestModel,
} from './warm-pool.interfaces';

const warmPoolDungeonSchema = new mongoose.Schema<IWarmPoolDungeonDoc, IWarmPoolDungeonModel>(
  {
    poolKey: { type: String, required: true },
    dungeonName: { type: String, required: true },
    launchedAt: { type: Date, required: true },
    registeredAt: { type: Date, default: null },
    live: { type: Boolean, required: true, default: true },
    endedAt: { type: Date, default: null },
    endReason: { type: String, enum: ['taken', 'lost', 'gone', 'pool-ended', 'drained', null], default: null },
  },
  { timestamps: true, collection: 'warmPoolDungeons' }
);

warmPoolDungeonSchema.index({ poolKey: 1, live: 1 });
// A dungeon name belongs to one live record, so two workers can not both launch the same name
warmPoolDungeonSchema.index({ dungeonName: 1 }, { unique: true, partialFilterExpression: { live: true } });

export const WarmPoolDungeon = mongoose.model<IWarmPoolDungeonDoc, IWarmPoolDungeonModel>('WarmPoolDungeon', warmPoolDungeonSchema);

const warmPoolRequestSchema = new mongoose.Schema<IWarmPoolRequestDoc, IWarmPoolRequestModel>(
  {
    world: { type: String, required: true, trim: true },
    count: { type: Number, required: true, min: 1 },
    from: { type: Date, required: true },
    until: { type: Date, required: true },
    note: { type: String, default: '', trim: true },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'warmPoolRequests' }
);

warmPoolRequestSchema.index({ until: 1 });
warmPoolRequestSchema.plugin(toJSON);

export const WarmPoolRequest = mongoose.model<IWarmPoolRequestDoc, IWarmPoolRequestModel>('WarmPoolRequest', warmPoolRequestSchema);

const warmPoolLeaseSchema = new mongoose.Schema<IWarmPoolLeaseDoc, IWarmPoolLeaseModel>(
  {
    poolKey: { type: String, required: true, unique: true },
    until: { type: Date, required: true },
  },
  { collection: 'warmPoolLeases' }
);

export const WarmPoolLease = mongoose.model<IWarmPoolLeaseDoc, IWarmPoolLeaseModel>('WarmPoolLease', warmPoolLeaseSchema);

const warmPoolBurstSchema = new mongoose.Schema<IWarmPoolBurstDoc, IWarmPoolBurstModel>(
  {
    poolKey: { type: String, required: true },
    windowKey: { type: String, required: true },
    reachedAt: { type: Date, required: true },
  },
  { collection: 'warmPoolBursts' }
);

warmPoolBurstSchema.index({ poolKey: 1, windowKey: 1 }, { unique: true });

export const WarmPoolBurst = mongoose.model<IWarmPoolBurstDoc, IWarmPoolBurstModel>('WarmPoolBurst', warmPoolBurstSchema);
