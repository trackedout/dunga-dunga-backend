import httpStatus from 'http-status';
import ApiError from '../errors/ApiError';
import DungeonInstance from '../event/instance.model';
import * as worldService from '../world/world.service';
import { WarmPoolDungeon, WarmPoolRequest } from './warm-pool.model';
import { IWarmPoolRequestDoc } from './warm-pool.interfaces';
import { findActiveWarmPools, findBurstsDone } from './warm-pool.reconcile';
import { poolTarget } from './warm-pool.pools';

const MINUTE_MS = 60 * 1000;

export interface NewWarmPoolRequest {
  world: string;
  count: number;
  // Defaults to now
  from?: Date;
  // The request ends this many minutes after it starts, or at `until`
  minutes?: number;
  until?: Date;
  note?: string;
}

// Asks to keep `count` dungeons of a world unused for a while, on top of what the leagues' pools keep
export async function createWarmPoolRequest(request: NewWarmPoolRequest, now: Date = new Date()): Promise<IWarmPoolRequestDoc> {
  if (!(await worldService.getWorldBySlug(request.world))) {
    throw new ApiError(httpStatus.NOT_FOUND, `World '${request.world}' not found`);
  }

  const from = request.from ?? now;
  const until = request.until ?? new Date(from.getTime() + (request.minutes as number) * MINUTE_MS);
  if (until <= from) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'The request must end after it starts');
  }
  if (until <= now) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'The request has already ended');
  }

  return WarmPoolRequest.create({ world: request.world, count: request.count, from, until, note: request.note ?? '' });
}

// The requests that have not ended and have not been cancelled
export const getOpenWarmPoolRequests = (now: Date = new Date()): Promise<IWarmPoolRequestDoc[]> =>
  WarmPoolRequest.find({ cancelledAt: null, until: { $gt: now } }).sort({ from: 1 }).exec();

// The unused dungeons of the request are ended by the idle failsafe, a dungeon a player has taken plays on
export async function cancelWarmPoolRequest(id: string, now: Date = new Date()): Promise<IWarmPoolRequestDoc> {
  const request = await WarmPoolRequest.findOneAndUpdate({ _id: id, cancelledAt: null }, { $set: { cancelledAt: now } }, { new: true }).exec();
  if (!request) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Warm pool request not found or already cancelled');
  }
  return request;
}

// What is running: every pool that is up, with its dungeons, and the requests that are still to come
export async function getWarmPoolStatus(now: Date = new Date()) {
  const pools = await findActiveWarmPools(now);
  const dungeons = await WarmPoolDungeon.find({ live: true, poolKey: { $in: pools.map((pool) => pool.key) } }).exec();
  const instances = await DungeonInstance.find({ name: { $in: dungeons.map((dungeon) => dungeon.dungeonName) } }).select('name state').lean();
  const stateOf = new Map<string, string>(instances.map((instance) => [instance.name, instance.state]));

  const burstsDone = new Map(await Promise.all(pools.map(async (pool) => [pool.key, await findBurstsDone(pool)] as const)));

  return {
    pools: pools.map((pool) => ({
      key: pool.key,
      label: pool.label,
      opensAt: pool.opensAt,
      endsAt: pool.endsAt,
      target: poolTarget(pool, burstsDone.get(pool.key)!),
      dungeons: dungeons
        .filter((dungeon) => dungeon.poolKey === pool.key)
        .map((dungeon) => ({ name: dungeon.dungeonName, state: stateOf.get(dungeon.dungeonName) ?? 'booting', launchedAt: dungeon.launchedAt })),
    })),
    requests: (await getOpenWarmPoolRequests(now)).map((request) => request.toJSON()),
  };
}
