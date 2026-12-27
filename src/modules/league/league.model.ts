import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import { ILeagueDoc, ILeagueModel } from './league.interfaces';
import { assetSchema, minecraftSchema, resourcePackSchema } from '../world/world.schemas';

const leagueItemSchema = new mongoose.Schema(
  {
    scoreboard: { type: String },
    startingAmount: { type: Number },
    earned: { type: String },
    spent: { type: String },
  },
  { _id: false, strict: false }
);

const tradeSourceSchema = new mongoose.Schema(
  {
    item: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false }
);

const tradeTargetSchema = new mongoose.Schema(
  {
    type: { type: String },
    item: { type: String },
    amount: { type: Number },
  },
  { _id: false, strict: false }
);

const tradeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    source: { type: tradeSourceSchema, required: true },
    target: { type: tradeTargetSchema, default: null },
  },
  { _id: false }
);

const displaySchema = new mongoose.Schema(
  {
    runTypeId: { type: Number, required: true },
    colour: { type: Number, required: true },
    material: { type: String, required: true },
  },
  { _id: false }
);

const deckSchema = new mongoose.Schema(
  {
    defaultCards: { type: [String], required: true },
    copyFrom: { type: [String], default: [] },
  },
  { _id: false }
);

// DEPRECATED: moved to the World model (world.model.ts). Kept readable until the
// cluster is migrated to worlds. Per-league server config. Replaced the former
// `dungeon` block (dungeon.type -> server.dungeonType). Container entrypoints
// read it through GET /leagues/:slug/server-spec
const serverSchema = new mongoose.Schema(
  {
    dungeonType: { type: String, required: true, default: 'default' },
    claimFilters: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Default 'restic': a published league plays its own world; a missing
    // snapshot is a hard failure (no fallthrough to the shared builders zip).
    worldSource: { type: String, enum: ['restic', 's3-zip'], required: true, default: 'restic' },
    worldZip: { type: String },
    minecraft: { type: minecraftSchema, default: () => ({}) },
    datapacks: { type: [assetSchema], default: [] },
    mods: { type: [assetSchema], default: [] },
    resourcePack: { type: resourcePackSchema, default: () => ({}) },
  },
  { _id: false }
);

const phaseConfigSchema = new mongoose.Schema(
  {
    phase: { type: Number, required: true },
    start: { type: String, required: true },
    end: { type: String, required: true },
  },
  { _id: false }
);

const phaseAllocationSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, default: 'none' },
    // The most shards a player holds after an allocation, set by the league spec
    maxShards: { type: Number, min: 0 },
  },
  { _id: false }
);

const phaseTransitionSchema = new mongoose.Schema(
  {
    autoTransition: { type: Boolean, default: false },
    allocation: { type: phaseAllocationSchema, default: { type: 'none' } },
    actions: { type: [String], default: [] },
    excludedPlayers: { type: [String], default: [] },
  },
  { _id: false }
);

const scoringSchema = new mongoose.Schema(
  {
    metric: { type: String, required: true },
    pointsForPosition: { type: [Number], default: [] },
  },
  { _id: false }
);

const eventTriggerConditionSchema = new mongoose.Schema(
  {
    item: { type: String },
    below: { type: Number },
  },
  { _id: false }
);

const eventTriggerSchema = new mongoose.Schema(
  {
    event: { type: String, required: true },
    condition: { type: eventTriggerConditionSchema },
  },
  { _id: false }
);

const eventActionSchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    scoreboard: { type: String },
    value: { type: Number },
    pattern: { type: String },
    sourcePattern: { type: String },
    targetPrefix: { type: String },
  },
  { _id: false }
);

const eventHandlerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    trigger: { type: eventTriggerSchema, required: true },
    actions: { type: [eventActionSchema], required: true },
  },
  { _id: false }
);

// DEPRECATED: see the world
const buildersSchema = new mongoose.Schema(
  {
    players: { type: [String], default: [] },
    idleTimeoutMinutes: { type: Number, default: 30 },
    preventSandboxing: { type: Boolean, default: false },
    forkSource: {
      type: new mongoose.Schema(
        {
          repo: { type: String, required: true },
          snapshotId: { type: String },
        },
        { _id: false }
      ),
    },
  },
  { _id: false }
);

const partySchema = new mongoose.Schema(
  {
    minPlayers: { type: Number, required: true, default: 1, min: 1 },
    maxPlayers: { type: Number, required: true, default: 1, min: 1 },
  },
  { _id: false }
);

const warmWindowSchema = new mongoose.Schema(
  {
    start: { type: String, required: true },
    end: { type: String, required: true },
    burst: { type: Number, required: true, min: 0 },
    minSustain: { type: Number, required: true, min: 0 },
    clusters: { type: [String], enum: ['dev', 'prod'], default: undefined },
  },
  { _id: false }
);

const leagueSchema = new mongoose.Schema<ILeagueDoc, ILeagueModel>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    // The heading the league is listed under with the others of its group (Season 3, Minigames)
    group: {
      type: String,
      trim: true,
    },
    owner: {
      type: String,
      required: true,
      trim: true,
    },
    display: {
      type: displaySchema,
      required: true,
    },
    members: {
      type: [String],
      default: [],
    },
    membersFromCollection: {
      type: String,
      trim: true,
    },
    // Scores the dungeon server sets when a run starts: holder -> objective -> value. Mixed, since a Map refuses
    // the keys $dungeon and do2.config.ec.level1Zones. The request validation fixes its shape
    initRunWithScores: {
      type: mongoose.Schema.Types.Mixed,
    },
    // Commands the dungeon server runs as the console when a run starts, after initRunWithScores
    initRunWithCommands: {
      type: [String],
      default: undefined,
    },
    joinPolicy: {
      type: String,
      required: true,
      enum: ['auto', 'open', 'invite-only', 'approval'],
      default: 'auto',
    },
    // The slug of the world this league plays. Several leagues can play one world
    world: {
      type: String,
      trim: true,
      index: true,
    },
    // DEPRECATED: moved to the world (builders, idleTimeoutMinutes, buildServer, forkFrom).
    // Kept readable until the cluster is migrated
    builders: {
      type: buildersSchema,
      default: undefined,
    },
    items: {
      type: Map,
      of: leagueItemSchema,
      required: true,
    },
    trades: {
      type: [tradeSchema],
      default: [],
    },
    deck: {
      type: deckSchema,
      required: true,
    },
    // DEPRECATED: use the world (see `world`). Optional until the cluster is migrated
    server: {
      type: serverSchema,
      default: undefined,
    },
    party: {
      type: partySchema,
      default: () => ({}),
    },
    warmPool: {
      type: [warmWindowSchema],
      default: undefined,
    },
    phases: {
      type: [phaseConfigSchema],
      default: [],
    },
    phaseTransition: {
      type: phaseTransitionSchema,
      default: { autoTransition: false, allocation: { type: 'none' }, actions: [] },
    },
    scoring: {
      type: scoringSchema,
      default: null,
    },
    eventHandlers: {
      type: [eventHandlerSchema],
      default: [],
    },
    state: {
      type: String,
      required: true,
      enum: ['draft', 'active', 'completed', 'archived'],
      default: 'active',
    },
  },
  {
    timestamps: true,
    collection: 'leagues',
  }
);

leagueSchema.plugin(toJSON);

const League = mongoose.model<ILeagueDoc, ILeagueModel>('League', leagueSchema);

export default League;
