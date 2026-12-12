import logger from '../logger/logger';
import { notifyOps } from '../task';
import Config from '../config/config.model';
import DungeonInstance from '../event/instance.model';
import League from '../league/league.model';
import { getDungeonType } from '../league/league.service';
import { MAX_CONCURRENT_FARGATE_DUNGEONS } from '../server';
import {
  allocateFargateDungeonNames,
  countActiveFargateDungeons,
  countUnregisteredWarmLaunches,
  createFargateLaunchTask,
  createFargateTerminateTask,
  fargateDungeonSlots,
  fargateEnvironment,
} from '../server/fargate.service';
import { WarmPoolBurst, WarmPoolDungeon, WarmPoolLease, WarmPoolRequest } from './warm-pool.model';
import { IWarmPoolDungeonDoc, WarmPoolEndReason } from './warm-pool.interfaces';
import { WarmPool, leagueWarmPools, planPool, poolFloor, poolTarget, requestWarmPool, windowsWithBurstReached } from './warm-pool.pools';

const MONGO_DUPLICATE_KEY = 11000;
const SECOND_MS = 1000;
const LEASE_MS = 60 * SECOND_MS;
const FAILED_LAUNCH_RETRY_MS = 60 * SECOND_MS;
// The pool stops the task of a dungeon it gave up on. Until the task is gone the job-scheduler skips a launch
// of the same name, so the name rests
const LOST_NAME_REST_MS = 15 * 60 * SECOND_MS;

// Why a pool launches, tagged on the task: up to a window's burst, or a refill back up to its floor
type WarmLaunchReason = 'warm-pool-burst' | 'warm-pool-refill';

// Every pool that is up at `now`: the phases of the leagues with a warm pool, and the ad-hoc requests
export async function findActiveWarmPools(now: Date = new Date()): Promise<WarmPool[]> {
  const leagues = await League.find({ state: 'active', 'warmPool.0': { $exists: true } }).exec();
  const requests = await WarmPoolRequest.find({ cancelledAt: null, from: { $lte: now }, until: { $gt: now } }).exec();

  return [
    ...leagues.flatMap((league) => leagueWarmPools(league, getDungeonType(league), fargateEnvironment(), now)),
    ...requests.flatMap((request) => requestWarmPool({ ...request.toObject(), id: request.id }, now)),
  ];
}

// The names of the dungeons the idle failsafe must leave alone: the unused dungeons of every pool that is up
export async function getWarmPoolDungeonNames(now: Date = new Date()): Promise<Set<string>> {
  const pools = await findActiveWarmPools(now);
  const dungeons = await WarmPoolDungeon.find({ live: true, poolKey: { $in: pools.map((pool) => pool.key) } }).exec();
  return new Set(dungeons.map((dungeon) => dungeon.dungeonName));
}

// Brings every pool that is up back to its target, launching the dungeons it is short of
export async function reconcileWarmPools(now: Date = new Date()): Promise<void> {
  // The unique indexes are what keep two workers from launching the same dungeon, so they must exist first
  await Promise.all([WarmPoolDungeon.init(), WarmPoolLease.init(), WarmPoolBurst.init()]);

  const pools = await findActiveWarmPools(now);
  await endDungeonsOfPoolsThatAreOver(pools, now);

  for (const pool of pools) {
    if (!(await acquireLease(pool.key, now))) {
      continue;
    }
    try {
      await reconcilePool(pool, now);
    } catch (e: any) {
      logger.error(`[warm-pool] ${pool.label}: ${e?.stack ?? e}`);
    } finally {
      await releaseLease(pool.key, now);
    }
  }
}

// The unused dungeons of a pool that is over are ended by the idle failsafe. Their records end with the pool
async function endDungeonsOfPoolsThatAreOver(activePools: WarmPool[], now: Date): Promise<void> {
  await WarmPoolDungeon.updateMany(
    { live: true, poolKey: { $nin: activePools.map((pool) => pool.key) } },
    { $set: { live: false, endedAt: now, endReason: 'pool-ended' } }
  ).exec();
}

