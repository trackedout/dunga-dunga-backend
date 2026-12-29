// Needs a MongoDB you can write to: NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/league/league.run-scores
// NODE_ENV=test appends -test to the database name and the tests refuse any other name. Skipped without MONGODB_URL
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';

const hasDatabase = Boolean(process.env['MONGODB_URL']) && process.env['NODE_ENV'] === 'test';
const describeWithDatabase = hasDatabase ? describe : describe.skip;

describeWithDatabase('scores of a run whose scores were reset', () => {
  let runScores: typeof import('./league.run-scores');
  let scoreService: typeof import('../score/score.service');
  const db = () => mongoose.connection.db!;
  const collections = ['claims', 'scores', 'events'];

  const claim = (runId: string) => ({
    player: 'ArghosMC',
    type: 'dungeon',
    state: 'in-use',
    claimant: 'd703',
    metadata: { 'run-id': runId, slug: 'do2-s3-hardcore' },
  });

  const upload = (runId: string) => [
    { player: 'ArghosMC', slug: 'do2-s3-hardcore', key: 'do2.lifetime.escaped.crowns', value: 24, metadata: new Map([['run-id', runId]]) },
  ];

  const storedCrowns = async () => (await db().collection('scores').findOne({ key: 'do2.lifetime.escaped.crowns' }))?.['value'];

  beforeAll(async () => {
    const config = (await import('../../config/config')).default;
    runScores = await import('./league.run-scores');
    scoreService = await import('../score/score.service');
    await mongoose.connect(config.mongoose.url);
    const name = mongoose.connection.db?.databaseName ?? '';
    if (!name.endsWith('-test')) {
      throw new Error(`Refusing to run on database "${name}", its name must end with -test`);
    }
  });

  afterAll(async () => {
    await Promise.all(collections.map((name) => db().collection(name).deleteMany({})));
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await Promise.all(collections.map((name) => db().collection(name).deleteMany({})));
    await db()
      .collection('claims')
      .insertMany([claim('lost-run'), claim('won-run')]);
    await db()
      .collection('scores')
      .insertOne({ player: 'ArghosMC', slug: 'do2-s3-hardcore', key: 'do2.lifetime.escaped.crowns', value: 0 });
  });

  it('ignores an upload of the run after its scores were reset', async () => {
    await runScores.markRunScoresReset('lost-run');
    await scoreService.createScores(upload('lost-run'));
    expect(await storedCrowns()).toBe(0);
  });

  it('stores an upload of a run whose scores were not reset', async () => {
    await runScores.markRunScoresReset('lost-run');
    await scoreService.createScores(upload('won-run'));
    expect(await storedCrowns()).toBe(24);
  });
});
