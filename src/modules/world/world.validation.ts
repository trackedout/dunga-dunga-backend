import Joi from 'joi';

export const getWorldBySlug = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
};

const asset = Joi.object().keys({
  repo: Joi.string().required(),
  asset: Joi.string().required(),
  version: Joi.string(),
  enabled: Joi.boolean(),
  authenticated: Joi.boolean(),
});

export const upsertWorld = {
  body: Joi.object().keys({
    slug: Joi.string().required(),
    buildServer: Joi.string().valid('builders', 'builders2'),
    builders: Joi.array().items(Joi.string()),
    idleTimeoutMinutes: Joi.number().integer().min(5).max(120),
    forkFrom: Joi.object().keys({
      world: Joi.string().required(),
      snapshotId: Joi.string(),
    }),
    storage: Joi.object()
      .keys({
        source: Joi.string().valid('restic', 's3-zip').required(),
        zip: Joi.string(),
      })
      .required(),
    claimFilters: Joi.object().pattern(Joi.string(), Joi.array().items(Joi.string())),
    minecraft: Joi.object().keys({
      version: Joi.string().allow(''),
      protocol: Joi.number().integer().min(0),
    }),
    datapacks: Joi.array().items(asset),
    mods: Joi.array().items(asset),
    resourcePack: Joi.object().keys({
      url: Joi.string().allow(''),
      sha1: Joi.string().allow(''),
      modernUrl: Joi.string().allow(''),
      modernSha1: Joi.string().allow(''),
    }),
  }),
};
