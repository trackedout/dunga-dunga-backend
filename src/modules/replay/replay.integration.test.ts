// Needs a MongoDB you can write to: NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/replay
// NODE_ENV=test appends -test to the database name and the tests refuse any other name. Skipped without MONGODB_URL
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';

const hasDatabase = Boolean(process.env['MONGODB_URL']) && process.env['NODE_ENV'] === 'test';
const describeWithDatabase = hasDatabase ? describe : describe.skip;

describeWithDatabase('replays', () => {
  let service: typeof import('./replay.service');
  const db = () => mongoose.connection.db!;
  const startedAt = new Date('2026-12-12T17:05:00Z');

  const secondsAfterStart = (seconds: number) => new Date(startedAt.getTime() + seconds * 1000);

  const claim = (runId: string) => ({
    player: 'leader',
    type: 'dungeon',
    state: 'in-use',
    claimant: 'd700',
    metadata: { 'run-id': runId, slug: 'do2-s3-comp' },
  });

  const event = (runId: string, at: Date, server = 'd700', player = 'leader') => ({
    name: 'player-seen',
    server,
    player,
    count: 1,
    x: 0,
    y: 0,
    z: 0,
    metadata: { 'run-id': runId },
    createdAt: at,
    updatedAt: at,
  });

  const replay = (key: string, player = 'leader') => ({
    server: 'd700',
    player,
    bucket: 'tracked-out-backups-dev',
    key,
    bytes: 2048,
    startedAt,
    durationMs: 60000,
    world: 'do2-s3',
  });

  beforeAll(async () => {
    const config = (await import('../../config/config')).default;
    service = await import('./replay.service');
    await mongoose.connect(config.mongoose.url);
    const name = mongoose.connection.db?.databaseName ?? '';
    if (!name.endsWith('-test')) {
      throw new Error(`Refusing to run on database "${name}", its name must end with -test`);
    }
  });

  afterAll(async () => {
    await Promise.all(['replays', 'claims', 'events'].map((name) => db().collection(name).deleteMany({})));
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await Promise.all(['replays', 'claims', 'events'].map((name) => db().collection(name).deleteMany({})));
  });

  it('links a recording to the run its player played on the server', async () => {
    await db()
      .collection('events')
      .insertOne(event('this-run', secondsAfterStart(30)));
    const recorded = await service.recordReplay(replay('replays/do2-s3/a.mcpr'));
    expect(recorded?.runId).toBe('this-run');
  });

  it('links a recording to the latest run of its time, the claim of a run replaces the run ID of the boot', async () => {
    await db()
      .collection('events')
      .insertMany([event('boot-run', secondsAfterStart(1)), event('claim-run', secondsAfterStart(20))]);
    const recorded = await service.recordReplay(replay('replays/do2-s3/a.mcpr'));
    expect(recorded?.runId).toBe('claim-run');
  });

  it('does not link a recording to a run from after it ended', async () => {
    await db()
      .collection('events')
      .insertOne(event('next-run', secondsAfterStart(120)));
    const recorded = await service.recordReplay(replay('replays/do2-s3/a.mcpr'));
    expect(recorded?.runId).toBeUndefined();
  });

  it('does not link a recording to a run of another server', async () => {
    await db()
      .collection('events')
      .insertOne(event('other-run', secondsAfterStart(30), 'd701'));
    const recorded = await service.recordReplay(replay('replays/do2-s3/a.mcpr'));
    expect(recorded?.runId).toBeUndefined();
  });

  it('links a recording to the league of the claim of its run', async () => {
    await db()
      .collection('events')
      .insertOne(event('this-run', secondsAfterStart(30)));
    await db().collection('claims').insertOne(claim('this-run'));
    const recorded = await service.recordReplay(replay('replays/do2-s3/a.mcpr'));
    expect(recorded?.league).toBe('do2-s3-comp');
  });

  it('lists the recordings of a run', async () => {
    await db()
      .collection('events')
      .insertMany([event('this-run', secondsAfterStart(30), 'd700', 'member'), event('other-run', secondsAfterStart(30), 'd701', 'other')]);
    await service.recordReplay({ ...replay('replays/do2-s3/a.mcpr', 'member') });
    await service.recordReplay({ ...replay('replays/do2-s3/b.mcpr', 'other'), server: 'd701' });
    expect((await service.listReplays({ runId: 'this-run' })).map((r) => r.key)).toEqual(['replays/do2-s3/a.mcpr']);
  });

  it('keeps one record of a key uploaded again', async () => {
    await service.recordReplay(replay('replays/do2-s3/a.mcpr'));
    await service.recordReplay({ ...replay('replays/do2-s3/a.mcpr'), bytes: 4096 });
    expect(await db().collection('replays').countDocuments({ key: 'replays/do2-s3/a.mcpr' })).toBe(1);
  });

  it('lists the recordings of a player', async () => {
    await service.recordReplay(replay('replays/do2-s3/a.mcpr', 'leader'));
    await service.recordReplay(replay('replays/do2-s3/b.mcpr', 'member'));
    expect((await service.listReplays({ player: 'member' })).map((r) => r.key)).toEqual(['replays/do2-s3/b.mcpr']);
  });
});
