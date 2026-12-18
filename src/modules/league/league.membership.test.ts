import { describe, expect, it } from '@jest/globals';
import { MEMBERS_COLLECTION_PATTERN, assertPlayerIsMember, listLeagueMembers } from './league.membership';

const proLeague = {
  slug: 'qtest-pro',
  displayName: 'Test Pro',
  joinPolicy: 'invite-only' as const,
  members: ['VioletMaze', 'Rawrdardian'],
};

const listed = (...names: string[]) => async (_collection: string, playerName: string) => names.includes(playerName);
const nobodyListed = listed();

const play = (playerName: string, league = proLeague, lookup = nobodyListed) => assertPlayerIsMember(league, playerName, lookup);

describe('assertPlayerIsMember', () => {
  it('allows a member of an invite-only league', async () => {
    await expect(play('VioletMaze')).resolves.toBeUndefined();
  });

  it('ignores the case of the player name', async () => {
    await expect(play('violetmaze')).resolves.toBeUndefined();
  });

  it('blocks a player who is not a member', async () => {
    await expect(play('Steve')).rejects.toThrow("'Test Pro' is invite-only and 'Steve' is not invited");
  });

  it('blocks everyone from an invite-only league without members', async () => {
    await expect(play('VioletMaze', { ...proLeague, members: [] })).rejects.toThrow('is invite-only');
  });

  it('allows anyone into a league that auto-joins', async () => {
    await expect(play('Steve', { ...proLeague, joinPolicy: 'auto' as never })).resolves.toBeUndefined();
  });

  it('allows a player the members collection lists', async () => {
    const league = { ...proLeague, membersFromCollection: 'proPlayers' };
    await expect(play('Steve', league, listed('Steve'))).resolves.toBeUndefined();
  });

  it('blocks a player the members collection does not list', async () => {
    const league = { ...proLeague, membersFromCollection: 'proPlayers' };
    await expect(play('Alex', league, listed('Steve'))).rejects.toThrow('is invite-only');
  });

  it('does not read a collection when the league names none', async () => {
    const lookup = async () => {
      throw new Error('looked up a collection');
    };
    await expect(play('Steve', proLeague, lookup)).rejects.toThrow('is invite-only');
  });
});

describe('MEMBERS_COLLECTION_PATTERN', () => {
  it('accepts a player list', () => {
    expect(MEMBERS_COLLECTION_PATTERN.test('s3ProDivisionPlayers')).toBe(true);
  });

  it('rejects the players collection of the API', () => {
    expect(MEMBERS_COLLECTION_PATTERN.test('players')).toBe(false);
  });

  it('rejects a system collection', () => {
    expect(MEMBERS_COLLECTION_PATTERN.test('system.users')).toBe(false);
  });
});

describe('listLeagueMembers', () => {
  const collection = (...names: string[]) => async () => names;

  it('lists the members of a league without a members collection', async () => {
    await expect(listLeagueMembers(proLeague)).resolves.toEqual(['VioletMaze', 'Rawrdardian']);
  });

  it('adds the players of the members collection after the members', async () => {
    const league = { ...proLeague, membersFromCollection: 'proPlayers' };
    await expect(listLeagueMembers(league, collection('Bashtenne'))).resolves.toEqual(['VioletMaze', 'Rawrdardian', 'Bashtenne']);
  });

  it('lists a player in both once, whatever the case', async () => {
    const league = { ...proLeague, membersFromCollection: 'proPlayers' };
    await expect(listLeagueMembers(league, collection('violetmaze'))).resolves.toEqual(['VioletMaze', 'Rawrdardian']);
  });
});
