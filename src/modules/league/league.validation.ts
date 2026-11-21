import Joi from 'joi';

export const getLeagueBySlug = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
};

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
    // legacy field still stored on older league docs and echoed back by GET; replaced by server.dungeonType
    dungeon: Joi.any().strip(),
    builders,
    items: Joi.object().required(),
    trades: Joi.array(),
    deck: Joi.object().required(),
    server: Joi.object().required(),
    party: Joi.object().keys({
      minPlayers: Joi.number().integer().min(1).required(),
      maxPlayers: Joi.number().integer().min(Joi.ref('minPlayers')).required(),
    }),
    phases: Joi.array().items(phase),
    phaseTransition: Joi.object(),
    scoring: Joi.object().allow(null),
    eventHandlers: Joi.array(),
    state: Joi.string().valid('draft', 'active', 'completed', 'archived'),
  }),
};
