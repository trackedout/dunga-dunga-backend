import mongoose from 'mongoose';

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
