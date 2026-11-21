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

export const worldAssetSchema = new mongoose.Schema(
  {
    repo: { type: String, required: true },
    asset: { type: String, required: true },
    version: { type: String, required: true },
    enabled: { type: Boolean, required: true },
    authenticated: { type: Boolean, required: true },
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