// Only one worker acts on a pool at a time: the reconciler of each worker, and a drain
export async function acquireLease(poolKey: string, now: Date): Promise<boolean> {
  const until = new Date(now.getTime() + LEASE_MS);
  const renewed = await WarmPoolLease.findOneAndUpdate({ poolKey, until: { $lte: now } }, { $set: { until } }).exec();
  if (renewed) {
    return true;
  }
  try {
    await WarmPoolLease.create({ poolKey, until });
    return true;
  } catch (e: any) {
    if (e?.code === MONGO_DUPLICATE_KEY) {
      return false;
    }
    throw e;
  }
}

// When a launch may be tried again, per pool. A launch that fails is not retried every cycle
const retryAfter = new Map<string, number>();

// The windows of the pool that held their burst of unused dungeons already
export async function findBurstsDone(pool: WarmPool): Promise<Set<string>> {
  const done = await WarmPoolBurst.find({ poolKey: pool.key, windowKey: { $in: pool.windows.map((window) => window.key) } }).exec();
  return new Set(done.map((burst) => burst.windowKey));
}

export async function releaseLease(poolKey: string, now: Date): Promise<void> {
  await WarmPoolLease.updateOne({ poolKey }, { $set: { until: now } }).exec();
}

export async function recordBurstsReached(pool: WarmPool, windowKeys: string[], now: Date): Promise<void> {
  for (const windowKey of windowKeys) {
    await WarmPoolBurst.updateOne({ poolKey: pool.key, windowKey }, { $setOnInsert: { reachedAt: now } }, { upsert: true }).exec();
  }
}

async function reconcilePool(pool: WarmPool, now: Date): Promise<void> {
  const dungeons = await WarmPoolDungeon.find({ poolKey: pool.key, live: true }).exec();
  const instances = await DungeonInstance.find({ name: { $in: dungeons.map((dungeon) => dungeon.dungeonName) } })
    .select('name state')
    .lean();
  const instanceStates = new Map<string, string>(instances.map((instance) => [instance.name, instance.state]));

  const burstsDone = await findBurstsDone(pool);
  const target = poolTarget(pool, burstsDone);
  const plan = planPool(
    target,
    dungeons.map((dungeon) => ({ id: dungeon.id, dungeonName: dungeon.dungeonName, launchedAt: dungeon.launchedAt, registeredAt: dungeon.registeredAt })),
    instanceStates,
    now
  );
  await recordPlan(pool, dungeons, plan, now);

  // Dungeons that are still booting are unused too, so a burst that launched is done at the next cycle
  const unused = dungeons.length - plan.taken.length - plan.lost.length;
  await recordBurstsReached(pool, windowsWithBurstReached(pool, burstsDone, unused), now);

  if (plan.launch === 0 || (retryAfter.get(pool.key) ?? 0) > now.getTime() || !(await fargateLaunchesAllowed())) {
    return;
  }

  const capacity = MAX_CONCURRENT_FARGATE_DUNGEONS - (await countActiveFargateDungeons()) - (await countUnregisteredWarmLaunches());
  if (capacity <= 0) {
    logger.warn(`[warm-pool] ${pool.label}: no Fargate capacity for ${plan.launch} dungeon(s)`);
    return;
  }

  const wanted = Math.min(plan.launch, capacity);
  const names = await allocateFargateDungeonNames(wanted, await recentlyLostNames(pool, now));
  if (names.length < wanted) {
    logger.warn(`[warm-pool] ${pool.label}: only ${names.length} of ${wanted} dungeon names are free`);
    await notifyOpsOncePer(`names/${pool.key}`, now, `Warm pool ${pool.label}: only ${names.length} of ${wanted} dungeon names are free, ${fargateDungeonSlots()} are routed`);
  }

  const reason: WarmLaunchReason = target > poolFloor(pool) ? 'warm-pool-burst' : 'warm-pool-refill';
  const launched = await launchDungeons(pool, names, reason, now);
  if (launched.length > 0) {
    await notifyOps(
      `Warming ${launched.length} dungeons for ${pool.label} until ${pool.endsAt.toISOString()} (target ${target}): ${launched.join(', ')}`
    );
  }
}

// When each repeated ops message was last sent, so a condition that lasts is not reported every cycle
const lastNotified = new Map<string, number>();
const REPEAT_NOTIFY_MS = 10 * 60 * SECOND_MS;

async function notifyOpsOncePer(key: string, now: Date, message: string): Promise<void> {
  if (now.getTime() - (lastNotified.get(key) ?? 0) < REPEAT_NOTIFY_MS) {
    return;
  }
  lastNotified.set(key, now.getTime());
  await notifyOps(message);
}

