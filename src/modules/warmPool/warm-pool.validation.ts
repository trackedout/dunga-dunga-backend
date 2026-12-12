import Joi from 'joi';
import { objectId } from '../validate/custom.validation';
import { MAX_WARM_POOL_COUNT, MAX_WARM_POOL_REQUEST_MINUTES } from './warm-pool.limits';

export const createRequest = {
  body: Joi.object()
    .keys({
      world: Joi.string().required(),
      count: Joi.number().integer().min(1).max(MAX_WARM_POOL_COUNT).required(),
      from: Joi.date().iso(),
      minutes: Joi.number().integer().min(1).max(MAX_WARM_POOL_REQUEST_MINUTES),
      until: Joi.date().iso(),
      note: Joi.string().allow('').max(200),
    })
    // Either how long it lasts or when it ends
    .xor('minutes', 'until'),
};

export const drainPool = {
  body: Joi.object().keys({
    // A pool key, league/<slug> or request/<id>
    pool: Joi.string()
      .pattern(/^(league|request)\/[A-Za-z0-9-]+$/)
      .required(),
    dryRun: Joi.boolean().default(false),
  }),
};

export const cancelRequest = {
  params: Joi.object().keys({
    id: Joi.string().custom(objectId).required(),
  }),
};
