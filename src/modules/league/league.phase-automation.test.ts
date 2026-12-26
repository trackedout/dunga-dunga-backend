// Needs a MongoDB you can write to: NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/league
// NODE_ENV=test appends -test to the database name and the tests refuse any other name. Skipped without MONGODB_URL
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';

const hasDatabase = Boolean(process.env['MONGODB_URL']) && process.env['NODE_ENV'] === 'test';
const describeWithDatabase = hasDatabase ? describe : describe.skip;

describeWithDatabase('phase transition', () => {
  let modules: Awaited<ReturnType<typeof loadModules>>;
  const slugs: string[] = [];

  beforeAll(async () => {
    modules = await loadModules();
    await mongoose.connect(modules.config.mongoose.url);
    const name = mongoose.connection.db?.databaseName ?? '';
    if (!name.endsWith('-test')) {
      throw new Error(`Refusing to run on database "${name}", its name must end with -test`);
    }
  });

  afterAll(async () => {
    const db = mongoose.connection.db;
    if (db) {
      for (const collection of ['leagues', 'leaguePhaseStates', 'leaguePhaseTransitions', 'leaguePhaseAllocations', 'leaguePhaseStats', 'scores']) {
        await db.collection(collection).deleteMany({ $or: [{ slug: { $in: slugs } }, { leagueSlug: { $in: slugs } }] });
      }
      await db.collection('players').deleteMany({ playerName: { $regex: /^qtest_/ } });
      await db.collection('claims').deleteMany({ player: { $regex: /^qtest_/ } });
      await db.collection('events').deleteMany({ player: { $regex: /^qtest_/ } });
      await db.collection('tasks').deleteMany({ arguments: { $elemMatch: { $regex: /^\[qtest-/ } } });
    }
    await mongoose.disconnect();
  });

  const past = '2020-01-01T00:00:00Z';
  const pastEnd = '2020-01-01T00:05:00Z';
  const farFuture = '2099-01-01T00:00:00Z';

  async function createLeague(actions: string[], extra: Record<string, unknown> = {}) {
    const slug = `qtest-${Math.random().toString(36).slice(2, 10)}`;
    slugs.push(slug);
    const db = mongoose.connection.db!;
    await db.collection('leagues').insertOne({
      slug,
      displayName: slug,
      owner: 'qtest',
      state: 'active',
      items: { shards: { scoreboard: 'do2.inventory.shards' }, embers: { scoreboard: 'do2.lifetime.escaped.embers' } },
      phases: [
        { phase: 1, start: past, end: pastEnd },
        { phase: 2, start: pastEnd, end: farFuture },
        { phase: 3, start: farFuture, end: '2099-02-01T00:00:00Z' },
      ],
      phaseTransition: { autoTransition: true, allocation: { type: 'ember-potential' }, actions, excludedPlayers: [] },
      ...extra,
    });
    await db.collection('leaguePhaseStates').insertOne({ leagueSlug: slug, phase: 1, state: 'ACTIVE' });
    return slug;
  }

  async function seedPlayers(slug: string, withPlayerRecords = true) {
    const db = mongoose.connection.db!;
    const players = { qtest_a: [4, 40, 5], qtest_b: [10, 200, 10], qtest_c: [2, 5, 3], qtest_d: [0, 0, 8], qtest_e: [6, 100, 22] } as const;
    for (const [player, [runs, embers, shards]] of Object.entries(players)) {
      await db.collection('scores').insertMany([
        { player, slug, key: 'do2.inventory.shards', value: shards },
        { player, slug, key: 'do2.lifetime.escaped.embers', value: embers },
      ]);
      if (runs > 0) {
        await db.collection('leaguePhaseStats').insertOne({ leagueSlug: slug, phase: 1, player, stats: { total: runs } });
      }
      if (withPlayerRecords) {
        await db.collection('players').insertOne({ playerName: player, server: 'lobby', state: 'IN_LOBBY', isAllowedToPlayDO2: true });
      }
    }
  }

  const shardsOf = async (slug: string, player: string) =>
    (await mongoose.connection.db!.collection('scores').findOne({ slug, player, key: 'do2.inventory.shards' }))?.['value'];

  function fakeDeps(overrides: Partial<import('./league.phase-automation').TransitionDeps> = {}) {
    const clock = { now: new Date() };
    const created: string[] = [];
    const ops: string[] = [];
    const broadcasts: string[] = [];
    const told: string[] = [];
    const announced: string[] = [];
    const deps: import('./league.phase-automation').TransitionDeps = {
      ...modules.automation.defaultTransitionDeps(),
      now: () => clock.now,
      workerId: 'worker-1',
      leaseMs: 60_000,
      createEvent: (async (event: { player: string }) => {
        created.push(event.player);
        return {};
      }) as never,
      hasProcessedEvent: async () => false,
      notifyOps: async (message: string) => ops.push(message),
      broadcast: async (message: string) => broadcasts.push(message),
      tellPlayer: async (player: string, message: string) => told.push(`${player}: ${message}`),
      announceOnDiscord: async (announcement: { title: string }) => announced.push(announcement.title),
      ...overrides,
    };
    return { deps, clock, created, ops, broadcasts, told, announced };
  }

  const transitionOf = (slug: string, fromPhase: number) =>
    mongoose.connection.db!.collection('leaguePhaseTransitions').findOne({ leagueSlug: slug, fromPhase });
  const stateOf = async (slug: string, phase: number) =>
    (await mongoose.connection.db!.collection('leaguePhaseStates').findOne({ leagueSlug: slug, phase }))?.['state'];

  it('ends a phase once when two runners check at the same time', async () => {
    const slug = await createLeague(['compute-stats', 'notify-players']);
    const first = fakeDeps({ workerId: 'worker-1' });
    const second = fakeDeps({ workerId: 'worker-2' });

    await Promise.all([
      modules.automation.checkPhaseTransitions(first.deps, slug),
      modules.automation.checkPhaseTransitions(second.deps, slug),
    ]);

    const endedBroadcasts = [...first.broadcasts, ...second.broadcasts].filter((m) => m.startsWith(`[${slug}] Phase 1 has ended`));
    expect(endedBroadcasts.length).toBe(1);
    expect(await mongoose.connection.db!.collection('leaguePhaseTransitions').countDocuments({ leagueSlug: slug })).toBe(1);
    expect((await transitionOf(slug, 1))?.['status']).toBe('DONE');
    expect([await stateOf(slug, 1), await stateOf(slug, 2)]).toEqual(['COMPLETED', 'ACTIVE']);
  });

  it('does nothing when the phase has not ended', async () => {
    const slug = await createLeague(['compute-stats']);
    await mongoose.connection.db!.collection('leaguePhaseStates').updateOne({ leagueSlug: slug, phase: 1 }, { $set: { state: 'COMPLETED' } });
    await mongoose.connection.db!.collection('leaguePhaseStates').insertOne({ leagueSlug: slug, phase: 2, state: 'ACTIVE' });

    await modules.automation.checkPhaseTransitions(fakeDeps().deps, slug);

    expect(await transitionOf(slug, 2)).toBeNull();
  });

  it('allocates the shards of the ember-potential formula through the event service', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);
    const { deps, created } = fakeDeps();

    await modules.automation.checkPhaseTransitions(deps, slug);

    const rows = await mongoose.connection.db!.collection('leaguePhaseAllocations').find({ leagueSlug: slug, phase: 2 }).toArray();
    expect(Object.fromEntries(rows.map((r) => [r['player'], r['shards']]))).toEqual({ qtest_a: 17, qtest_b: 9, qtest_c: 19 });
    expect(created.sort()).toEqual(['qtest_a', 'qtest_b', 'qtest_c']);
    expect(rows.every((r) => r['status'] === 'APPLIED')).toBe(true);
  });

  it('leaves excluded players out of the phase stats', async () => {
    const slug = await createLeague(['compute-stats'], {
      phaseTransition: { autoTransition: true, allocation: { type: 'none' }, actions: ['compute-stats'], excludedPlayers: ['qtest_staff'] },
    });
    const db = mongoose.connection.db!;
    const at = new Date('2020-01-01T00:02:00Z');
    for (const player of ['qtest_staff', 'qtest_a']) {
      const runId = `${slug}-${player}`;
      await db.collection('claims').insertOne({ player, type: 'dungeon', state: 'invalid', metadata: { 'run-id': runId, slug }, createdAt: at });
      await db.collection('events').insertOne({ name: 'game-won', player, server: 'd900', count: 1, x: 0, y: 0, z: 0, sourceIP: '127.0.0.1', metadata: { 'run-id': runId }, createdAt: at });
    }

    await modules.automation.checkPhaseTransitions(fakeDeps().deps, slug);

    const rows = await db.collection('leaguePhaseStats').find({ leagueSlug: slug, phase: 1 }).toArray();
    expect(rows.map((r) => r['player'])).toEqual(['qtest_a']);
  });

  it('allocates nothing for allocation type none', async () => {
    const slug = await createLeague(['allocate-shards']);
    await mongoose.connection.db!.collection('leagues').updateOne({ slug }, { $set: { 'phaseTransition.allocation.type': 'none' } });
    await seedPlayers(slug);
    const { deps, created } = fakeDeps();

    await modules.automation.checkPhaseTransitions(deps, slug);

    expect(created).toEqual([]);
    expect((await transitionOf(slug, 1))?.['status']).toBe('DONE');
  });

  it('fails the step for an allocation type it does not support', async () => {
    const slug = await createLeague(['allocate-shards']);
    await mongoose.connection.db!.collection('leagues').updateOne({ slug }, { $set: { 'phaseTransition.allocation.type': 'flat' } });
    await seedPlayers(slug);

    await modules.automation.checkPhaseTransitions(fakeDeps().deps, slug);

    const step = (await transitionOf(slug, 1))?.['steps'][0];
    expect([step['status'], step['error']]).toEqual(['PENDING', expect.stringContaining('"flat"')]);
  });

  it('adds the allocated shards to the scoreboard', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);

    await modules.automation.checkPhaseTransitions(fakeDeps({ createEvent: modules.eventService.createEvent }).deps, slug);

    expect([await shardsOf(slug, 'qtest_a'), await shardsOf(slug, 'qtest_b'), await shardsOf(slug, 'qtest_c')]).toEqual([22, 19, 22]);
  });

  it('tops players up to the maxShards of the league allocation', async () => {
    const slug = await createLeague(['allocate-shards'], {
      phaseTransition: { autoTransition: true, allocation: { type: 'ember-potential', maxShards: 10 }, actions: ['allocate-shards'], excludedPlayers: [] },
    });
    await seedPlayers(slug);

    await modules.automation.checkPhaseTransitions(fakeDeps({ createEvent: modules.eventService.createEvent }).deps, slug);

    expect([await shardsOf(slug, 'qtest_a'), await shardsOf(slug, 'qtest_b'), await shardsOf(slug, 'qtest_c')]).toEqual([10, 10, 10]);
  });

  it('gives shards once when the phase is processed again', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);
    const { deps } = fakeDeps({ createEvent: modules.eventService.createEvent });

    await modules.automation.checkPhaseTransitions(deps, slug);
    await mongoose.connection.db!.collection('leaguePhaseTransitions').updateOne({ leagueSlug: slug, fromPhase: 1 }, { $set: { status: 'RUNNING', 'steps.0.status': 'PENDING', leaseUntil: null } });
    await modules.automation.checkPhaseTransitions(deps, slug);

    expect(await shardsOf(slug, 'qtest_a')).toBe(22);
    expect(await mongoose.connection.db!.collection('events').countDocuments({ 'metadata.idempotency-key': { $regex: `^allocate-shards:${slug}:` } })).toBe(3);
  });

  it('leaves the allocation of a player in a dungeon until they have left it', async () => {
    const slug = await createLeague(['allocate-shards', 'notify-players']);
    await seedPlayers(slug);
    const inDungeon = new Set(['qtest_b']);
    const { deps, created } = fakeDeps({ isInDungeon: async (player: string) => inDungeon.has(player) });

    await modules.automation.checkPhaseTransitions(deps, slug);
    const waiting = await transitionOf(slug, 1);
    expect([created.sort(), waiting?.['status'], waiting?.['steps'][0]['attempts']]).toEqual([['qtest_a', 'qtest_c'], 'RUNNING', 0]);

    inDungeon.clear();
    await modules.automation.checkPhaseTransitions(deps, slug);
    expect([created.sort(), (await transitionOf(slug, 1))?.['status']]).toEqual([['qtest_a', 'qtest_b', 'qtest_c'], 'DONE']);
  });

  it('tells staff once that a player in a dungeon waits for their shards, and when they get them', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);
    const inDungeon = new Set(['qtest_b']);
    const { deps, ops } = fakeDeps({ isInDungeon: async (player: string) => inDungeon.has(player) });

    await modules.automation.checkPhaseTransitions(deps, slug);
    await modules.automation.checkPhaseTransitions(deps, slug);
    inDungeon.clear();
    await modules.automation.checkPhaseTransitions(deps, slug);

    expect(ops.filter((m) => m.includes('qtest_b'))).toEqual([
      `[${slug}] qtest_b is in a dungeon, their +9 shards will be allocated once their run ends`,
      `[${slug}] qtest_b: +9 shards after leaving their dungeon (PEV 400, had 10)`,
    ]);
  });

  it('counts players in transit to a dungeon, in a dungeon or spectating as in a dungeon', async () => {
    const db = mongoose.connection.db!;
    const states = { qtest_transit: 'in-transit-to-dungeon', qtest_dungeon: 'in-dungeon', qtest_spectator: 'spectating', qtest_lobby: 'in-lobby' };
    await db.collection('players').insertMany(Object.entries(states).map(([playerName, state]) => ({ playerName, state, server: 'd001' })));

    const results = await Promise.all(Object.keys(states).map((player) => modules.allocation.isPlayerInDungeon(player)));

    expect(results).toEqual([true, true, true, false]);
  });

  it('tells players a phase has ended and when the next one opens', async () => {
    const slug = await createLeague([]);
    const { deps, broadcasts } = fakeDeps({ now: () => new Date('2020-01-01T00:05:01Z') });
    await mongoose.connection.db!.collection('leagues').updateOne({ slug }, { $set: { 'phases.1.start': '2020-01-01T01:05:00Z' } });

    await modules.automation.checkPhaseTransitions(deps, slug);

    expect(broadcasts).toEqual([`[${slug}] Phase 1 has ended. Queueing is closed until phase 2 starts in 1 hour`]);
  });

  it('tells only the members of an invite-only league that a phase has ended', async () => {
    const slug = await createLeague([], { joinPolicy: 'invite-only', members: ['qtest_member'] });
    const { deps, broadcasts, told } = fakeDeps({ now: () => new Date('2020-01-01T00:05:01Z') });
    await mongoose.connection.db!.collection('leagues').updateOne({ slug }, { $set: { 'phases.1.start': '2020-01-01T01:05:00Z' } });

    await modules.automation.checkPhaseTransitions(deps, slug);

    expect([broadcasts, told]).toEqual([[], [`qtest_member: [${slug}] Phase 1 has ended. Queueing is closed until phase 2 starts in 1 hour`]]);
  });

  it('announces on Discord once that a phase has ended and the next one has started', async () => {
    const slug = await createLeague([]);
    const first = fakeDeps({ workerId: 'worker-1' });
    const second = fakeDeps({ workerId: 'worker-2' });

    await Promise.all([modules.automation.checkPhaseTransitions(first.deps, slug), modules.automation.checkPhaseTransitions(second.deps, slug)]);

    expect([...first.announced, ...second.announced].sort()).toEqual([`${slug}: Phase 1 has ended`, `${slug}: Phase 2 has started`]);
  });

  it('opens the first phase of a league that has no phase state yet, and tells players once', async () => {
    const slug = await createLeague([]);
    await mongoose.connection.db!.collection('leaguePhaseStates').deleteMany({ leagueSlug: slug });
    const { deps, broadcasts } = fakeDeps({ now: () => new Date('2020-01-01T00:01:00Z') });

    await modules.automation.checkPhaseTransitions(deps, slug);
    await modules.automation.checkPhaseTransitions(deps, slug);

    expect([await stateOf(slug, 1), broadcasts]).toEqual(['ACTIVE', [`[${slug}] Phase 1 has started and ends in 4 minutes`]]);
  });

  it('tells each player the shards they got', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);
    const { deps, told } = fakeDeps();

    await modules.automation.checkPhaseTransitions(deps, slug);

    expect(told.sort()).toEqual([
      `qtest_a: You got +17 shards for phase 2 of ${slug}`,
      `qtest_b: You got +9 shards for phase 2 of ${slug}`,
      `qtest_c: You got +19 shards for phase 2 of ${slug}`,
    ]);
  });

  it('serves the phases of the league the settings name as primary', async () => {
    const slug = await createLeague([]);
    const settings = mongoose.connection.db!.collection('settings');
    await settings.deleteMany({ slug: 'server' });
    await settings.insertOne({ slug: 'server', defaultRunMode: slug, primaryLeague: slug });

    const phases = await modules.phases.getPrimaryLeaguePhases();
    await settings.deleteMany({ slug: 'server' });

    expect([phases?.leagueSlug, phases?.phases.length]).toEqual([slug, 3]);
  });

  it('reports no active phase in the break before the next phase opens', async () => {
    const slug = await createLeague([]);
    await mongoose.connection.db!.collection('leagues').updateOne({ slug }, { $set: { 'phases.1.start': '2098-01-01T00:00:00Z' } });
    await mongoose.connection.db!.collection('leaguePhaseStates').insertOne({ leagueSlug: slug, phase: 2, state: 'ACTIVE' });
    const league = await modules.leagueModel.findOne({ slug }).exec();

    expect((await modules.phases.getLeaguePhases(league!)).activePhase).toBeNull();
  });

  it('retries only the players whose allocation failed, with the plan it stored', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);
    let failB = true;
    const calls: string[] = [];
    const { deps, clock } = fakeDeps({
      createEvent: (async (event: { player: string }) => {
        calls.push(event.player);
        if (event.player === 'qtest_b' && failB) {
          throw new Error('boom');
        }
        return {};
      }) as never,
    });

    await modules.automation.checkPhaseTransitions(deps, slug);
    expect((await transitionOf(slug, 1))?.['steps'][0]['status']).toBe('PENDING');
    // The scores a second plan would read have changed, the stored plan must still be used
    await mongoose.connection.db!.collection('scores').updateOne({ slug, player: 'qtest_a', key: 'do2.inventory.shards' }, { $set: { value: 22 } });
    failB = false;
    clock.now = new Date(clock.now.getTime() + 60_000);
    await modules.automation.checkPhaseTransitions(deps, slug);

    expect(calls.sort()).toEqual(['qtest_a', 'qtest_b', 'qtest_b', 'qtest_c']);
    expect((await transitionOf(slug, 1))?.['status']).toBe('DONE');
    const rowB = await mongoose.connection.db!.collection('leaguePhaseAllocations').findOne({ leagueSlug: slug, player: 'qtest_b' });
    expect([rowB?.['shards'], rowB?.['status']]).toEqual([9, 'APPLIED']);
  });

  it('checks the events before it applies an allocation that was being applied', async () => {
    const slug = await createLeague(['allocate-shards']);
    await seedPlayers(slug);
    const checked: string[] = [];
    const first = fakeDeps();
    await modules.automation.checkPhaseTransitions(first.deps, slug);
    await mongoose.connection.db!.collection('leaguePhaseAllocations').updateMany({ leagueSlug: slug }, { $set: { status: 'APPLYING' } });
    await mongoose.connection.db!.collection('leaguePhaseTransitions').updateOne({ leagueSlug: slug, fromPhase: 1 }, { $set: { status: 'RUNNING', 'steps.0.status': 'PENDING', leaseUntil: null } });

    const second = fakeDeps({
      hasProcessedEvent: async (_name: string, key: string) => {
        checked.push(key);
        return key.endsWith(':qtest_a');
      },
    });
    await modules.automation.checkPhaseTransitions(second.deps, slug);

    expect(checked.length).toBe(3);
    expect(second.created.sort()).toEqual(['qtest_b', 'qtest_c']);
  });

  it('keeps another runner out while a lease is held and fences the runner that lost it', async () => {
    const slug = await createLeague(['compute-stats']);
    await modules.automation.checkPhaseTransitions(fakeDeps({ workerId: 'worker-1', leaseMs: 60_000 }).deps, slug);
    await mongoose.connection.db!.collection('leaguePhaseTransitions').updateOne({ leagueSlug: slug }, { $set: { status: 'RUNNING', 'steps.0.status': 'PENDING', leaseOwner: 'worker-1', leaseUntil: new Date(Date.now() + 60_000) } });
    const transition = (await modules.transitionModel.findOne({ leagueSlug: slug }))!;

    expect(await modules.record.acquireLease(transition._id, 'worker-2', new Date(), 60_000)).toBeNull();
    expect(await modules.record.acquireLease(transition._id, 'worker-2', new Date(Date.now() + 120_000), 60_000)).not.toBeNull();
    await expect(modules.record.markStepDone(transition, 'worker-1', 'compute-stats')).rejects.toThrow('Lost the lease');
  });

  it('stops the league at a step that ran out of attempts and continues after a retry', async () => {
    const slug = await createLeague(['allocate-shards', 'notify-players']);
    await mongoose.connection.db!.collection('leagues').updateOne({ slug }, { $set: { items: {} } });
    const { deps, clock, ops, broadcasts } = fakeDeps();

    for (let attempt = 0; attempt < 6; attempt++) {
      await modules.automation.checkPhaseTransitions(deps, slug);
      clock.now = new Date(clock.now.getTime() + 10 * 60_000);
    }

    expect((await transitionOf(slug, 1))?.['status']).toBe('FAILED');
    expect(ops.filter((m) => m.includes('failed at allocate-shards')).length).toBe(1);
    expect(broadcasts.filter((m) => m.includes('standings')).length).toBe(0);

    await mongoose.connection.db!.collection('leagues').updateOne(
      { slug },
      { $set: { items: { shards: { scoreboard: 'do2.inventory.shards' }, embers: { scoreboard: 'do2.lifetime.escaped.embers' } } } }
    );
    await modules.automation.retryPhaseTransitions(slug, deps);

    expect((await transitionOf(slug, 1))?.['status']).toBe('DONE');
  });

  it('adds up concurrent trades to one scoreboard', async () => {
    const slug = await createLeague([]);
    await mongoose.connection.db!.collection('players').insertOne({ playerName: 'qtest_trader', server: 'lobby', state: 'IN_LOBBY', isAllowedToPlayDO2: true });
    const trade = () =>
      modules.eventService.createEvent({
        name: 'trade-requested',
        server: 'lobby',
        player: 'qtest_trader',
        count: 1,
        x: 0,
        y: 0,
        z: 0,
        sourceIP: '127.0.0.1',
        metadata: new Map(
          Object.entries({
            slug,
            'source-scoreboard': '',
            'source-inversion-scoreboard': '',
            'source-count': '0',
            'target-scoreboard': 'do2.inventory.shards',
            'target-count': '1',
          })
        ),
      });

    await Promise.all(Array.from({ length: 25 }, trade));

    expect(await shardsOf(slug, 'qtest_trader')).toBe(25);
  });

  it('keeps league code from creating events without the event service', () => {
    const directory = __dirname;
    const offenders = fs
      .readdirSync(directory)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => /event\.model|\bEvent\.(create|insertMany|updateOne)\b/.test(fs.readFileSync(path.join(directory, file), 'utf8')));

    expect(offenders).toEqual([]);
  });
});

async function loadModules() {
  const [config, automation, allocation, phases, leagueModel, record, eventService, transition] = await Promise.all([
    import('../../config/config'),
    import('./league.phase-automation'),
    import('./league.allocate-shards'),
    import('./league.phases'),
    import('./league.model'),
    import('./league.phase-transition-record'),
    import('../event/event.service'),
    import('./league-phase-transition.model'),
  ]);
  return { config: config.default, automation, allocation, phases, leagueModel: leagueModel.default, record, eventService, transitionModel: transition.default };
}
