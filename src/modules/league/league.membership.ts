import httpStatus from 'http-status';
import mongoose from 'mongoose';
import { ApiError } from '../errors';
import { ILeagueDoc } from './league.interfaces';

type MembershipPolicy = Pick<ILeagueDoc, 'displayName' | 'slug' | 'joinPolicy' | 'members' | 'membersFromCollection'>;

// Whether the named collection lists the player. Injected so the check runs without a database
export type CollectionLookup = (collection: string, playerName: string) => Promise<boolean>;

// A league reads its extra members from a collection the spec names, so the name has to look like a
// player list (`s3ProDivisionPlayers`) and can never be one of the API's own collections (`players`)
export const MEMBERS_COLLECTION_PATTERN = /^[a-z][A-Za-z0-9]*Players$/;

// Minecraft player names are case-insensitive
const CASE_INSENSITIVE = { locale: 'en', strength: 2 };

// A document of the collection has the player's name in `player`
export const isPlayerInCollection: CollectionLookup = async (collection, playerName) => {
  if (!MEMBERS_COLLECTION_PATTERN.test(collection) || !mongoose.connection.db) return false;

  const listed = await mongoose.connection.db
    .collection(collection)
    .findOne({ player: playerName }, { projection: { _id: 1 }, collation: CASE_INSENSITIVE });
  return listed !== null;
};

// Every player of a members collection, in no order
export const playersInCollection = async (collection: string): Promise<string[]> => {
  if (!MEMBERS_COLLECTION_PATTERN.test(collection) || !mongoose.connection.db) return [];

  const listed = await mongoose.connection.db.collection(collection).find({}, { projection: { player: 1 } }).toArray();
  return listed.map((document) => document['player']).filter((player): player is string => typeof player === 'string');
};

export const isInviteOnly = (league: Pick<ILeagueDoc, 'joinPolicy'>): boolean => league.joinPolicy === 'invite-only';

// The players an invite-only league admits: its members, then the players of its members collection, each
// name once whatever its case
export const listLeagueMembers = async (
  league: MembershipPolicy,
  listCollection: (collection: string) => Promise<string[]> = playersInCollection
): Promise<string[]> => {
  const fromCollection = league.membersFromCollection ? await listCollection(league.membersFromCollection) : [];
  const byName = new Map<string, string>();
  for (const player of [...(league.members ?? []), ...fromCollection]) {
    if (!byName.has(player.toLowerCase())) byName.set(player.toLowerCase(), player);
  }
  return [...byName.values()];
};

const isListed = (members: string[], playerName: string): boolean => {
  const name = playerName.toLowerCase();
  return members.some((member) => member.toLowerCase() === name);
};

// An invite-only league can be played only by the players in its `members`, which the league spec in
// tracked-out-specs authors and `slug sync` writes, and by the players of its `membersFromCollection`,
// which a job fills as players earn their place. Every other join policy is open to all players
export const assertPlayerIsMember = async (
  league: MembershipPolicy,
  playerName: string,
  lookup: CollectionLookup = isPlayerInCollection
): Promise<void> => {
  if (!isInviteOnly(league)) return;
  if (isListed(league.members ?? [], playerName)) return;
  if (league.membersFromCollection && (await lookup(league.membersFromCollection, playerName))) return;

  throw new ApiError(httpStatus.FORBIDDEN, `'${league.displayName ?? league.slug}' is invite-only and '${playerName}' is not invited`);
};
