import Joi from 'joi';
import { MAX_WARM_POOL_COUNT } from '../warmPool/warm-pool.limits';
import { MEMBERS_COLLECTION_PATTERN } from './league.membership';

// A single line that does not start with / or whitespace
const INIT_RUN_COMMAND_PATTERN = /^[^/\s][^\n\r]*$/;

export const getLeagueBySlug = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
};

export const transitionPhases = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
  body: Joi.object().keys({
    retry: Joi.boolean(),
  }),
};

// DEPRECATED: moved to the world. Still accepted until the cluster is migrated
const builders = Joi.object().keys({
  players: Joi.array().items(Joi.string()),
  idleTimeoutMinutes: Joi.number().integer().min(5).max(120),
  preventSandboxing: Joi.boolean(),
  forkSource: Joi.object().keys({
    repo: Joi.string().required(),
    snapshotId: Joi.string(),
  }),
});

const phase = Joi.object().keys({
  phase: Joi.number().integer().required(),
  start: Joi.string().required(),
  end: Joi.string().required(),
});

// The counts are capped by the Fargate concurrency limit of the worker
const warmWindow = Joi.object().keys({
  start: Joi.date().iso().raw().required(),
  end: Joi.date().iso().raw().greater(Joi.ref('start')).required(),
  burst: Joi.number().integer().min(0).max(MAX_WARM_POOL_COUNT).required(),
  minSustain: Joi.number().integer().min(0).max(MAX_WARM_POOL_COUNT).required(),
  clusters: Joi.array().items(Joi.string().valid('dev', 'prod')).min(1).unique(),
});

// The burst of a window is recorded by its start, so the starts differ
const warmPool = Joi.array()
  .items(warmWindow)
  .custom((windows: { start: string }[], helpers) => {
    const starts = windows.map((window) => new Date(window.start).getTime());
    return new Set(starts).size === starts.length ? windows : helpers.error('any.invalid');
  })
  .messages({ 'any.invalid': '{{#label}} has two windows that start together' });

export const upsertLeague = {
  body: Joi.object().keys({
    slug: Joi.string().required(),
    displayName: Joi.string().required(),
    description: Joi.string().allow(''),
    group: Joi.string(),
    owner: Joi.string().required(),
    display: Joi.object().required(),
    members: Joi.array().items(Joi.string()),
    joinPolicy: Joi.string().valid('auto', 'open', 'invite-only', 'approval'),
    membersFromCollection: Joi.string().pattern(MEMBERS_COLLECTION_PATTERN),
    // Named holders ($dungeon) to their scoreboard objectives and whole-number values
    initRunWithScores: Joi.object().pattern(/^\$\w+$/, Joi.object().pattern(Joi.string(), Joi.number().integer())),
    // One console command per entry, without the leading slash
    initRunWithCommands: Joi.array().items(Joi.string().pattern(INIT_RUN_COMMAND_PATTERN)),
    // The slug of the world the league plays. Required once the cluster is migrated
    world: Joi.string(),
    // legacy field still stored on older league docs and echoed back by GET; replaced by server.dungeonType
    dungeon: Joi.any().strip(),
    // DEPRECATED: moved to the world. Still accepted until the cluster is migrated
    builders,
    items: Joi.object().required(),
    trades: Joi.array(),
    deck: Joi.object().required(),
    // DEPRECATED: moved to the world. Still accepted until the cluster is migrated
    server: Joi.object(),
    party: Joi.object().keys({
      minPlayers: Joi.number().integer().min(1).required(),
      maxPlayers: Joi.number().integer().min(Joi.ref('minPlayers')).required(),
    }),
    warmPool,
    phases: Joi.array().items(phase),
    phaseTransition: Joi.object(),
    scoring: Joi.object().allow(null),
    eventHandlers: Joi.array(),
    state: Joi.string().valid('draft', 'active', 'completed', 'archived'),
  })
    // a league plays a world, or still carries its own server block
    .or('world', 'server'),
};