async function fargateLaunchesAllowed(): Promise<boolean> {
  const disabled = await Config.findOne({ entity: 'global', key: 'enable-fargate-launches' }).exec();
  return disabled?.value !== 'false';
}

async function recentlyLostNames(pool: WarmPool, now: Date): Promise<string[]> {
  const lost = await WarmPoolDungeon.find({
    poolKey: pool.key,
    endReason: { $in: ['lost', 'gone', 'drained'] },
    endedAt: { $gte: new Date(now.getTime() - LOST_NAME_REST_MS) },
  }).exec();
  return lost.map((dungeon) => dungeon.dungeonName);
}

// Records the dungeon first seen, taken and gone. Matches on the record still being live, so a repeat does nothing
async function recordPlan(pool: WarmPool, dungeons: IWarmPoolDungeonDoc[], plan: ReturnType<typeof planPool>, now: Date): Promise<void> {
  const end = (id: string, endReason: WarmPoolEndReason) =>
    WarmPoolDungeon.updateOne({ _id: id, live: true }, { $set: { live: false, endedAt: now, endReason } }).exec();

  await WarmPoolDungeon.updateMany({ _id: { $in: plan.registered }, registeredAt: null }, { $set: { registeredAt: now } }).exec();
  for (const id of plan.taken) {
    await end(id, 'taken');
  }
  for (const { id, neverRegistered } of plan.lost) {
    const name = dungeons.find((dungeon) => dungeon.id === id)?.dungeonName;
    const ended = await end(id, neverRegistered ? 'lost' : 'gone');
    if (!name || ended.modifiedCount === 0) {
      continue;
    }
    // Its task can still be running: a dungeon whose endpoint is wrong heartbeats but can not be reached. Left
    // running it registers again, and the job-scheduler never takes a task the backend knows for an orphan
    await createFargateTerminateTask(name);
    const reason = neverRegistered ? 'never came up' : 'is gone';
    await notifyOps(`Warm pool ${pool.label}: ${name} ${reason}, stopping its task and replacing it`);
  }
}

// Launches a dungeon per name and returns the names that launched. Stops at the first launch that fails
async function launchDungeons(pool: WarmPool, names: string[], reason: WarmLaunchReason, now: Date): Promise<string[]> {
  const launched: string[] = [];

  for (const dungeonName of names) {
    try {
      if (await launchDungeon(pool, dungeonName, reason, now)) {
        launched.push(dungeonName);
      }
    } catch (e: any) {
      logger.error(`[warm-pool] Could not launch ${dungeonName} for ${pool.label}: ${e?.stack ?? e}`);
      if (!retryAfter.has(pool.key)) {
        await notifyOps(`Warm pool ${pool.label} could not launch ${dungeonName}, retrying: ${e?.message ?? e}`);
      }
      retryAfter.set(pool.key, now.getTime() + FAILED_LAUNCH_RETRY_MS);
      return launched;
    }
  }

  retryAfter.delete(pool.key);
  return launched;
}

// Records the dungeon, which is what keeps two workers from launching its name twice, then schedules the launch.
// Returns false when another worker took the name. Throws when the launch can not be scheduled
async function launchDungeon(pool: WarmPool, dungeonName: string, reason: WarmLaunchReason, now: Date): Promise<boolean> {
  if (!pool.launch.dungeonType) {
    throw new Error('there is no world to launch for');
  }

  let record;
  try {
    record = await WarmPoolDungeon.create({ poolKey: pool.key, dungeonName, launchedAt: now });
  } catch (e: any) {
    if (e?.code === MONGO_DUPLICATE_KEY) {
      return false;
    }
    throw e;
  }

  try {
    await createFargateLaunchTask({
      dungeonName,
      dungeonType: pool.launch.dungeonType,
      ...(pool.launch.leagueSlug && { leagueSlug: pool.launch.leagueSlug }),
      ...(pool.launch.worldSlug && { worldSlug: pool.launch.worldSlug }),
      // Informational: it is the end of the pool when the dungeon launched, the pool decides it from then on
      tags: ['warm-pool=true', `keep-until=${pool.endsAt.toISOString()}`, `launch-source=${pool.key}`, `launch-reason=${reason}`],
    });
  } catch (e) {
    await WarmPoolDungeon.deleteOne({ _id: record._id }).exec();
    throw e;
  }

  return true;
}
