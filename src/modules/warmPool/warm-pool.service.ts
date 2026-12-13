import httpStatus from 'http-status';
import ApiError from '../errors/ApiError';
import DungeonInstance from '../event/instance.model';
import { InstanceStates } from '../event/instance.interfaces';
import * as worldService from '../world/world.service';
import { WarmPoolDungeon, WarmPoolRequest } from './warm-pool.model';
import { IWarmPoolRequestDoc } from './warm-pool.interfaces';
import { findActiveWarmPools, findBurstsDone } from './warm-pool.reconcile';
import { IN_PLAYER_HANDS, poolTarget } from './warm-pool.pools';

const MINUTE_MS = 60 * 1000;

// How far back to look for warm dungeons a pool let go of. The idle failsafe stops one within minutes
const STOPPING_LOOKBACK_MS = 30 * MINUTE_MS;

// How far back to list the warm dungeons a player took, so they stay visible after they leave their pool
const TAKEN_LOOKBACK_MS = 60 * MINUTE_MS;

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
  const request = await WarmPoolRequest.findOneAndUpdate({ _id: id, cancelledAt: null }, { $set: { cancelledAt: now } }, { returnDocument: 'after' }).exec();
  if (!request) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Warm pool request not found or already cancelled');
  }
  return request;
}

// What is running: every pool that is up, with its dungeons, the warm dungeons pools let go of that still run,
// the dungeons players took lately, and the requests that are still to come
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
    stopping: await findStoppingDungeons(now),
    taken: await findTakenDungeons(now),
    requests: (await getOpenWarmPoolRequests(now)).map((request) => request.toJSON()),
  };
}

// Warm dungeons whose pool ended, or that were lost or gone, while their instance still runs unused. The idle
// failsafe or a terminate task stops them. A name that is live in a pool again, or that a player took, is not.
// Neither is an unreachable one: a stopped server can register once more while it shuts down, and its
// instance stays for minutes after the task is gone
export async function findStoppingDungeons(now: Date = new Date()) {
  const ended = await WarmPoolDungeon.find({
    live: false,
    endReason: { $in: ['pool-ended', 'lost', 'gone'] },
    endedAt: { $gte: new Date(now.getTime() - STOPPING_LOOKBACK_MS) },
  })
    .sort({ endedAt: -1 })
    .exec();
  const names = [...new Set(ended.map((dungeon) => dungeon.dungeonName))];
  const [liveNames, instances] = await Promise.all([
    WarmPoolDungeon.distinct('dungeonName', { live: true, dungeonName: { $in: names } }).exec(),
    DungeonInstance.find({ name: { $in: names } }).select('name state').lean(),
  ]);
  const stateOf = new Map<string, string>(instances.map((instance) => [instance.name, instance.state]));

  const latestByName = new Map(names.map((name) => [name, ended.find((dungeon) => dungeon.dungeonName === name)!]));
  return [...latestByName.values()]
    .filter((dungeon) => !liveNames.includes(dungeon.dungeonName))
    .filter((dungeon) => {
      const state = stateOf.get(dungeon.dungeonName);
      return state !== undefined && state !== InstanceStates.UNREACHABLE && !IN_PLAYER_HANDS.includes(state);
    })
    .map((dungeon) => ({
      name: dungeon.dungeonName,
      poolKey: dungeon.poolKey,
      endReason: dungeon.endReason,
      endedAt: dungeon.endedAt,
      launchedAt: dungeon.launchedAt,
      state: stateOf.get(dungeon.dungeonName),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Warm dungeons a player took lately, newest first. They left their pool, which launched a replacement
export async function findTakenDungeons(now: Date = new Date()) {
  const taken = await WarmPoolDungeon.find({
    live: false,
    endReason: 'taken',
    endedAt: { $gte: new Date(now.getTime() - TAKEN_LOOKBACK_MS) },
  })
    .sort({ endedAt: -1 })
    .exec();
  const instances = await DungeonInstance.find({ name: { $in: taken.map((dungeon) => dungeon.dungeonName) } })
    .select('name state')
    .lean();
  const stateOf = new Map<string, string>(instances.map((instance) => [instance.name, instance.state]));

  return taken.map((dungeon) => ({
    name: dungeon.dungeonName,
    poolKey: dungeon.poolKey,
    endedAt: dungeon.endedAt,
    launchedAt: dungeon.launchedAt,
    state: stateOf.get(dungeon.dungeonName) ?? 'gone',
  }));
}
