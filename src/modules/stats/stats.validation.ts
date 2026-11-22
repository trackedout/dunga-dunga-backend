import Joi from 'joi';

export const getStats = {
  query: Joi.object().keys({
    runType: Joi.string().min(1),
    since: Joi.string().isoDate(),
    until: Joi.string().isoDate(),
    phase: Joi.number().integer().min(1),
    league: Joi.string().min(1).when('phase', { is: Joi.exist(), then: Joi.required() }),
  }),
};
