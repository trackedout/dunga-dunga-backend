import { Document, Model } from 'mongoose';

// What the lobby server shows
export interface ISettingsLobby {
  // The world the lobby plays, which picks its resource pack
  world: string;
  showLeaderboard: boolean;
  showTots: boolean;
}

// Leagues the lobby and the website have dedicated behaviour for
export interface ISettingsLeagues {
  // Shard top-ups, the /do test-queue deck and the deck view's practice label
  practice: string;
  // Void-death deck resets, the hardcore leaderboard and its unlock check
  hardcore: string;
  // Lobby advancements mirror what players earned in this league
  advancements: string;
  // The league `c` names in shop trades that predate league slugs
  shopRewriteCompetitive: string;
  // The league whose phases the website's feed and stats phase filters cover
  phaseFilter: string;
}

// Network-wide settings, authored in the leagues repo. One document, slug `server`
export interface ISettings {
  slug: string;
  // The run mode of players who have not picked one
  defaultRunMode: string;
  // The league the network advertises, e.g. in the server list description. Unset until synced
  primaryLeague?: string;
  lobby: ISettingsLobby;
  leagues: ISettingsLeagues;
}

export interface ISettingsDoc extends ISettings, Document {
  createdAt: Date;
  updatedAt: Date;
}

export interface ISettingsModel extends Model<ISettingsDoc> {}
