// Needs a MongoDB you can write to: NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/server
// NODE_ENV=test appends -test to the database name and the tests refuse any other name. Skipped without MONGODB_URL
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';

const hasDatabase = Boolean(process.env['MONGODB_URL']) && process.env['NODE_ENV'] === 'test';
const describeWithDatabase = hasDatabase ? describe : describe.skip;

describeWithDatabase('terminated fargate dungeons', () => {
  let service: typeof import('./fargate.service');
  const tasks = () => mongoose.connection.db!.collection('tasks');
  const task = (type: string, dungeonName: string, minutesAgo: number) => {
    const createdAt = new Date(Date.now() - minutesAgo * 60 * 1000);
    return { server: 'job-scheduler', type, state: 'SUCCEEDED', arguments: [`${type}-dev`, dungeonName], createdAt, updatedAt: createdAt };
  };

  beforeAll(async () => {
    const config = (await import('../../config/config')).default;
    service = await import('./fargate.service');
    await mongoose.connect(config.mongoose.url);
    const name = mongoose.connection.db?.databaseName ?? '';
    if (!name.endsWith('-test')) {
      throw new Error(`Refusing to run on database "${name}", its name must end with -test`);
    }
  });

  afterAll(async () => {
    await tasks().deleteMany({});
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await tasks().deleteMany({});
  });

  it('holds a dungeon terminated after its launch', async () => {
    await tasks().insertMany([task('launch-ecs-dungeon', 'd700', 10), task('terminate-ecs-dungeon', 'd700', 1)]);
    expect(await service.isTerminatedSinceLaunch('d700')).toBe(true);
  });

  it('releases a dungeon launched again after its termination', async () => {
    await tasks().insertMany([task('terminate-ecs-dungeon', 'd700', 5), task('launch-ecs-dungeon', 'd700', 1)]);
    expect(await service.isTerminatedSinceLaunch('d700')).toBe(false);
  });

  it('releases a dungeon that was never terminated', async () => {
    await tasks().insertOne(task('launch-ecs-dungeon', 'd700', 1));
    expect(await service.isTerminatedSinceLaunch('d700')).toBe(false);
  });

  it('holds a dungeon by the termination of its own name only', async () => {
    await tasks().insertMany([task('launch-ecs-dungeon', 'd700', 10), task('terminate-ecs-dungeon', 'd701', 1)]);
    expect(await service.isTerminatedSinceLaunch('d700')).toBe(false);
  });
});
