// Needs a MongoDB you can write to: NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/warmPool
// NODE_ENV=test appends -test to the database name and the tests refuse any other name. Skipped without MONGODB_URL
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';

const hasDatabase = Boolean(process.env['MONGODB_URL']) && process.env['NODE_ENV'] === 'test';
const describeWithDatabase = hasDatabase ? describe : describe.skip;

const MINUTE = 60 * 1000;
const PHASE_START = new Date('2026-12-12T17:00:00Z');
const minutesFromStart = (minutes: number) => new Date(PHASE_START.getTime() + minutes * MINUTE);

describeWithDatabase('warm pool', () => {
  let modules: Awaited<ReturnType<typeof loadModules>>;
  const slug = 'qtest-warm-pool';
  // A failed launch is not retried at once, per pool, so the test that fails one uses a league of its own
  const brokenSlug = 'qtest-warm-pool-broken';
  const world = 'qtest-world';

  beforeAll(async () => {
    modules = await loadModules();
    await mongoose.connect(modules.config.mongoose.url);
    const name = mongoose.connection.db?.databaseName ?? '';
    if (!name.endsWith('-test')) {
      throw new Error(`Refusing to run on database "${name}", its name must end with -test`);
    }
  });

  afterAll(async () => {
    await clean();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await clean();
  });

  const db = () => mongoose.connection.db!;

  async function clean() {
    if (!mongoose.connection.db) return;
    await db().collection('leagues').deleteMany({ slug: { $in: [slug, brokenSlug] } });
    await db().collection('worlds').deleteMany({ slug: world });
    for (const collection of ['warmPoolDungeons', 'warmPoolRequests', 'warmPoolLeases', 'warmPoolBursts']) {
      await db().collection(collection).deleteMany({});
    }
    await db().collection('instances').deleteMany({ name: { $regex: /^d7/ } });
    await db().collection('tasks').deleteMany({ type: { $in: ['launch-ecs-dungeon', 'terminate-ecs-dungeon'] } });
    await db().collection('configs').deleteMany({ entity: { $regex: /^d7/ } });
  }

  const iso = (minutes: number) => minutesFromStart(minutes).toISOString();
  // A burst of 3 ten minutes before the phase, 2 kept for an hour, then 1 kept for an hour more
  const pool = [
    { start: iso(-10), end: iso(60), burst: 3, minSustain: 2 },
    { start: iso(60), end: iso(120), burst: 0, minSustain: 1 },
  ];

  async function createLeague(warmPool: Record<string, unknown>[] | undefined, extra: Record<string, unknown> = {}) {
    await db().collection('leagues').insertOne({
      slug,
      displayName: slug,
      owner: 'qtest',
      state: 'active',
      items: {},
      display: { runTypeId: 2, colour: 0, material: 'STONE' },
      deck: { defaultCards: [] },
      server: { dungeonType: world, minecraft: { version: '1.21.8' } },
      ...(warmPool ? { warmPool } : {}),
      ...extra,
    });
  }

  async function createWorld() {
    await db().collection('worlds').insertOne({
      slug: world,
      storage: { source: 'restic' },
      claimFilters: {},
      minecraft: { version: '1.21.8', protocol: 772 },
      datapacks: [],
      mods: [],
      resources: { none: true },
      resourcePack: { none: true },
    });
  }

  const reconcile = (minutes: number) => modules.reconcile.reconcileWarmPools(minutesFromStart(minutes));
  const launchTasks = () => db().collection('tasks').find({ type: 'launch-ecs-dungeon' }).toArray();
  const launchedNames = async () => (await launchTasks()).map((task) => task['arguments'][1]).sort();
  const liveNames = async () =>
    (await db().collection('warmPoolDungeons').find({ live: true }).toArray()).map((dungeon) => dungeon['dungeonName']).sort();
  const protectedNames = async (minutes: number) => [...(await modules.reconcile.getWarmPoolDungeonNames(minutesFromStart(minutes)))].sort();

  async function setInstance(name: string, state: string) {
    await db().collection('instances').updateOne(
      { name },
      { $set: { name, ip: `10.0.0.${name.slice(1)}`, state, claimFilters: { 'dungeon-type': [world] }, requiresRebuild: false, healthySince: minutesFromStart(-10) } },
      { upsert: true }
    );
  }

  const setLeague = (set: Record<string, unknown>) => db().collection('leagues').updateOne({ slug }, { $set: set });

  describe('of a league', () => {
    it('launches the burst when the lead time starts', async () => {
      await createLeague(pool);
      await reconcile(-10);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702']);
    });

    it('tags a burst launch with its pool and reason', async () => {
      await createLeague(pool);
      await reconcile(-10);
      const [task] = await launchTasks();
      expect(task!['arguments']).toEqual(expect.arrayContaining([`launch-source=league/${slug}`, 'launch-reason=warm-pool-burst']));
    });

    it('tags a launch back up to the floor with its reason', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(-9);
      await setInstance('d700', 'reserved');
      await setInstance('d701', 'reserved');
      await reconcile(0);
      const tasks = await launchTasks();
      expect(tasks[tasks.length - 1]!['arguments']).toEqual(expect.arrayContaining(['launch-reason=warm-pool-refill']));
    });

    it('launches nothing before the lead time', async () => {
      await createLeague(pool);
      await reconcile(-11);
      expect(await launchedNames()).toEqual([]);
    });

    it('launches nothing for a league without a warm pool', async () => {
      await createLeague(undefined);
      await reconcile(0);
      expect(await launchedNames()).toEqual([]);
    });

    it('launches the dungeons for the league and without a player', async () => {
      await createLeague(pool);
      await reconcile(-10);
      const [task] = await launchTasks();
      expect(task?.['arguments'].slice(0, 1).concat(task?.['arguments'].slice(2))).toEqual([
        'launch-ecs-dungeon-dev',
        `dungeon-type=${world}`,
        `league-slug=${slug}`,
        'mc-version=1.21.8',
        'warm-pool=true',
        'keep-until=2026-12-12T19:00:00.000Z',
        `launch-source=league/${slug}`,
        'launch-reason=warm-pool-burst',
      ]);
    });

    it('configures the dungeon type of the dungeons', async () => {
      await createLeague(pool);
      await reconcile(-10);
      expect((await db().collection('configs').findOne({ entity: 'd700', key: 'dungeon-type' }))?.['value']).toBe(world);
    });

    it('does not launch again on the next cycle', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await reconcile(-9);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('does not launch twice when two workers reconcile at once', async () => {
      await createLeague(pool);
      await Promise.all([reconcile(-10), reconcile(-10)]);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('does not take names of dungeons that are still booting', async () => {
      await createLeague(pool);
      await reconcile(-10);
      expect(await modules.fargate.allocateFargateDungeonNames(2)).toEqual(['d703', 'd704']);
    });

    it('frees the name of a launch the job-scheduler left in progress', async () => {
      const stale = new Date(Date.now() - 8 * MINUTE);
      await db().collection('tasks').insertOne({
        type: 'launch-ecs-dungeon',
        arguments: ['launch-ecs-dungeon-dev', 'd700'],
        state: 'IN_PROGRESS',
        server: 'job-scheduler',
        createdAt: stale,
        updatedAt: stale,
      });
      expect(await modules.fargate.allocateFargateDungeonNames(1)).toEqual(['d700']);
    });

    it('keeps the name of a launch that is in progress', async () => {
      await db().collection('tasks').insertOne({
        type: 'launch-ecs-dungeon',
        arguments: ['launch-ecs-dungeon-dev', 'd700'],
        state: 'IN_PROGRESS',
        server: 'job-scheduler',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      expect(await modules.fargate.allocateFargateDungeonNames(1)).toEqual(['d701']);
    });

    it('counts the dungeons that are still booting toward the concurrency limit', async () => {
      await createLeague(pool);
      await reconcile(-10);
      expect(await modules.fargate.countUnregisteredWarmLaunches()).toBe(3);
    });

    it('does not replace a dungeon at the start while the burst is still above the floor', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(0);
      await setInstance('d700', 'reserved');
      await reconcile(1);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('replaces the dungeons players take, down to the floor', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(0);
      await setInstance('d700', 'reserved');
      await setInstance('d701', 'in-use');
      await reconcile(1);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702', 'd703']);
    });

    it('keeps replacing up to the burst while players take dungeons before it is reached', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'in-use');
      await reconcile(1);
      await setInstance('d703', 'reserved');
      await setInstance('d704', 'available');
      await reconcile(2);
      expect(await launchTasks()).toHaveLength(7);
    });

    it('lowers the floor when the next window starts', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(0);
      await setInstance('d700', 'in-use');
      await setInstance('d701', 'in-use');
      await reconcile(61);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('stops launching once the last window ended', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'in-use');
      await reconcile(120);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('ends the records of the dungeons when the pool is over', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await reconcile(120);
      expect(await liveNames()).toEqual([]);
    });

    it('launches the extra dungeons when the burst grows', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setLeague({ 'warmPool.0.burst': 5 });
      await reconcile(-9);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702', 'd703', 'd704']);
    });

    it('launches the extra dungeons when the floor grows', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await setLeague({ 'warmPool.0.minSustain': 5 });
      await reconcile(1);
      expect(await launchTasks()).toHaveLength(5);
    });

    it('does not launch on a cluster the windows do not name', async () => {
      await createLeague(pool.map((window) => ({ ...window, clusters: ['prod'] })));
      await reconcile(-10);
      expect(await launchedNames()).toEqual([]);
    });

    it('launches on the cluster the windows name', async () => {
      await createLeague(pool.map((window) => ({ ...window, clusters: ['dev'] })));
      await reconcile(-10);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702']);
    });

    it('stops protecting the dungeons when the windows move to another cluster', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setLeague({ warmPool: pool.map((window) => ({ ...window, clusters: ['prod'] })) });
      expect(await protectedNames(30)).toEqual([]);
    });

    it('only launches names that the cluster routes', async () => {
      modules.config.fargateDungeonSlots = 2;
      try {
        await createLeague(pool);
        await reconcile(-10);
        expect(await launchedNames()).toEqual(['d700', 'd701']);
      } finally {
        modules.config.fargateDungeonSlots = undefined;
      }
    });

    it('launches only what fits under the concurrency limit', async () => {
      await createLeague([{ ...pool[0]!, burst: 5 }]);
      for (let i = 0; i < 18; i++) await setInstance(`d${720 + i}`, 'in-use');
      await reconcile(-10);
      expect(await launchTasks()).toHaveLength(2);
    });

    it('does not launch while Fargate launches are disabled', async () => {
      await createLeague(pool);
      await db().collection('configs').insertOne({ entity: 'global', key: 'enable-fargate-launches', value: 'false' });
      await reconcile(-10);
      const launched = await launchTasks();
      await db().collection('configs').deleteOne({ entity: 'global', key: 'enable-fargate-launches' });
      expect(launched).toEqual([]);
    });

    it('records nothing when the launch can not be scheduled', async () => {
      await createLeague(pool, { slug: brokenSlug, server: undefined, world: 'qtest-missing-world' });
      await reconcile(-10);
      expect(await liveNames()).toEqual([]);
    });

    it('replaces a dungeon that never came up under a new name', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d701', 'available');
      await setInstance('d702', 'available');
      await reconcile(-2);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702', 'd703']);
    });

    it('does not reuse the name of a dungeon that never came up', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d701', 'available');
      await setInstance('d702', 'available');
      await reconcile(-2);
      expect(await liveNames()).toEqual(['d701', 'd702', 'd703']);
    });

    it('keeps topping up to the burst when players take dungeons before it is reached', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d700', 'reserved');
      await reconcile(-9);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702', 'd703']);
    });

    it('does not top up to the burst again once it is reached', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(-9);
      await setInstance('d700', 'in-use');
      await setInstance('d701', 'in-use');
      await reconcile(-8);
      expect(await launchTasks()).toHaveLength(3 + 1);
    });

    it('keeps the same dungeons when one window hands over to the next', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(59);
      await reconcile(60);
      expect(await protectedNames(60)).toEqual(['d700', 'd701', 'd702']);
    });

    it('does not launch for a window that follows without a burst while the pool is at its floor', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(59);
      await reconcile(60);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('ends the pool in a gap between windows', async () => {
      await createLeague([
        { start: iso(-10), end: iso(60), burst: 3, minSustain: 2 },
        { start: iso(90), end: iso(120), burst: 0, minSustain: 1 },
      ]);
      await reconcile(-10);
      await reconcile(70);
      expect(await liveNames()).toEqual([]);
    });

    it('launches the burst of a window that opens after a gap', async () => {
      await createLeague([
        { start: iso(-10), end: iso(60), burst: 3, minSustain: 2 },
        { start: iso(90), end: iso(120), burst: 4, minSustain: 1 },
      ]);
      await reconcile(-10);
      await reconcile(70);
      await reconcile(90);
      expect(await launchTasks()).toHaveLength(3 + 4);
    });

    const terminatedNames = async () =>
      (await db().collection('tasks').find({ type: 'terminate-ecs-dungeon' }).toArray()).map((task) => task['arguments'][1]).sort();

    it('stops the task of a dungeon that never came up', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d701', 'available');
      await setInstance('d702', 'available');
      await reconcile(-2);
      expect(await terminatedNames()).toEqual(['d700']);
    });

    it('stops the task of a dungeon whose instance was dropped', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(-9);
      await db().collection('instances').deleteOne({ name: 'd701' });
      await reconcile(0);
      expect(await terminatedNames()).toEqual(['d701']);
    });

    it('stops the task of a lost dungeon once', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(-9);
      await db().collection('instances').deleteOne({ name: 'd701' });
      await reconcile(0);
      await reconcile(1);
      expect(await terminatedNames()).toEqual(['d701']);
    });

    it('does not reuse the name of a dropped dungeon while its task stops', async () => {
      await createLeague(pool);
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(-9);
      await setInstance('d700', 'in-use');
      await setInstance('d702', 'in-use');
      await db().collection('instances').deleteOne({ name: 'd701' });
      await reconcile(0);
      expect(await liveNames()).toEqual(['d703', 'd704']);
    });

    it('does not stop the task of a dungeon a player took', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d700', 'in-use');
      await reconcile(0);
      await db().collection('instances').deleteOne({ name: 'd700' });
      await reconcile(10);
      expect(await terminatedNames()).not.toContain('d700');
    });

    it('protects the unused dungeons from the idle failsafe', async () => {
      await createLeague(pool);
      await reconcile(-10);
      expect(await protectedNames(30)).toEqual(['d700', 'd701', 'd702']);
    });

    it('stops protecting the dungeons when the pool is over', async () => {
      await createLeague(pool);
      await reconcile(-10);
      expect(await protectedNames(120)).toEqual([]);
    });

    it('stops protecting the dungeons when the pool is removed from the spec', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await db().collection('leagues').updateOne({ slug }, { $unset: { warmPool: '' } });
      expect(await protectedNames(30)).toEqual([]);
    });

    it('protects the dungeons longer when the last window is extended', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setLeague({ 'warmPool.1.end': iso(300) });
      expect(await protectedNames(240)).toEqual(['d700', 'd701', 'd702']);
    });

    it('stops protecting a dungeon a player has taken', async () => {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d700', 'reserved');
      await setInstance('d701', 'available');
      await setInstance('d702', 'available');
      await reconcile(0);
      expect(await protectedNames(1)).toEqual(['d701', 'd702', 'd703']);
    });
  });

  describe('of a request', () => {
    const create = (request: Record<string, unknown>) => modules.service.createWarmPoolRequest(request as never, minutesFromStart(0));

    it('launches the dungeons of the world right away', async () => {
      await createWorld();
      await create({ world, count: 4, minutes: 120 });
      await reconcile(0);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702', 'd703']);
    });

    it('launches for the world and not for a league', async () => {
      await createWorld();
      await create({ world, count: 1, minutes: 120 });
      await reconcile(0);
      const [task] = await launchTasks();
      expect(task?.['arguments'].slice(0, 1).concat(task?.['arguments'].slice(2))).toEqual([
        'launch-ecs-dungeon-dev',
        `dungeon-type=${world}`,
        `world-slug=${world}`,
        'mc-version=1.21.8',
        'warm-pool=true',
        'keep-until=2026-12-12T19:00:00.000Z',
        expect.stringMatching(/^launch-source=request\/[0-9a-f]{24}$/),
        'launch-reason=warm-pool-refill',
      ]);
    });

    it('does not carry the league of an earlier launch of the name over', async () => {
      await createWorld();
      await db().collection('configs').insertOne({ entity: 'd700', key: 'league-slug', value: 'do2-s2-comp' });
      await create({ world, count: 1, minutes: 120 });
      await reconcile(0);
      expect(await db().collection('configs').findOne({ entity: 'd700', key: 'league-slug' })).toBeNull();
    });

    it('waits for its start', async () => {
      await createWorld();
      await create({ world, count: 2, from: minutesFromStart(30), minutes: 60 });
      await reconcile(0);
      expect(await launchedNames()).toEqual([]);
    });

    it('replaces the dungeons players take', async () => {
      await createWorld();
      await create({ world, count: 2, minutes: 120 });
      await reconcile(0);
      await setInstance('d700', 'in-use');
      await setInstance('d701', 'available');
      await reconcile(1);
      expect(await launchedNames()).toEqual(['d700', 'd701', 'd702']);
    });

    it('adds to the pool of a league of the same world', async () => {
      await createWorld();
      await createLeague(pool);
      await create({ world, count: 2, minutes: 120 });
      await reconcile(-10);
      for (const name of ['d700', 'd701', 'd702']) await setInstance(name, 'available');
      await reconcile(0);
      expect(await launchTasks()).toHaveLength(3 + 2);
    });

    it('stops launching once it ended', async () => {
      await createWorld();
      await create({ world, count: 2, minutes: 60 });
      await reconcile(0);
      await setInstance('d700', 'in-use');
      await setInstance('d701', 'in-use');
      await reconcile(60);
      expect(await launchTasks()).toHaveLength(2);
    });

    it('stops protecting its dungeons once cancelled', async () => {
      await createWorld();
      const request = await create({ world, count: 2, minutes: 120 });
      await reconcile(0);
      await modules.service.cancelWarmPoolRequest(request.id, minutesFromStart(10));
      expect(await protectedNames(11)).toEqual([]);
    });

    it('rejects a world that does not exist', async () => {
      await expect(create({ world: 'qtest-missing-world', count: 2, minutes: 60 })).rejects.toThrow("World 'qtest-missing-world' not found");
    });

    it('rejects a request that ended already', async () => {
      await createWorld();
      await expect(create({ world, count: 2, from: minutesFromStart(-120), minutes: 60 })).rejects.toThrow('already ended');
    });

    it('rejects cancelling a request twice', async () => {
      await createWorld();
      const request = await create({ world, count: 2, minutes: 60 });
      await modules.service.cancelWarmPoolRequest(request.id);
      await expect(modules.service.cancelWarmPoolRequest(request.id)).rejects.toThrow('not found or already cancelled');
    });

    it('lists the pools that are up in the status', async () => {
      await createWorld();
      await create({ world, count: 2, minutes: 60 });
      await reconcile(0);
      const status = await modules.service.getWarmPoolStatus(minutesFromStart(0));
      expect(status.pools.map((p) => [p.target, p.dungeons.map((d) => d.name)])).toEqual([[2, ['d700', 'd701']]]);
    });

    it('lists the running dungeons of a cancelled request as stopping', async () => {
      await createWorld();
      const request = await create({ world, count: 2, minutes: 60 });
      await reconcile(0);
      for (const name of ['d700', 'd701']) await setInstance(name, 'available');
      await modules.service.cancelWarmPoolRequest(request.id, minutesFromStart(1));
      await reconcile(1);
      const status = await modules.service.getWarmPoolStatus(minutesFromStart(1));
      expect(status.stopping.map((d) => [d.name, d.endReason])).toEqual([
        ['d700', 'pool-ended'],
        ['d701', 'pool-ended'],
      ]);
    });

    it('stops listing a dungeon once its instance is gone', async () => {
      await createWorld();
      const request = await create({ world, count: 2, minutes: 60 });
      await reconcile(0);
      await setInstance('d700', 'available');
      await modules.service.cancelWarmPoolRequest(request.id, minutesFromStart(1));
      await reconcile(1);
      const status = await modules.service.getWarmPoolStatus(minutesFromStart(1));
      expect(status.stopping.map((d) => d.name)).toEqual(['d700']);
    });

    it('does not list an unreachable dungeon as stopping, its task is gone', async () => {
      await createWorld();
      const request = await create({ world, count: 1, minutes: 60 });
      await reconcile(0);
      await setInstance('d700', 'available');
      await modules.service.cancelWarmPoolRequest(request.id, minutesFromStart(1));
      await reconcile(1);
      await setInstance('d700', 'unreachable');
      const status = await modules.service.getWarmPoolStatus(minutesFromStart(1));
      expect(status.stopping).toEqual([]);
    });

    it('does not list a dungeon a player took after its pool ended as stopping', async () => {
      await createWorld();
      const request = await create({ world, count: 1, minutes: 60 });
      await reconcile(0);
      await setInstance('d700', 'available');
      await modules.service.cancelWarmPoolRequest(request.id, minutesFromStart(1));
      await reconcile(1);
      await setInstance('d700', 'in-use');
      const status = await modules.service.getWarmPoolStatus(minutesFromStart(1));
      expect(status.stopping).toEqual([]);
    });

    it('lists a dungeon a player took as taken', async () => {
      await createWorld();
      await create({ world, count: 1, minutes: 60 });
      await reconcile(0);
      await setInstance('d700', 'in-use');
      await reconcile(1);
      const status = await modules.service.getWarmPoolStatus(minutesFromStart(1));
      expect(status.taken.map((d) => [d.name, d.state])).toEqual([['d700', 'in-use']]);
    });
  });

  describe('drain', () => {
    const poolKey = `league/${slug}`;
    const drain = (minutes: number, dryRun = false) => modules.drain.drainWarmPool(poolKey, dryRun, minutesFromStart(minutes));
    const liveNames = async () => (await db().collection('warmPoolDungeons').find({ live: true }).toArray()).map((d) => d['dungeonName']).sort();

    async function burstAndRegister() {
      await createLeague(pool);
      await reconcile(-10);
      await setInstance('d700', 'available');
      await setInstance('d701', 'available');
      await setInstance('d702', 'available');
      await db().collection('instances').updateOne({ name: 'd702' }, { $set: { healthySince: minutesFromStart(-1) } });
    }

    it('stops the dungeons above the floor', async () => {
      await burstAndRegister();
      expect((await drain(0)).dungeons.map((d) => d.name)).toEqual(['d702']);
    });

    it('keeps the floor in the pool', async () => {
      await burstAndRegister();
      await drain(0);
      expect(await liveNames()).toEqual(['d700', 'd701']);
    });

    it('terminates the drained task', async () => {
      await burstAndRegister();
      await drain(0);
      const terminated = await db().collection('tasks').find({ type: 'terminate-ecs-dungeon' }).toArray();
      expect(terminated.map((t) => t['arguments'][1])).toEqual(['d702']);
    });

    it('takes the drained dungeon out of the queue', async () => {
      await burstAndRegister();
      await drain(0);
      expect(await db().collection('instances').findOne({ name: 'd702' })).toBeNull();
    });

    it('does not launch the burst again after a drain', async () => {
      await burstAndRegister();
      await drain(0);
      await reconcile(1);
      expect(await launchTasks()).toHaveLength(3);
    });

    it('changes nothing on a dry run', async () => {
      await burstAndRegister();
      const result = await drain(0, true);
      expect([result.dungeons.map((d) => d.name), await liveNames()]).toEqual([['d702'], ['d700', 'd701', 'd702']]);
    });

    it('keeps a dungeon a player holds', async () => {
      await burstAndRegister();
      // The pool holds its burst, so it does not replace the dungeon the player took
      await reconcile(-9);
      await setInstance('d702', 'reserved');
      await reconcile(0);
      expect((await drain(0)).dungeons).toEqual([]);
    });

    it('rejects a pool that is not up', async () => {
      await expect(modules.drain.drainWarmPool('league/qtest-nothing', false, minutesFromStart(0))).rejects.toThrow('No warm pool');
    });
  });

  it('turns the pool off when an upserted league has no warm pool', async () => {
    await createLeague(pool);
    const { warmPool, ...withoutPool } = (await db().collection('leagues').findOne({ slug }))!;
    await modules.leagueService.upsertLeague(withoutPool as never);
    expect((await db().collection('leagues').findOne({ slug }))?.['warmPool']).toBeUndefined();
  });

  it('stores the warm pool of an upserted league', async () => {
    await createLeague(undefined);
    const league = (await db().collection('leagues').findOne({ slug }))!;
    await modules.leagueService.upsertLeague({ ...league, warmPool: pool } as never);
    expect((await db().collection('leagues').findOne({ slug }))?.['warmPool']).toEqual(pool);
  });

  describe('idle failsafe', () => {
    // Real time: the failsafe reads the clock itself, so the pool is up when the phase is about to start
    const tenMinutesAgo = new Date(Date.now() - 10 * MINUTE);
    const failsafeTerminated = async () =>
      (await db().collection('tasks').find({ type: 'terminate-ecs-dungeon' }).toArray()).map((task) => task['arguments'][1]).sort();

    async function createRunningPool() {
      const now = Date.now();
      await createLeague([{ start: new Date(now - MINUTE).toISOString(), end: new Date(now + 120 * MINUTE).toISOString(), burst: 3, minSustain: 2 }]);
      await modules.reconcile.reconcileWarmPools();
      await db().collection('tasks').deleteMany({});
    }

    async function addIdleInstance(name: string, state: string, reservedDate?: Date) {
      await db().collection('instances').insertOne({
        name,
        ip: `10.0.0.${name.slice(1)}`,
        state,
        requiresRebuild: false,
        healthySince: tenMinutesAgo,
        ...(reservedDate ? { reservedDate, reservedBy: 'qtest_player' } : {}),
      });
    }

    it('leaves an unused warm dungeon alone', async () => {
      await createRunningPool();
      await addIdleInstance('d700', 'available');
      await modules.worker.terminateIdleFargateDungeons();
      expect(await failsafeTerminated()).toEqual([]);
    });

    it('ends an idle dungeon that is not in a pool', async () => {
      await createRunningPool();
      await addIdleInstance('d750', 'available');
      await modules.worker.terminateIdleFargateDungeons();
      expect(await failsafeTerminated()).toEqual(['d750']);
    });

    it('ends an unused warm dungeon when the pool is removed from the spec', async () => {
      await createRunningPool();
      await addIdleInstance('d700', 'available');
      await db().collection('leagues').updateOne({ slug }, { $unset: { warmPool: '' } });
      await modules.worker.terminateIdleFargateDungeons();
      expect(await failsafeTerminated()).toEqual(['d700']);
    });

    it('leaves a warm dungeon alone that a player has just reserved', async () => {
      await createRunningPool();
      await addIdleInstance('d700', 'reserved', new Date());
      await modules.worker.terminateIdleFargateDungeons();
      expect(await failsafeTerminated()).toEqual([]);
    });

    it('ends a dungeon that was reserved and left unused', async () => {
      await createRunningPool();
      await addIdleInstance('d700', 'reserved', tenMinutesAgo);
      await modules.worker.terminateIdleFargateDungeons();
      expect(await failsafeTerminated()).toEqual(['d700']);
    });
  });
});

async function loadModules() {
  const [config, reconcile, service, fargate, worker, leagueService, drain] = await Promise.all([
    import('../../config/config'),
    import('./warm-pool.reconcile'),
    import('./warm-pool.service'),
    import('../server/fargate.service'),
    import('../../worker'),
    import('../league/league.service'),
    import('./warm-pool.drain'),
  ]);
  return { config: config.default, reconcile, service, fargate, worker, leagueService, drain };
}
