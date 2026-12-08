import Joi from 'joi';

export const getSettingsBySlug = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
};

const slug = Joi.string().pattern(/^[a-z0-9-]+$/).required();

export const upsertSettings = {
  body: Joi.object().keys({
    slug,
    defaultRunMode: slug,
    primaryLeague: Joi.string().pattern(/^[a-z0-9-]+$/),
    lobby: Joi.object()
      .keys({
        world: slug,
        showLeaderboard: Joi.boolean().required(),
        showTots: Joi.boolean().required(),
      })
      .required(),
    leagues: Joi.object()
      .keys({
        practice: slug,
        hardcore: slug,
        advancements: slug,
        shopRewriteCompetitive: slug,
        phaseFilter: slug,
      })
      .required(),
  }),
};
