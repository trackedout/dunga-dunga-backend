import { describe, expect, it } from '@jest/globals';
import { recordAddress } from './server-address.validation';

const paramsError = (name: string) => recordAddress.params.validate({ name }).error;
const bodyError = (address: unknown) => recordAddress.body.validate({ address }).error;

describe('recordAddress validation', () => {
  it('accepts a Fargate dungeon', () => {
    expect(paramsError('d700')).toBeUndefined();
  });

  it('accepts a sandbox slot', () => {
    expect(paramsError('s400')).toBeUndefined();
  });

  it('rejects a k8s dungeon', () => {
    expect(paramsError('d800')).toBeDefined();
  });

  it('rejects the lobby', () => {
    expect(paramsError('lobby')).toBeDefined();
  });

  it('accepts an IPv4 address', () => {
    expect(bodyError('172.31.27.245')).toBeUndefined();
  });

  it('rejects a hostname', () => {
    expect(bodyError('d700-ecs')).toBeDefined();
  });

  it('rejects a range', () => {
    expect(bodyError('172.31.0.0/16')).toBeDefined();
  });
});
