import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import { IWorldDoc, IWorldModel } from './world.interfaces';
import { assetSchema, minecraftSchema, resourcePackSchema } from './world.schemas';

const storageSchema = new mongoose.Schema(
  {
    // Default 'restic': a world plays its own snapshot; a missing snapshot is a
    // hard failure (no fallthrough to the shared builders zip)
    source: { type: String, enum: ['restic', 's3-zip'], required: true, default: 'restic' },
    zip: { type: String },
  },
  { _id: false }
);

const forkFromSchema = new mongoose.Schema(
  {
    world: { type: String, required: true },
    snapshotId: { type: String },
  },
  { _id: false }
);

const worldSchema = new mongoose.Schema<IWorldDoc, IWorldModel>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    buildServer: {
      type: String,
      enum: ['builders', 'builders2'],
    },
    builders: {
      type: [String],
      default: undefined,
    },
    idleTimeoutMinutes: {
      type: Number,
    },
    forkFrom: {
      type: forkFromSchema,
      default: undefined,
    },
    storage: {
      type: storageSchema,
      required: true,
    },
    claimFilters: { type: mongoose.Schema.Types.Mixed, default: {} },
    minecraft: { type: minecraftSchema, default: () => ({}) },
    datapacks: { type: [assetSchema], default: [] },
    mods: { type: [assetSchema], default: [] },
    resourcePack: { type: resourcePackSchema, default: () => ({}) },
  },
  {
    timestamps: true,
    collection: 'worlds',
  }
);

worldSchema.plugin(toJSON);

const World = mongoose.model<IWorldDoc, IWorldModel>('World', worldSchema);

export default World;
