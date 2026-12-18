import httpStatus from 'http-status';
import { ApiError } from '../errors';
import { ILeagueDoc } from './league.interfaces';

type MembershipPolicy = Pick<ILeagueDoc, 'displayName' | 'slug' | 'joinPolicy' | 'members'>;

// Minecraft player names are case-insensitive
const isListed = (members: string[], playerName: string): boolean => {
  const name = playerName.toLowerCase();
  return members.some((member) => member.toLowerCase() === name);
};

// An invite-only league can be played only by the players in its `members`, which the league spec in
// tracked-out-specs authors and `slug sync` writes. Every other join policy is open to all players
export const assertPlayerIsMember = (league: MembershipPolicy, playerName: string): void => {
  if (league.joinPolicy !== 'invite-only') return;
  if (isListed(league.members ?? [], playerName)) return;

  throw new ApiError(httpStatus.FORBIDDEN, `'${league.displayName ?? league.slug}' is invite-only and '${playerName}' is not invited`);
};
