import mongoose from 'mongoose';

// minecraftSchema, assetSchema and resourcePackSchema are the lenient shapes of
// the deprecated league `server` block, which fills defaults. A world must not:
// see the world* schemas below, where every field is required

export const minecraftSchema = new mongoose.Schema(
  {
    version: { type: String, default: '' },
    protocol: { type: Number, default: 0 },
  },
  { _id: false }
);

export const assetSchema = new mongoose.Schema(
  {
    repo: { type: String, required: true },
    asset: { type: String, required: true },
    version: { type: String, default: 'latest' },
    enabled: { type: Boolean, default: true },
    authenticated: { type: Boolean, default: true },
  },
  { _id: false }
);

export const resourcePackSchema = new mongoose.Schema(
  {
    url: { type: String, default: '' },
    sha1: { type: String, default: '' },
    modernUrl: { type: String, default: '' },
    modernSha1: { type: String, default: '' },
  },
  { _id: false }
);

export const worldMinecraftSchema = new mongoose.Schema(
  {
    version: { type: String, required: true },
    // 0 is an explicit "do not check the client version"
    protocol: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

// The fields of one source are required when `source` is that one and not allowed
// otherwise (Joi rejects stray fields, the schema keeps them out of the document)
const requiredFor = (source: 'github' | 'modrinth') => [
  function (this: { source?: string }) {
    return this.source === source;
  },
  `required when the asset source is ${source}`,
] as [() => boolean, string];

export const worldAssetSchema = new mongoose.Schema(
  {
    source: { type: String, enum: ['github', 'modrinth'], required: true },
    enabled: { type: Boolean, required: true },
    repo: { type: String, required: requiredFor('github') },
    asset: { type: String, required: requiredFor('github') },
    version: { type: String, required: requiredFor('github') },
    authenticated: { type: Boolean, required: requiredFor('github') },
    project: { type: String, required: requiredFor('modrinth') },
    versionId: { type: String, required: requiredFor('modrinth') },
    file: { type: String, required: requiredFor('modrinth') },
    url: { type: String, required: requiredFor('modrinth') },
    sha512: { type: String, required: requiredFor('modrinth') },
  },
  { _id: false }
);

export const worldResourcesSchema = new mongoose.Schema(
  {
    zip: {
      type: String,
      required: [function (this: { none?: boolean }) { return !this.none; }, 'resources needs a zip, or only none: true for none'],
    },
    none: {
      type: Boolean,
      enum: [true],
      validate: {
        validator(this: { zip?: string }) { return !this.zip; },
        message: 'resources with none: true takes no zip',
      },
    },
  },
  { _id: false }
);

// Either all four fields, or only `none: true` for a world without a resource pack
const requiredUnlessNone = [
  function (this: { none?: boolean }) {
    return !this.none;
  },
  'a resource pack needs url, sha1, modernUrl and modernSha1, or only none: true for none',
] as [() => boolean, string];

export const worldResourcePackSchema = new mongoose.Schema(
  {
    none: {
      type: Boolean,
      enum: [true],
      validate: {
        validator(this: Record<string, unknown>) {
          return !(this['url'] || this['sha1'] || this['modernUrl'] || this['modernSha1']);
        },
        message: 'a resource pack with none: true takes no other field',
      },
    },
    url: { type: String, required: requiredUnlessNone },
    sha1: { type: String, required: requiredUnlessNone },
    modernUrl: { type: String, required: requiredUnlessNone },
    modernSha1: { type: String, required: requiredUnlessNone },
  },
  { _id: false }
);
