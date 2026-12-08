import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import { ISettingsDoc, ISettingsModel } from './settings.interfaces';

const lobbySchema = new mongoose.Schema(
  {
    world: { type: String, required: true },
    showLeaderboard: { type: Boolean, required: true },
    showTots: { type: Boolean, required: true },
  },
  { _id: false }
);

const leaguesSchema = new mongoose.Schema(
  {
    practice: { type: String, required: true },
    hardcore: { type: String, required: true },
    advancements: { type: String, required: true },
    shopRewriteCompetitive: { type: String, required: true },
    phaseFilter: { type: String, required: true },
  },
  { _id: false }
);

const settingsSchema = new mongoose.Schema<ISettingsDoc, ISettingsModel>(
  {
    slug: { type: String, required: true, unique: true, trim: true },
    defaultRunMode: { type: String, required: true },
    primaryLeague: { type: String },
    lobby: { type: lobbySchema, required: true },
    leagues: { type: leaguesSchema, required: true },
  },
  {
    timestamps: true,
    collection: 'settings',
  }
);

settingsSchema.plugin(toJSON);

const Settings = mongoose.model<ISettingsDoc, ISettingsModel>('Settings', settingsSchema);

export default Settings;
