import { describe, expect, it } from '@jest/globals';
import { IWarmPoolRequest } from './warm-pool.interfaces';
import { IWarmWindow } from '../league/league.interfaces';
import { DrainCandidate, DungeonView, leagueWarmPools, planDrain, planPool, poolFloor, poolTarget, requestWarmPool, windowsWithBurstReached } from './warm-pool.pools';

const at = (iso: string) => new Date(iso);
const MINUTE = 60 * 1000;

const window = (start: string, end: string, burst: number, minSustain: number): IWarmWindow => ({ start, end, burst, minSustain });
const warmPool = [
  window('2026-12-12T16:50:00Z', '2026-12-12T18:00:00Z', 10, 6),
  window('2026-12-12T18:00:00Z', '2026-12-12T19:00:00Z', 0, 3),
  window('2026-12-26T17:50:00Z', '2026-12-26T19:00:00Z', 10, 6),
];

const league = { slug: 'qtest-season', state: 'active' as const, warmPool };

const poolsAt = (iso: string, overrides: Partial<typeof league> = {}, cluster: 'dev' | 'prod' = 'prod') =>
  leagueWarmPools({ ...league, ...overrides }, 'do2-s3', cluster, at(iso));
const targetAt = (iso: string, burstsDone: string[] = [], overrides: Partial<typeof league> = {}) => {
  const [pool] = poolsAt(iso, overrides);
  return pool && poolTarget(pool, new Set(burstsDone));
};

