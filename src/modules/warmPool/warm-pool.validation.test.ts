import { describe, expect, it } from '@jest/globals';
import { cancelRequest, createRequest } from './warm-pool.validation';

const errorFor = (body: unknown) => createRequest.body.validate(body).error?.message;

describe('createRequest', () => {
  it('accepts a request for a number of minutes', () => {
    expect(errorFor({ world: 'do2-s3', count: 10, minutes: 120 })).toBeUndefined();
  });

  it('accepts a request that starts later and ends at a time', () => {
    expect(errorFor({ world: 'do2-s3', count: 10, from: '2026-12-12T17:00:00Z', until: '2026-12-12T19:00:00Z', note: 'event' })).toBeUndefined();
  });

  it('rejects a request without a world', () => {
    expect(errorFor({ count: 10, minutes: 120 })).toContain('"world" is required');
  });

  it('rejects a request that does not say how long it lasts', () => {
    expect(errorFor({ world: 'do2-s3', count: 10 })).toContain('must contain at least one of [minutes, until]');
  });

  it('rejects a request that says both how long and until when', () => {
    expect(errorFor({ world: 'do2-s3', count: 10, minutes: 60, until: '2026-12-12T19:00:00Z' })).toContain('contains a conflict between exclusive peers');
  });

  it('rejects more dungeons than the concurrency limit', () => {
    expect(errorFor({ world: 'do2-s3', count: 21, minutes: 60 })).toContain('"count" must be less than or equal to 20');
  });

  it('rejects a request of no dungeons', () => {
    expect(errorFor({ world: 'do2-s3', count: 0, minutes: 60 })).toContain('"count" must be greater than or equal to 1');
  });

  it('rejects a request that lasts more than a day', () => {
    expect(errorFor({ world: 'do2-s3', count: 5, minutes: 1441 })).toContain('"minutes" must be less than or equal to 1440');
  });
});

describe('cancelRequest', () => {
  it('rejects an id that is not an object id', () => {
    expect(cancelRequest.params.validate({ id: 'abc' }).error?.message).toContain('must be a valid mongo id');
  });
});
