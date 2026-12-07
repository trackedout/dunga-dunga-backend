import Joi from 'joi';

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

export const upsertLeague = {
  body: Joi.object().keys({
    slug: Joi.string().required(),
    displayName: Joi.string().required(),
    description: Joi.string().allow(''),
    owner: Joi.string().required(),
    display: Joi.object().required(),
    members: Joi.array().items(Joi.string()),
    joinPolicy: Joi.string().valid('auto', 'open', 'invite-only', 'approval'),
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
    phases: Joi.array().items(phase),
    phaseTransition: Joi.object(),
    scoring: Joi.object().allow(null),
    eventHandlers: Joi.array(),
    state: Joi.string().valid('draft', 'active', 'completed', 'archived'),
  })
    // a league plays a world, or still carries its own server block
    .or('world', 'server'),
};