describe('leagueWarmPools', () => {
  it('opens with the first window', () => {
    expect(poolsAt('2026-12-12T16:50:00Z').map((pool) => pool.key)).toEqual(['league/qtest-season']);
  });

  it('is closed before the first window', () => {
    expect(poolsAt('2026-12-12T16:49:59Z')).toEqual([]);
  });

  it('is one pool across the windows of a league, so a dungeon is kept when one window hands over to the next', () => {
    expect(poolsAt('2026-12-12T18:00:00Z').map((pool) => pool.key)).toEqual(['league/qtest-season']);
  });

  it('is closed when the last window ended', () => {
    expect(poolsAt('2026-12-12T19:00:00Z')).toEqual([]);
  });

  it('is closed in a gap between windows', () => {
    expect(poolsAt('2026-12-20T00:00:00Z')).toEqual([]);
  });

  it('opens again with a later window', () => {
    expect(poolsAt('2026-12-26T17:50:00Z')).toHaveLength(1);
  });

  it('asks for the burst of a window until it is done', () => {
    expect(targetAt('2026-12-12T16:50:00Z')).toBe(10);
  });

  it('asks for the floor of a window once its burst is done', () => {
    expect(targetAt('2026-12-12T17:30:00Z', ['2026-12-12T16:50:00.000Z'])).toBe(6);
  });

  it('asks for the floor of the window that follows', () => {
    expect(targetAt('2026-12-12T18:00:00Z')).toBe(3);
  });

  it('asks for a window without a burst at its floor from the start', () => {
    expect(targetAt('2026-12-12T18:30:00Z')).toBe(3);
  });

  it('keeps the pool until the last window that follows without a gap ends', () => {
    expect(poolsAt('2026-12-12T16:50:00Z')[0]?.endsAt).toEqual(at('2026-12-12T19:00:00Z'));
  });

  it('keeps the pool only until the window ends when the next one starts later', () => {
    const gap = [window('2026-12-12T16:50:00Z', '2026-12-12T18:00:00Z', 10, 6), window('2026-12-12T18:30:00Z', '2026-12-12T19:00:00Z', 0, 3)];
    expect(poolsAt('2026-12-12T17:00:00Z', { warmPool: gap })[0]?.endsAt).toEqual(at('2026-12-12T18:00:00Z'));
  });

  it('asks for the largest ask of the windows that overlap', () => {
    const overlap = [window('2026-12-12T16:50:00Z', '2026-12-12T19:00:00Z', 0, 3), window('2026-12-12T17:00:00Z', '2026-12-12T18:00:00Z', 0, 8)];
    expect(targetAt('2026-12-12T17:30:00Z', [], { warmPool: overlap })).toBe(8);
  });

  it('asks for the larger of the burst and the floor of a window that bursts below its floor', () => {
    expect(targetAt('2026-12-12T17:00:00Z', [], { warmPool: [window('2026-12-12T16:50:00Z', '2026-12-12T18:00:00Z', 2, 6)] })).toBe(6);
  });

  it('applies a changed floor to a pool that is already up', () => {
    const raised = [{ ...warmPool[0]!, minSustain: 9 }];
    expect(targetAt('2026-12-12T17:00:00Z', ['2026-12-12T16:50:00.000Z'], { warmPool: raised })).toBe(9);
  });

  it('ends the pool when a window is shortened', () => {
    const shortened = [{ ...warmPool[0]!, end: '2026-12-12T17:00:00Z' }];
    expect(poolsAt('2026-12-12T17:30:00Z', { warmPool: shortened })).toEqual([]);
  });

  it('launches the dungeons of the league for its world', () => {
    expect(poolsAt('2026-12-12T17:00:00Z')[0]?.launch).toEqual({ dungeonType: 'do2-s3', leagueSlug: 'qtest-season' });
  });

  it('is closed for a league without a warm pool', () => {
    const { warmPool: _removed, ...withoutPool } = league;
    expect(leagueWarmPools(withoutPool, 'do2-s3', 'prod', at('2026-12-12T17:00:00Z'))).toEqual([]);
  });

  it('is closed for a league with no windows', () => {
    expect(poolsAt('2026-12-12T17:00:00Z', { warmPool: [] })).toEqual([]);
  });

  it.each(['draft', 'completed', 'archived'] as const)('is closed for a %s league', (state) => {
    expect(poolsAt('2026-12-12T17:00:00Z', { state: state as 'active' })).toEqual([]);
  });

  it('opens on the cluster its windows name', () => {
    expect(poolsAt('2026-12-12T17:00:00Z', { warmPool: [{ ...warmPool[0]!, clusters: ['prod'] }] }, 'prod')).toHaveLength(1);
  });

  it('is closed on a cluster its windows do not name', () => {
    expect(poolsAt('2026-12-12T17:00:00Z', { warmPool: [{ ...warmPool[0]!, clusters: ['prod'] }] }, 'dev')).toEqual([]);
  });

  it('opens on every cluster for windows that name no cluster', () => {
    expect(poolsAt('2026-12-12T17:00:00Z', {}, 'dev')).toHaveLength(1);
  });

  it('only counts the windows of the cluster', () => {
    const split = [{ ...warmPool[0]!, clusters: ['dev' as const] }, { ...warmPool[0]!, start: '2026-12-12T16:55:00Z', burst: 2, minSustain: 2, clusters: ['prod' as const] }];
    expect(poolsAt('2026-12-12T17:00:00Z', { warmPool: split }, 'prod')[0]?.windows.map((w) => w.burst)).toEqual([2]);
  });

  it('skips a window with an unreadable time', () => {
    expect(poolsAt('2026-12-12T17:00:00Z', { warmPool: [window('tomorrow', '2026-12-12T18:00:00Z', 10, 6)] })).toEqual([]);
  });
});

describe('windowsWithBurstReached', () => {
  const pool = poolsAt('2026-12-12T17:00:00Z')[0]!;

  it('reaches the burst of a window once the pool holds that many unused dungeons', () => {
    expect(windowsWithBurstReached(pool, new Set(), 10)).toEqual(['2026-12-12T16:50:00.000Z']);
  });

  it('does not reach the burst with fewer unused dungeons', () => {
    expect(windowsWithBurstReached(pool, new Set(), 9)).toEqual([]);
  });

  it('does not reach a burst again', () => {
    expect(windowsWithBurstReached(pool, new Set(['2026-12-12T16:50:00.000Z']), 10)).toEqual([]);
  });

  it('reaches a burst of 0 right away', () => {
    const noBurst = poolsAt('2026-12-12T18:30:00Z')[0]!;
    expect(windowsWithBurstReached(noBurst, new Set(), 0)).toEqual(['2026-12-12T18:00:00.000Z']);
  });
});

