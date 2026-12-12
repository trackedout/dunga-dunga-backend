// Needs a MongoDB you can write to: NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/server
// NODE_ENV=test appends -test to the database name and the tests refuse any other name. Skipped without MONGODB_URL
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';

const hasDatabase = Boolean(process.env['MONGODB_URL']) && process.env['NODE_ENV'] === 'test';
const describeWithDatabase = hasDatabase ? describe : describe.skip;

describeWithDatabase('server address', () => {
  let service: typeof import('./server-address.service');

  beforeAll(async () => {
    const config = (await import('../../config/config')).default;
    service = await import('./server-address.service');
    await mongoose.connect(config.mongoose.url);
    const name = mongoose.connection.db?.databaseName ?? '';
    if (!name.endsWith('-test')) {
      throw new Error(`Refusing to run on database "${name}", its name must end with -test`);
    }
  });

  afterAll(async () => {
    await mongoose.connection.db?.collection('serverAddresses').deleteMany({});
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await mongoose.connection.db?.collection('serverAddresses').deleteMany({});
  });

  it('reaches an ECS dungeon at the address its launch reported', async () => {
    await service.recordServerAddress('d700', '172.31.27.245');
    expect(await service.connectHostOf({ name: 'd700', ip: 'd700-ecs' })).toBe('172.31.27.245');
  });

  it('reaches an ECS dungeon at the address of its latest launch', async () => {
    await service.recordServerAddress('d700', '172.31.27.245');
    await service.recordServerAddress('d700', '172.31.20.123');
    expect(await service.connectHostOf({ name: 'd700', ip: 'd700-ecs' })).toBe('172.31.20.123');
  });

  it('reaches an ECS dungeon through its endpoint until an address is reported', async () => {
    expect(await service.connectHostOf({ name: 'd700', ip: 'd700-ecs' })).toBe('d700-ecs');
  });

  it('reaches a k8s dungeon at its instance ip', async () => {
    await service.recordServerAddress('d800', '172.31.27.245');
    expect(await service.connectHostOf({ name: 'd800', ip: '10.42.1.45' })).toBe('10.42.1.45');
  });

  describe('routes', () => {
    const db = () => mongoose.connection.db!;
    const instance = (name: string, state = 'available') => ({ name, ip: `${name}-ecs`, state, claimFilters: {} });
    const sandbox = (slot: string, state: string, privateIp: string) => ({ leagueSlug: `qtest-${slot}`, slot, state, privateIp });

    beforeEach(async () => {
      await db().collection('instances').deleteMany({ name: { $regex: /^d7/ } });
      await db().collection('leagueSandboxInstances').deleteMany({ leagueSlug: { $regex: /^qtest-/ } });
    });

    afterAll(async () => {
      await db().collection('instances').deleteMany({ name: { $regex: /^d7/ } });
      await db().collection('leagueSandboxInstances').deleteMany({ leagueSlug: { $regex: /^qtest-/ } });
    });

    it('routes a registered dungeon to its reported address', async () => {
      await db().collection('instances').insertOne(instance('d700'));
      await service.recordServerAddress('d700', '172.31.27.245');
      expect(await service.getServerRoutes()).toEqual([{ name: 'd700', host: '172.31.27.245', port: 25565 }]);
    });

    it('does not route a dungeon that has not registered', async () => {
      await service.recordServerAddress('d700', '172.31.27.245');
      expect(await service.getServerRoutes()).toEqual([]);
    });

    it('does not route a dungeon that fails its health checks', async () => {
      await db().collection('instances').insertOne(instance('d700', 'unreachable'));
      await service.recordServerAddress('d700', '172.31.27.245');
      expect(await service.getServerRoutes()).toEqual([]);
    });

    it('does not route a dungeon without a reported address', async () => {
      await db().collection('instances').insertOne(instance('d700'));
      expect(await service.getServerRoutes()).toEqual([]);
    });

    it('routes a running sandbox to its IP', async () => {
      await db().collection('leagueSandboxInstances').insertOne(sandbox('s400', 'RUNNING', '172.31.9.9'));
      expect(await service.getServerRoutes()).toEqual([{ name: 's400', host: '172.31.9.9', port: 25565 }]);
    });

    it('does not route a stopped sandbox', async () => {
      await db().collection('leagueSandboxInstances').insertOne(sandbox('s400', 'STOPPED', '172.31.9.9'));
      expect(await service.getServerRoutes()).toEqual([]);
    });

    it('does not route a launching sandbox without an IP', async () => {
      await db().collection('leagueSandboxInstances').insertOne(sandbox('s400', 'LAUNCHING', ''));
      expect(await service.getServerRoutes()).toEqual([]);
    });
  });
});
