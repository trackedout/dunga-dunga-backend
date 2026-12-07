import Joi from 'joi';

export const getLeaderboard = {
  query: Joi.object().keys({
    league: Joi.string().min(1).required(),
  }),
};
