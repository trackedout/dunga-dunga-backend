import Joi from 'joi';

export const getCatalogBySlug = {
  params: Joi.object().keys({
    slug: Joi.string().required(),
  }),
};

const slug = Joi.string().pattern(/^[a-z0-9-]+$/).required();

// `<namespace>:<KEY>`
const entryKey = Joi.string().pattern(/^[a-z0-9-]+:[A-Za-z0-9_]+$/);

// NBT is free-form
const tag = Joi.object().unknown(true).required();

const scoreboard = Joi.string().required();

const card = Joi.object().keys({
  unicode: Joi.string(),
  shorthand: Joi.string().required(),
  id: Joi.string().required(),
  maxCopies: Joi.number().integer().required(),
  tag,
  name: Joi.string().required(),
  lore: Joi.array().items(Joi.string()).required(),
  emberValue: Joi.number().allow(null).required(),
  ethereal: Joi.boolean(),
  tracking: Joi.object().keys({ played: scoreboard, bought: Joi.string() }).required(),
});

const artifact = Joi.object().keys({
  id: Joi.string().required(),
  emberValue: Joi.number().required(),
  tag,
  tracking: Joi.object().keys({ scoreboard }).required(),
});

const itemTracking = Joi.alternatives().try(
  Joi.object().keys({ scoreboard, startingAmount: Joi.number().integer() }),
  Joi.object().keys({ earned: scoreboard, spent: scoreboard })
);

const itemLobby = Joi.object().keys({
  name: Joi.string().required(),
  colour: Joi.string().pattern(/^#[0-9a-f]{6}$/).required(),
  material: Joi.string().required(),
  customModelData: Joi.number().integer().required(),
  tradeId: Joi.string().required(),
  takeIntoDungeon: Joi.boolean().valid(true),
  returnedOnWin: Joi.boolean().valid(true),
  potion: Joi.object().keys({ type: Joi.string().required(), extended: Joi.boolean().required(), upgraded: Joi.boolean().required() }),
});

const item = Joi.object().keys({
  tracking: itemTracking,
  dungeon: Joi.object().keys({ legacyKey: Joi.string(), id: Joi.string().required(), tag }),
  lobby: itemLobby,
});

const lobbyCount = Joi.alternatives().try(Joi.number().integer().min(1), Joi.object().keys({ scoreboard }));

// A field that only one action type has, required for it and forbidden for the others
const requiredFor = (type: string, schema: Joi.Schema) =>
  Joi.when('type', { is: type, then: schema.required(), otherwise: Joi.forbidden() });

const lobbyAction = Joi.object().keys({
  type: Joi.string().valid('open-deck', 'queue', 'show-collection').required(),
  playerColour: Joi.when('type', { is: 'open-deck', then: Joi.string().valid('shulker-style'), otherwise: Joi.forbidden() }),
  title: requiredFor('show-collection', Joi.string()),
  kind: requiredFor('show-collection', Joi.string().valid('card', 'artifact', 'item')),
  sortBy: requiredFor('show-collection', Joi.string()),
  rows: requiredFor('show-collection', Joi.number().integer().min(1).max(6)),
  missing: requiredFor(
    'show-collection',
    Joi.object().keys({
      name: Joi.string().required(),
      material: Joi.string(),
      obfuscated: Joi.boolean(),
      lore: Joi.array().items(Joi.string()),
    })
  ),
});

const lobbyEntry = Joi.object().keys({
  item: Joi.string(),
  material: Joi.string().required(),
  name: Joi.string().required(),
  colour: Joi.string().pattern(/^#[0-9a-f]{6}$/).required(),
  customModelData: Joi.number().integer(),
  lore: Joi.array().items(Joi.string()),
  count: lobbyCount.required(),
  action: lobbyAction.required(),
});

const entries = (entry: Joi.ObjectSchema) => Joi.object().pattern(entryKey, entry).required();

export const upsertCatalog = {
  body: Joi.object().keys({
    slug,
    cards: entries(card),
    artifacts: entries(artifact),
    items: entries(item),
    lobby: Joi.array().items(lobbyEntry).required(),
  }),
};