describe('requestWarmPool', () => {
  const request: IWarmPoolRequest & { id: string } = {
    id: 'abc',
    world: 'do2-s3',
    count: 4,
    from: at('2026-12-12T17:00:00Z'),
    until: at('2026-12-12T19:00:00Z'),
    note: '',
    cancelledAt: null,
  };
  const poolAt = (iso: string, overrides: Partial<IWarmPoolRequest> = {}) => requestWarmPool({ ...request, ...overrides }, at(iso));

  it('keeps its count while it lasts', () => {
    const [pool] = poolAt('2026-12-12T18:00:00Z');
    expect(poolTarget(pool!, new Set())).toBe(4);
  });

  it('keeps its count once its burst is done', () => {
    const [pool] = poolAt('2026-12-12T18:00:00Z');
    expect(poolTarget(pool!, new Set([pool!.windows[0]!.key]))).toBe(4);
  });

  it('launches the dungeons of the world without a league', () => {
    expect(poolAt('2026-12-12T18:00:00Z')[0]?.launch).toEqual({ dungeonType: 'do2-s3', worldSlug: 'do2-s3' });
  });

  it('is closed before it starts', () => {
    expect(poolAt('2026-12-12T16:59:59Z')).toEqual([]);
  });

  it('is closed once it ended', () => {
    expect(poolAt('2026-12-12T19:00:00Z')).toEqual([]);
  });

  it('is closed once cancelled', () => {
    expect(poolAt('2026-12-12T18:00:00Z', { cancelledAt: at('2026-12-12T17:30:00Z') })).toEqual([]);
  });
});

const now = at('2026-12-12T17:10:00Z');
const dungeon = (name: string, overrides: Partial<DungeonView> = {}): DungeonView => ({
  id: name,
  dungeonName: name,
  launchedAt: new Date(now.getTime() - MINUTE),
  registeredAt: null,
  ...overrides,
});
const oldDungeon = (name: string, overrides: Partial<DungeonView> = {}) =>
  dungeon(name, { launchedAt: new Date(now.getTime() - 30 * MINUTE), registeredAt: new Date(now.getTime() - 25 * MINUTE), ...overrides });
const states = (...entries: [string, string][]) => new Map(entries);

describe('planPool', () => {
  it('launches the whole target for a new pool', () => {
    expect(planPool(6, [], states(), now).launch).toBe(6);
  });

  it('launches nothing at the target', () => {
    const dungeons = [oldDungeon('d700'), oldDungeon('d701')];
    expect(planPool(2, dungeons, states(['d700', 'available'], ['d701', 'available']), now).launch).toBe(0);
  });

  it('launches nothing above the target', () => {
    const dungeons = [oldDungeon('d700'), oldDungeon('d701'), oldDungeon('d702')];
    expect(planPool(2, dungeons, states(['d700', 'available'], ['d701', 'available'], ['d702', 'available']), now).launch).toBe(0);
  });

  it('replaces a dungeon a player has taken', () => {
    const dungeons = [oldDungeon('d700'), oldDungeon('d701')];
    expect(planPool(2, dungeons, states(['d700', 'reserved'], ['d701', 'available']), now).launch).toBe(1);
  });

  it.each(['reserved', 'awaiting-player', 'in-use'])('records a %s dungeon as taken', (state) => {
    expect(planPool(1, [oldDungeon('d700')], states(['d700', state]), now).taken).toEqual(['d700']);
  });

  it('does not record an available dungeon as taken', () => {
    expect(planPool(1, [oldDungeon('d700')], states(['d700', 'available']), now).taken).toEqual([]);
  });

  it('counts a dungeon that is still booting as unused', () => {
    expect(planPool(1, [dungeon('d700')], states(), now).launch).toBe(0);
  });

  it('replaces a dungeon that never registered', () => {
    const lost = dungeon('d700', { launchedAt: new Date(now.getTime() - 8 * MINUTE) });
    expect(planPool(1, [lost], states(), now)).toMatchObject({ launch: 1, lost: [{ id: 'd700', neverRegistered: true }] });
  });

  it('replaces a dungeon that registered and then disappeared', () => {
    expect(planPool(1, [oldDungeon('d700')], states(), now)).toMatchObject({ launch: 1, lost: [{ id: 'd700', neverRegistered: false }] });
  });

  it('counts an unreachable dungeon as unused', () => {
    expect(planPool(1, [oldDungeon('d700')], states(['d700', 'unreachable']), now).launch).toBe(0);
  });

  it('records the first sight of a dungeon', () => {
    expect(planPool(1, [dungeon('d700')], states(['d700', 'available']), now).registered).toEqual(['d700']);
  });

  it('does not record a dungeon seen before again', () => {
    expect(planPool(1, [oldDungeon('d700')], states(['d700', 'available']), now).registered).toEqual([]);
  });

  it('tops up a sustained pool of many taken dungeons at once', () => {
    const dungeons = [0, 1, 2, 3, 4, 5].map((i) => oldDungeon(`d70${i}`));
    const taken = states(['d700', 'in-use'], ['d701', 'in-use'], ['d702', 'in-use'], ['d703', 'available'], ['d704', 'available'], ['d705', 'available']);
    expect(planPool(6, dungeons, taken, now).launch).toBe(3);
  });
});

