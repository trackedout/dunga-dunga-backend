import httpStatus from 'http-status';
import ApiError from '../errors/ApiError';
import logger from '../logger/logger';
import { notifyOps } from '../task';
import DungeonInstance from '../event/instance.model';
import { InstanceStates } from '../event/instance.interfaces';
import { createFargateTerminateTask } from '../server/fargate.service';
import { WarmPoolDungeon } from './warm-pool.model';
import { DrainCandidate, IN_PLAYER_HANDS, WarmPool, planDrain, poolFloor } from './warm-pool.pools';
import { acquireLease, findActiveWarmPools, findBurstsDone, recordBurstsReached, releaseLease } from './warm-pool.reconcile';

const LEASE_WAIT_MS = 10 * 1000;
const LEASE_RETRY_MS = 250;

export interface DrainResult {
  pool: string;
  floor: number;
  unused: number;
  // In the order they are stopped, least likely to get a player first
  dungeons: { name: string; state: string }[];
  dryRun: boolean;
}

// Stops the unused dungeons a pool holds above its floor, those least likely to get a player first. The pool's
// open windows count as having held their burst, so it does not launch them again. A dry run only plans
export async function drainWarmPool(poolKey: string, dryRun: boolean, now: Date = new Date()): Promise<DrainResult> {
  const pool = (await findActiveWarmPools(now)).find((candidate) => candidate.key === poolKey);
  if (!pool) {
    throw new ApiError(httpStatus.NOT_FOUND, `No warm pool ${poolKey} is up`);
  }

  if (dryRun) {
    return planResult(pool, await findDrainCandidates(pool), true);
  }

  await waitForLease(pool.key, now);
  try {
    const result = planResult(pool, await findDrainCandidates(pool), false);
    const burstsDone = await findBurstsDone(pool);
    await recordBurstsReached(pool, pool.windows.map((window) => window.key).filter((key) => !burstsDone.has(key)), now);

    const stopped = [];
    for (const dungeon of result.dungeons) {
      if (await stopDungeon(pool, dungeon.name, now)) stopped.push(dungeon);
    }
    if (stopped.length > 0) {
      await notifyOps(`Drained warm pool ${pool.label} to its floor of ${result.floor}: stopping ${stopped.map((d) => d.name).join(', ')}`);
    }
    return { ...result, dungeons: stopped };
  } finally {
    await releaseLease(pool.key, now);
  }
}

const planResult = (pool: WarmPool, candidates: DrainCandidate[], dryRun: boolean): DrainResult => {
  const floor = poolFloor(pool);
  return {
    pool: pool.key,
    floor,
    unused: candidates.length,
    dungeons: planDrain(floor, candidates).map((candidate) => ({ name: candidate.dungeonName, state: candidate.state ?? 'booting' })),
    dryRun,
  };
};

// The live dungeons of the pool that no player holds
async function findDrainCandidates(pool: WarmPool): Promise<DrainCandidate[]> {
  const dungeons = await WarmPoolDungeon.find({ poolKey: pool.key, live: true }).exec();
  const instances = await DungeonInstance.find({ name: { $in: dungeons.map((dungeon) => dungeon.dungeonName) } })
    .select('name state healthySince')
    .lean();
  const instanceOf = new Map(instances.map((instance) => [instance.name, instance]));

  return dungeons
    .map((dungeon) => {
      const instance = instanceOf.get(dungeon.dungeonName);
      return {
        id: dungeon.id,
        dungeonName: dungeon.dungeonName,
        launchedAt: dungeon.launchedAt,
        state: instance?.state,
        healthySince: instance?.healthySince ?? null,
      };
    })
    .filter((candidate) => candidate.state === undefined || !IN_PLAYER_HANDS.includes(candidate.state));
}

// Takes an available dungeon out of the queue's reach first, by the state the queue reserves it from, so one a
// player was just given is kept. Returns false for such a dungeon
async function stopDungeon(pool: WarmPool, dungeonName: string, now: Date): Promise<boolean> {
  const instance = await DungeonInstance.findOne({ name: dungeonName }).exec();
  if (instance) {
    if (IN_PLAYER_HANDS.includes(instance.state)) return false;
    const taken = await DungeonInstance.findOneAndUpdate(
      { _id: instance._id, state: instance.state },
      { $set: { state: InstanceStates.BUILDING } },
      { returnDocument: 'after' }
    ).exec();
    if (!taken) return false;
  }

  await WarmPoolDungeon.updateOne(
    { poolKey: pool.key, dungeonName, live: true },
    { $set: { live: false, endedAt: now, endReason: 'drained' } }
  ).exec();
  await createFargateTerminateTask(dungeonName);
  await DungeonInstance.deleteOne({ name: dungeonName }).exec();
  logger.info(`[warm-pool] ${pool.label}: drained ${dungeonName}`);
  return true;
}

// Waits on the clock it is given, as `now` is the time the pool's lease is read at
async function waitForLease(poolKey: string, now: Date): Promise<void> {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;
  while (!(await acquireLease(poolKey, new Date(now.getTime() + elapsed())))) {
    if (elapsed() > LEASE_WAIT_MS) {
      throw new ApiError(httpStatus.CONFLICT, `Warm pool ${poolKey} is busy, try again`);
    }
    await new Promise((resolve) => setTimeout(resolve, LEASE_RETRY_MS));
  }
}
