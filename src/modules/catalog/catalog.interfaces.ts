import { Document, Model } from 'mongoose';

// Entries are keyed `<namespace>:<KEY>` (for example `do2:SHARD`). Their `tag` is free-form NBT
export type CatalogEntries = Record<string, Record<string, unknown>>;

export type CatalogLobbyCount = number | { scoreboard: string };

export type CatalogLobbyAction =
  | { type: 'open-deck'; playerColour?: 'shulker-style' }
  | { type: 'queue' }
  | {
      type: 'show-collection';
      title: string;
      kind: 'card' | 'artifact' | 'item';
      sortBy: string;
      rows: number;
      missing: { name: string; material?: string; obfuscated?: boolean; lore?: string[] };
    };

// An item of the league's lobby, fully resolved: the look is inlined, `{league}` is substituted
export interface ICatalogLobbyEntry {
  // The catalog item the look came from, when the entry referred to one
  item?: string;
  material: string;
  name: string;
  colour: string;
  customModelData?: number;
  lore?: string[];
  count: CatalogLobbyCount;
  action: CatalogLobbyAction;
}

// The resolved cards, artifacts, items and lobby of one league, authored in the specs repo. Slug is the league's
export interface ICatalog {
  slug: string;
  cards: CatalogEntries;
  artifacts: CatalogEntries;
  items: CatalogEntries;
  lobby: ICatalogLobbyEntry[];
}

export interface ICatalogDoc extends ICatalog, Document {
  createdAt: Date;
  updatedAt: Date;
}

export interface ICatalogModel extends Model<ICatalogDoc> {}