describe('planDrain', () => {
  const candidate = (dungeonName: string, state: string | undefined, healthyAt: string | null, launchedAt = '2026-12-12T06:00:00Z'): DrainCandidate => ({
    id: dungeonName,
    dungeonName,
    launchedAt: at(launchedAt),
    state,
    healthySince: healthyAt ? at(healthyAt) : null,
  });
  const names = (planned: DrainCandidate[]) => planned.map((c) => c.dungeonName);

  it('drains nothing at the floor', () => {
    expect(planDrain(2, [candidate('d700', 'available', '2026-12-12T06:02:00Z'), candidate('d701', 'available', '2026-12-12T06:03:00Z')])).toEqual([]);
  });

  it('drains what is above the floor', () => {
    const planned = planDrain(1, [candidate('d700', 'available', '2026-12-12T06:02:00Z'), candidate('d701', 'available', '2026-12-12T06:03:00Z')]);
    expect(planned).toHaveLength(1);
  });

  it('drains the latest healthy available dungeon first, the queue takes the one healthy the longest', () => {
    const planned = planDrain(1, [candidate('d700', 'available', '2026-12-12T06:02:00Z'), candidate('d701', 'available', '2026-12-12T06:03:00Z')]);
    expect(names(planned)).toEqual(['d701']);
  });

  it('drains a booting dungeon before an available one', () => {
    const planned = planDrain(1, [candidate('d700', undefined, null), candidate('d701', 'available', '2026-12-12T06:03:00Z')]);
    expect(names(planned)).toEqual(['d700']);
  });

  it('drains the latest launched booting dungeon first', () => {
    const planned = planDrain(1, [candidate('d700', undefined, null, '2026-12-12T06:00:00Z'), candidate('d701', undefined, null, '2026-12-12T06:01:00Z')]);
    expect(names(planned)).toEqual(['d701']);
  });

  it('drains an unreachable dungeon before a booting one', () => {
    const planned = planDrain(1, [candidate('d700', undefined, null), candidate('d701', 'unreachable', null)]);
    expect(names(planned)).toEqual(['d701']);
  });

  it('drains a rebuilding dungeon before a booting one', () => {
    const planned = planDrain(1, [candidate('d700', undefined, null), candidate('d701', 'building', '2026-12-12T06:03:00Z')]);
    expect(names(planned)).toEqual(['d701']);
  });
});

describe('poolFloor', () => {
  it('is the highest floor of the open windows', () => {
    const windows = [
      { key: 'a', start: at('2026-12-12T16:50:00Z'), end: at('2026-12-12T18:00:00Z'), burst: 10, minSustain: 6 },
      { key: 'b', start: at('2026-12-12T17:00:00Z'), end: at('2026-12-12T18:00:00Z'), burst: 0, minSustain: 3 },
    ];
    expect(poolFloor({ windows })).toBe(6);
  });
});
