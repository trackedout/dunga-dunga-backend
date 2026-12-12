import config from '../../config/config';
import logger from '../logger/logger';
import Config from '../config/config.model';
import DungeonInstance from '../event/instance.model';
import { InstanceStates } from '../event/instance.interfaces';
import Task from '../task/task.model';
import { WarmPoolDungeon } from '../warmPool/warm-pool.model';
import * as worldService from '../world/world.service';
import { getLeagueBySlug, getServerSpec } from '../league/league.service';
import { FARGATE_DUNGEON_NAME_REGEX, FARGATE_DUNGEON_RANGE, isFargateDungeon } from './serverType';

// A launched dungeon registers with the backend about 2 minutes after its launch. The job-scheduler
// stops a task that has not registered 5 minutes after it started
export const FARGATE_REGISTRATION_GRACE_MS = 7 * 60 * 1000;

export const fargateEnvironment = (): 'prod' | 'dev' => (config.env === 'production' ? 'prod' : 'dev');

// Dungeons that count toward the concurrency limit
export const countActiveFargateDungeons = (): Promise<number> =>
  DungeonInstance.countDocuments({
    name: { $regex: FARGATE_DUNGEON_NAME_REGEX },
    state: {
      $in: [
        InstanceStates.AVAILABLE,
        InstanceStates.RESERVED,
        InstanceStates.AWAITING_PLAYER,
        InstanceStates.IN_USE,
        InstanceStates.UNREACHABLE,
      ],
    },
  }).exec();

// Warm pool dungeons that were launched but have not registered yet. They are not instances (so they
// are not in the count above) and their names are not free either
const findUnregisteredWarmDungeons = (now: Date = new Date()) =>
  WarmPoolDungeon.find({
    live: true,
    registeredAt: null,
    launchedAt: { $gte: new Date(now.getTime() - FARGATE_REGISTRATION_GRACE_MS) },
  }).exec();

export const countUnregisteredWarmLaunches = async (): Promise<number> => (await findUnregisteredWarmDungeons()).length;

// How many names of the d700-d799 range the cluster routes: only those have a dXXX-ecs endpoint, a dungeon
// launched under another name runs but can not be reached
export const fargateDungeonSlots = (): number => Math.min(config.fargateDungeonSlots ?? FARGATE_DUNGEON_RANGE.count, FARGATE_DUNGEON_RANGE.count);

// The next free names of the d700-d799 range, in order, apart from the names to avoid. Fewer names than
// asked for when the range is full
export async function allocateFargateDungeonNames(count: number, avoid: string[] = []): Promise<string[]> {
  const existingDungeons = await DungeonInstance.find({ name: { $regex: FARGATE_DUNGEON_NAME_REGEX } })
    .select('name')
    .lean();

  const usedNumbers = new Set(existingDungeons.map((d) => parseInt(d.name.substring(1))));

  // Also check for pending launch tasks to avoid race conditions. A job-scheduler that dies mid-launch
  // leaves its task IN_PROGRESS for good, so one past the grace no longer holds its name
  const pendingLaunches = await Task.find({
    type: 'launch-ecs-dungeon',
    $or: [
      { state: 'SCHEDULED' },
      { state: 'IN_PROGRESS', updatedAt: { $gte: new Date(Date.now() - FARGATE_REGISTRATION_GRACE_MS) } },
    ],
  })
    .select('arguments')
    .lean();

  pendingLaunches.forEach((task) => {
    if (task.arguments && task.arguments.length >= 2) {
      const dungeonName = task.arguments[1];
      if (dungeonName && isFargateDungeon(dungeonName)) {
        usedNumbers.add(parseInt(dungeonName.substring(1)));
      }
    }
  });

  avoid.forEach((name) => usedNumbers.add(parseInt(name.substring(1))));

  // A warm dungeon that is still booting has a finished launch task but no instance yet
  (await findUnregisteredWarmDungeons()).forEach((dungeon) => usedNumbers.add(parseInt(dungeon.dungeonName.substring(1))));

  const { prefix, start } = FARGATE_DUNGEON_RANGE;
  const names: string[] = [];
  for (let i = start; i < start + fargateDungeonSlots() && names.length < count; i++) {
    if (!usedNumbers.has(i)) {
      names.push(`${prefix}${i}`);
    }
  }
  return names;
}

