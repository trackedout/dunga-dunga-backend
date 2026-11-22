import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import { IWorldDoc, IWorldModel } from './world.interfaces';
import { logger } from '../logger';
import { worldAssetSchema, worldMinecraftSchema, worldResourcePackSchema, worldResourcesSchema } from './world.schemas';

const storageSchema = new mongoose.Schema(
  {
    source: { type: String, enum: ['restic', 's3-zip'], required: true },
    // Required for s3-zip, not allowed for restic
    zip: {
      type: String,
      required: [function (this: { source?: string }) { return this.source === 's3-zip'; }, 'storage.zip is required when the source is s3-zip'],
      validate: {
        validator(this: { source?: string }, zip: string | undefined) { return zip === undefined || this.source === 's3-zip'; },
        message: 'storage.zip is only allowed when the source is s3-zip',
      },
    },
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
    // Required with no defaults: a world that leaves a field out must be rejected,
    // not boot on a guess. {} / [] / null are the explicit "none" values
    claimFilters: { type: mongoose.Schema.Types.Mixed, required: true },
    minecraft: { type: worldMinecraftSchema, required: true },
    datapacks: { type: [worldAssetSchema], required: true, default: undefined },
    mods: { type: [worldAssetSchema], required: true, default: undefined },
    resources: { type: worldResourcesSchema, required: true, default: undefined },
    resourcePack: { type: worldResourcePackSchema, required: true, default: undefined },
  },
  {
    timestamps: true,
    collection: 'worlds',
    // Keep an explicit empty claimFilters ({}) instead of dropping it on save
    minimize: false,
  }
);


// One world per persistent build server (a second writer would diverge from the
// server's snapshot). Worlds without a build server are not indexed
worldSchema.index({ buildServer: 1 }, { unique: true, partialFilterExpression: { buildServer: { $type: 'string' } } });

worldSchema.plugin(toJSON);

const World = mongoose.model<IWorldDoc, IWorldModel>('World', worldSchema);

// Building the unique index fails while two stored worlds still share a build
// server. The upsert check keeps refusing new conflicts, but say so loudly
World.on('index', (error?: Error) => {
  if (error) logger.error(`Could not build the worlds indexes (is a build server shared by two worlds?): ${error.message}`);
});

export default World;
