import Joi from 'joi';

export const getCardStats = {
  query: Joi.object().keys({
    runType: Joi.string().min(1),
    since: Joi.string().isoDate(),
    until: Joi.string().isoDate(),
  }),
};
