import Joi from 'joi';

const MAX_LIST_LIMIT = 500;

export const recordReplay = {
  body: Joi.object().keys({
    server: Joi.string().required(),
    player: Joi.string().required(),
    bucket: Joi.string().required(),
    key: Joi.string()
      .pattern(/^replays\/.+\.mcpr$/)
      .required(),
    bytes: Joi.number().integer().min(0).required(),
    startedAt: Joi.date().required(),
    durationMs: Joi.number().integer().min(0).required(),
    world: Joi.string(),
  }),
};

export const listReplays = {
  query: Joi.object().keys({
    player: Joi.string(),
    league: Joi.string(),
    runId: Joi.string(),
    limit: Joi.number().integer().min(1).max(MAX_LIST_LIMIT),
  }),
};
