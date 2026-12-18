import { describe, expect, it } from '@jest/globals';
import { assertPlayerIsMember } from './league.membership';

const proLeague = {
  slug: 'qtest-pro',
  displayName: 'Test Pro',
  joinPolicy: 'invite-only' as const,
  members: ['VioletMaze', 'Rawrdardian'],
};

const play = (playerName: string, league = proLeague) => () => assertPlayerIsMember(league, playerName);

describe('assertPlayerIsMember', () => {
  it('allows a member of an invite-only league', () => {
    expect(play('VioletMaze')).not.toThrow();
  });

  it('ignores the case of the player name', () => {
    expect(play('violetmaze')).not.toThrow();
  });

  it('blocks a player who is not a member', () => {
    expect(play('Steve')).toThrow("'Test Pro' is invite-only and 'Steve' is not invited");
  });

  it('blocks everyone from an invite-only league without members', () => {
    expect(play('VioletMaze', { ...proLeague, members: [] })).toThrow('is invite-only');
  });

  it('allows anyone into a league that auto-joins', () => {
    expect(play('Steve', { ...proLeague, joinPolicy: 'auto' as never })).not.toThrow();
  });
});
