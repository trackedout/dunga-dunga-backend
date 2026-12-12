import mongoose, { Document, Model } from 'mongoose';
import toJSON from '../toJSON/toJSON';

// A ServerReplay recording of one player's view of a run, uploaded by the dungeon to its cluster's backups bucket.
// The run ID comes from the events the player sent on the server while it recorded, the claim and league from the
// claim of that run. A run played without a claim has no claim or league
export interface IReplay {
  server: string;
  player: string;
  bucket: string;
  key: string;
  bytes: number;
  startedAt: Date;
  durationMs: number;
  world?: string;
  claimId?: string;
  runId?: string;
  league?: string;
}

export interface IReplayDoc extends IReplay, Document {
  createdAt: Date;
}

export type IReplayModel = Model<IReplayDoc>;

const replaySchema = new mongoose.Schema<IReplayDoc, IReplayModel>(
  {
    server: { type: String, required: true },
    player: { type: String, required: true, index: true },
    bucket: { type: String, required: true },
    key: { type: String, required: true, unique: true },
    bytes: { type: Number, required: true },
    startedAt: { type: Date, required: true, index: true },
    durationMs: { type: Number, required: true },
    world: { type: String },
    claimId: { type: String },
    runId: { type: String, index: true },
    league: { type: String, index: true },
  },
  { timestamps: true, collection: 'replays' }
);

replaySchema.plugin(toJSON);

const Replay = mongoose.model<IReplayDoc, IReplayModel>('Replay', replaySchema);

export default Replay;
