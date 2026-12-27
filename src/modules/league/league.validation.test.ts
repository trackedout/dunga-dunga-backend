import { describe, expect, it } from '@jest/globals';
import { upsertLeague } from './league.validation';

const league = {
  slug: 'qtest',
  displayName: 'Test',
  owner: 'qtest',
  display: { runTypeId: 2, colour: 0, material: 'STONE' },
  items: {},
  deck: { defaultCards: [] },
  world: 'qtest-world',
};

const window = { start: '2026-12-12T16:50:00Z', end: '2026-12-12T18:00:00Z', burst: 10, minSustain: 6 };
const errorFor = (warmPool: unknown) => upsertLeague.body.validate({ ...league, warmPool }).error?.message;

describe('upsertLeague warm pool', () => {
  it('accepts a league without a warm pool', () => {
    expect(upsertLeague.body.validate(league).error).toBeUndefined();
  });

  it('accepts a window', () => {
    expect(errorFor([window])).toBeUndefined();
  });

  it('accepts windows that follow each other', () => {
    expect(errorFor([window, { ...window, start: '2026-12-12T18:00:00Z', end: '2026-12-12T19:00:00Z', burst: 0 }])).toBeUndefined();
  });

  it('accepts no windows', () => {
    expect(errorFor([])).toBeUndefined();
  });

  it('keeps the times as they are written', () => {
    expect(upsertLeague.body.validate({ ...league, warmPool: [window] }).value.warmPool[0].start).toBe('2026-12-12T16:50:00Z');
  });

  it('rejects a burst above the concurrency limit', () => {
    expect(errorFor([{ ...window, burst: 21 }])).toContain('"warmPool[0].burst" must be less than or equal to 20');
  });

  it('rejects a floor above the concurrency limit', () => {
    expect(errorFor([{ ...window, minSustain: 21 }])).toContain('"warmPool[0].minSustain" must be less than or equal to 20');
  });

  it('rejects a negative floor', () => {
    expect(errorFor([{ ...window, minSustain: -1 }])).toContain('"warmPool[0].minSustain" must be greater than or equal to 0');
  });

  it('rejects a fractional burst', () => {
    expect(errorFor([{ ...window, burst: 2.5 }])).toContain('"warmPool[0].burst" must be an integer');
  });

  it('rejects a window without a floor', () => {
    expect(errorFor([{ start: window.start, end: window.end, burst: 10 }])).toContain('"warmPool[0].minSustain" is required');
  });

  it('rejects a window that ends before it starts', () => {
    expect(errorFor([{ ...window, end: '2026-12-12T16:00:00Z' }])).toContain('"warmPool[0].end" must be greater than');
  });

  it('rejects a time that is not ISO', () => {
    expect(errorFor([{ ...window, start: 'tomorrow' }])).toContain('"warmPool[0].start" must be in ISO 8601 date format');
  });

  it('rejects two windows that start together', () => {
    expect(errorFor([window, { ...window, burst: 0 }])).toContain('has two windows that start together');
  });

  it('accepts a window for one cluster', () => {
    expect(errorFor([{ ...window, clusters: ['prod'] }])).toBeUndefined();
  });

  it('rejects a window for an unknown cluster', () => {
    expect(errorFor([{ ...window, clusters: ['ash'] }])).toContain('"warmPool[0].clusters[0]" must be one of [dev, prod]');
  });

  it('rejects a window for no cluster', () => {
    expect(errorFor([{ ...window, clusters: [] }])).toContain('"warmPool[0].clusters" must contain at least 1 items');
  });

  it('rejects an unknown window field', () => {
    expect(errorFor([{ ...window, bursts: 1 }])).toContain('"warmPool[0].bursts" is not allowed');
  });
});

describe('upsertLeague members collection', () => {
  const errorForCollection = (membersFromCollection: string) => upsertLeague.body.validate({ ...league, membersFromCollection }).error?.message;

  it('accepts a player list', () => {
    expect(errorForCollection('s3ProDivisionPlayers')).toBeUndefined();
  });

  it('rejects the players collection of the API', () => {
    expect(errorForCollection('players')).toContain('"membersFromCollection" with value "players" fails to match');
  });
});

describe('upsertLeague initRunWithScores', () => {
  const errorForScores = (initRunWithScores: unknown) => upsertLeague.body.validate({ ...league, initRunWithScores }).error?.message;

  it('accepts a named holder with dotted objectives', () => {
    expect(errorForScores({ $dungeon: { 'do2.config.ec.level1Zones': 0 } })).toBeUndefined();
  });

  it('rejects a holder that is not a named one', () => {
    expect(errorForScores({ VioletMaze: { 'do2.config.ec.level1Zones': 0 } })).toContain('is not allowed');
  });

  it('rejects a fractional value', () => {
    expect(errorForScores({ $dungeon: { 'do2.config.ec.level1Zones': 0.5 } })).toContain('must be an integer');
  });
});

describe('upsertLeague initRunWithCommands', () => {
  const errorForCommands = (initRunWithCommands: unknown) => upsertLeague.body.validate({ ...league, initRunWithCommands }).error?.message;

  it('accepts console commands', () => {
    expect(errorForCommands(['function do2:entity_controller/config_interface/swap_to/l1', 'time set 6000'])).toBeUndefined();
  });

  it('rejects a command with a leading slash', () => {
    expect(errorForCommands(['/time set 6000'])).toContain('fails to match');
  });

  it('rejects a command over two lines', () => {
    expect(errorForCommands(['time set 6000\nop VioletMaze'])).toContain('fails to match');
  });

  it('rejects an empty command', () => {
    expect(errorForCommands([''])).toContain('is not allowed to be empty');
  });
});