export interface FargateLaunch {
  dungeonName: string;
  // The routing key of the dungeon: the slug of the world it plays
  dungeonType: string;
  // The league whose server spec the dungeon boots from. Without one the dungeon boots from `worldSlug`
  leagueSlug?: string;
  worldSlug?: string;
  // The player the dungeon is launched for, none for a warm dungeon
  playerName?: string;
  // More `key=value` arguments for the launch task, the job-scheduler tags the ECS task with them
  tags?: string[];
}

// Schedules the job-scheduler to launch a Fargate dungeon. Throws when there is no server spec to boot from
export async function createFargateLaunchTask({ dungeonName, dungeonType, leagueSlug, worldSlug, playerName, tags = [] }: FargateLaunch) {
  // Set dungeon-type config so the dungeon knows what type it should be
  await Config.findOneAndUpdate(
    { entity: dungeonName, key: 'dungeon-type' },
    { entity: dungeonName, key: 'dungeon-type', value: dungeonType },
    { upsert: true, returnDocument: 'after' }
  );

  logger.info(`Set dungeon-type config for ${dungeonName} to ${dungeonType}`);

  if (leagueSlug) {
    // The league slug identifies the run's league (several leagues can play one
    // world, e.g. do2-s2-comp and do2-s2-practice). Thread it through so the
    // entrypoint can fetch GET /leagues/<slug>/server-spec
    await Config.findOneAndUpdate(
      { entity: dungeonName, key: 'league-slug' },
      { entity: dungeonName, key: 'league-slug', value: leagueSlug },
      { upsert: true, returnDocument: 'after' }
    );
  } else {
    // The name was used before, and a league it launched for must not leak into this launch
    await Config.deleteOne({ entity: dungeonName, key: 'league-slug' }).exec();
  }

  // Resolve mc-version from the world spec. It must be known BEFORE
  // launch because ecs.go injects it as the container VERSION env (the MC
  // version can't change after the task starts). The world slug is passed on so
  // the dungeon reports which world it loaded; leagues without a world have none
  const league = leagueSlug ? await getLeagueBySlug(leagueSlug) : null;
  const world = !leagueSlug && worldSlug ? await worldService.getWorldBySlug(worldSlug) : null;
  const serverSpec = league ? await getServerSpec(league) : world ? worldService.toServerSpec(world) : null;
  if (!serverSpec) {
    const source = leagueSlug ? `league '${leagueSlug}'` : `world '${worldSlug}'`;
    throw new Error(`Cannot launch ${dungeonName}: ${source} has no server spec (unknown league or world)`);
  }
  const mcVersion = serverSpec.minecraft?.version;
  const launchWorld = league?.world ?? world?.slug;

  const taskArgs = [`launch-ecs-dungeon-${fargateEnvironment()}`, dungeonName];
  if (playerName) {
    taskArgs.push(`player=${playerName}`);
  }
  taskArgs.push(`dungeon-type=${dungeonType}`);
  if (leagueSlug) {
    taskArgs.push(`league-slug=${leagueSlug}`);
  }
  if (launchWorld) {
    taskArgs.push(`world-slug=${launchWorld}`);
  }
  if (mcVersion) {
    taskArgs.push(`mc-version=${mcVersion}`);
  }
  taskArgs.push(...tags);

  return Task.create({
    server: 'job-scheduler',
    type: 'launch-ecs-dungeon',
    state: 'SCHEDULED',
    ...(playerName ? { targetPlayer: playerName } : {}),
    arguments: taskArgs,
    sourceIP: '127.0.0.1',
  });
}

const latestTaskFor = (type: 'launch-ecs-dungeon' | 'terminate-ecs-dungeon', dungeonName: string) =>
  Task.findOne({ type, 'arguments.1': dungeonName }).sort({ createdAt: -1 }).select('createdAt').lean();

// A terminated dungeon keeps sending heartbeats until its task has stopped, which must not register it
// again. Its name is only back in use once a later launch was scheduled for it
export async function isTerminatedSinceLaunch(dungeonName: string): Promise<boolean> {
  const [terminate, launch] = await Promise.all([
    latestTaskFor('terminate-ecs-dungeon', dungeonName),
    latestTaskFor('launch-ecs-dungeon', dungeonName),
  ]);
  if (!terminate) {
    return false;
  }
  return !launch || launch.createdAt < terminate.createdAt;
}

// Schedules the job-scheduler to stop the ECS task of a Fargate dungeon
export const createFargateTerminateTask = (dungeonName: string) =>
  Task.create({
    server: 'job-scheduler',
    type: 'terminate-ecs-dungeon',
    state: 'SCHEDULED',
    arguments: [`terminate-ecs-dungeon-${fargateEnvironment()}`, dungeonName],
    sourceIP: '127.0.0.1',
  });
