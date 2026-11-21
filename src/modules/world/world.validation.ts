import Joi from 'joi';

export const getWorldBySlug = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
};

// Every field a server needs to boot is required. "None" is explicit: {} for
// claimFilters, [] for datapacks and mods, { none: true } for resourcePack
const asset = Joi.object().keys({
  repo: Joi.string().required(),
  asset: Joi.string().required(),
  version: Joi.string().required(),
  enabled: Joi.boolean().required(),
  authenticated: Joi.boolean().required(),
});

const storage = Joi.object()
  .keys({
    source: Joi.string().valid('restic', 's3-zip').required(),
    zip: Joi.when('source', {
      is: 's3-zip',
      then: Joi.string().required(),
      otherwise: Joi.forbidden(),
    }),
  })
  .required();

const minecraft = Joi.object()
  .keys({
    version: Joi.string().required(),
    // 0 is an explicit "do not check the client version"
    protocol: Joi.number().integer().min(0).required(),
  })
  .required();

// A resource pack is all four fields, or { none: true } for a world without one
const resourcePackField = Joi.when('none', {
  is: true,
  then: Joi.forbidden(),
  otherwise: Joi.string().required().messages({
    'any.required': '{{#label}} is required, a resource pack needs all four fields, or set none to true for none',
  }),
});

const resourcePack = Joi.object()
  .keys({
    none: Joi.boolean().valid(true),
    url: resourcePackField,
    sha1: resourcePackField,
    modernUrl: resourcePackField,
    modernSha1: resourcePackField,
  })
  .required()
  .messages({ 'any.required': '{{#label}} is required, set none to true in an otherwise empty resourcePack for a world without one' });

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
    storage,
    claimFilters: Joi.object().pattern(Joi.string(), Joi.array().items(Joi.string())).required(),
    minecraft,
    datapacks: Joi.array().items(asset).required(),
    mods: Joi.array().items(asset).required(),
    resourcePack,
  }),
};
