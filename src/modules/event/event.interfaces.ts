import { Model, Document, ObjectId } from 'mongoose';
import { QueryResult } from '../paginate/paginate';

export enum PlayerEvents {
  ALLOWED_TO_PLAY = 'allowed-to-play',
  JOINED_QUEUE = 'joined-queue',
  READY_FOR_DUNGEON = 'ready-for-dungeon', // not used

  DUNGEON_READY = 'dungeon-ready',
  DUNGEON_OFFLINE = 'dungeon-closed',
  CLEAR_DUNGEON = 'clear-dungeon',

  JOINED_SERVER = 'joined-server',
  JOINED_NETWORK = 'joined-network',
  LEFT_NETWORK = 'left-network',
  SEEN = 'player-seen',

  CARD_VISIBILITY_UPDATED = 'card-visibility-updated',
  SCORE_MODIFIED = 'score-modified',

  PLAYER_DIED = 'player-died',
  HARDCORE_DECK_RESET = 'hardcore-deck-reset',
  DRAFT_LEAGUE_SELECTED = 'draft-league-selected',

  GAME_WON = 'game-won',
  // Sent by the datapack when a player loses a run. Not sent on a win, even if the player dies afterwards
  GAME_LOST = 'game-lost',

  BUG_REPORT = 'bug-report',
}

export enum ServerEvents {
  PROXY_PING = 'proxy-ping',
  SERVER_ONLINE = 'server-online',
  SERVER_BOOTSTRAPPING = 'server-bootstrapping', // Dungeon is starting up, fires this even before pulling snapshot
  PREP_COMPLETE = 'preparation-complete', // Dungeon has prepared for claim (and reloaded datapack)
  SERVER_CLOSING = 'server-closing',
  SPAM_20_TICKS = 'spam-20-ticks',

  CLAIM_INVALIDATED = 'claim-invalidated',

  SHUTDOWN_ALL_EMPTY_DUNGEONS = 'shutdown-all-empty-dungeons',
  DUNGEON_TERMINATED = 'dungeon-terminated',
}

export const SpammyEvents = [
  ServerEvents.PROXY_PING,
  ServerEvents.SPAM_20_TICKS,
  ServerEvents.SERVER_ONLINE,
  ServerEvents.SERVER_CLOSING,
  PlayerEvents.SEEN,
];

export enum TradeEvents {
  TRADE_REQUESTED = 'trade-requested',
}

export interface IEvent {
  name: PlayerEvents | ServerEvents | TradeEvents | string;
  count: number;

  player: string;
  x: number;
  y: number;
  z: number;

  server: string;
  sourceIP: string;

  metadata: Map<string, string>;
}

export interface IEventDoc extends IEvent, Document<ObjectId> {
  processingFailed: boolean;
  error: string;

  createdAt: Date;
  updatedAt: Date;
}

export interface IEventModel extends Model<IEventDoc> {
  paginate(filter: Record<string, any>, options: Record<string, any>): Promise<QueryResult>;
}

export type UpdateEventBody = Partial<IEvent>;

export type NewCreatedEvent = Required<IEvent>;
