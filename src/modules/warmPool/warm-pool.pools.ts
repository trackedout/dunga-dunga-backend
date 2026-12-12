import { InstanceStates } from '../event/instance.interfaces';
import { ILeague, IWarmWindow, WarmPoolCluster } from '../league/league.interfaces';
import { FARGATE_REGISTRATION_GRACE_MS } from '../server/fargate.service';
import { IWarmPoolRequest } from './warm-pool.interfaces';

// A player holds a dungeon in one of these states, the dungeon is no longer waiting in the pool
export const IN_PLAYER_HANDS: string[] = [InstanceStates.RESERVED, InstanceStates.AWAITING_PLAYER, InstanceStates.IN_USE];

// The time a pool is told what to hold
export interface PoolWindow {
  // The start of the window as ISO time, which names the window in the records of its burst
  key: string;
  start: Date;
  end: Date;
  burst: number;
  minSustain: number;
}

// A group of dungeons kept unused while one of its windows is open: the windows of a league, or an ad-hoc
// request for a world. The unused dungeons are kept until `endsAt`
export interface WarmPool {
  // Identifies the pool in the records of its dungeons
  key: string;
  label: string;
  // The windows that are open
  windows: PoolWindow[];
  opensAt: Date;
  // Where the open windows end, or the last window that follows them without a gap
  endsAt: Date;
  // What a dungeon of the pool boots from. A pool without a dungeon type can not launch
  launch: { dungeonType: string | undefined; leagueSlug?: string; worldSlug?: string };
}

type WarmPoolLeague = Pick<ILeague, 'slug' | 'state' | 'warmPool'>;

export const leaguePoolKey = (leagueSlug: string) => `league/${leagueSlug}`;
export const requestPoolKey = (requestId: string) => `request/${requestId}`;

// How many unused dungeons the pool keeps. A window whose burst is not done yet asks for its burst, which
// is done once the pool held it. A window with no burst left asks for its minSustain, and the largest ask wins
export function poolTarget(pool: Pick<WarmPool, 'windows'>, burstsDone: ReadonlySet<string>): number {
  return Math.max(0, ...pool.windows.map((window) => (burstsDone.has(window.key) ? window.minSustain : Math.max(window.burst, window.minSustain))));
}

// The floor of the pool: what it keeps once every open window held its burst
export function poolFloor(pool: Pick<WarmPool, 'windows'>): number {
  return Math.max(0, ...pool.windows.map((window) => window.minSustain));
}

// An unused dungeon of a pool, as drain sees it. state is its instance's, undefined while it boots
export interface DrainCandidate {
  id: string;
  dungeonName: string;
  launchedAt: Date;
  state: string | undefined;
  healthySince: Date | null;
}

// Which dungeons to stop so the pool holds its floor, least likely to get a player first. The queue takes an
// available dungeon only, the one healthy the longest first, so an unreachable one goes first, then one that
// still boots (the latest launch first), then available ones, the latest healthy first. Unreachable stands for
// any state the queue skips
export function planDrain(floor: number, candidates: DrainCandidate[]): DrainCandidate[] {
  const excess = candidates.length - floor;
  if (excess <= 0) {
    return [];
  }
  return [...candidates].sort(compareDrainOrder).slice(0, excess);
}

// Unreachable or rebuilding (no player can get it), then booting, then available
const drainRank = (candidate: DrainCandidate): number => {
  if (candidate.state === InstanceStates.AVAILABLE) return 2;
  if (candidate.state === undefined) return 1;
  return 0;
};

const newestFirst = (a: Date | null, b: Date | null): number => (b?.getTime() ?? 0) - (a?.getTime() ?? 0);

function compareDrainOrder(a: DrainCandidate, b: DrainCandidate): number {
  const byRank = drainRank(a) - drainRank(b);
  if (byRank !== 0) return byRank;
  if (drainRank(a) === 1) return newestFirst(a.launchedAt, b.launchedAt);
  return newestFirst(a.healthySince, b.healthySince);
}

// The windows of the pool whose burst is not done yet and that the pool now holds the burst of
export function windowsWithBurstReached(pool: Pick<WarmPool, 'windows'>, burstsDone: ReadonlySet<string>, unused: number): string[] {
  return pool.windows.filter((window) => !burstsDone.has(window.key) && unused >= window.burst).map((window) => window.key);
}

// The pool of a league while one of its windows is open. Read from the league on every call, so a changed
// spec applies to the next one. `dungeonType` is what the league's dungeons are routed by, and only the windows
// of `cluster` count
export function leagueWarmPools(league: WarmPoolLeague, dungeonType: string | undefined, cluster: WarmPoolCluster, now: Date): WarmPool[] {
  if (league.state !== 'active') {
    return [];
  }

  const all = (league.warmPool ?? []).filter((window) => launchesOn(window, cluster)).flatMap((window): PoolWindow[] => {
    const start = new Date(window.start);
    const end = new Date(window.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return [];
    }
    return [{ key: start.toISOString(), start, end, burst: window.burst, minSustain: window.minSustain }];
  });

  const open = all.filter((window) => window.start <= now && now < window.end);
  return open.length === 0 ? [] : [poolOf(leaguePoolKey(league.slug), league.slug, open, endOfWindowsFollowing(open, all), { dungeonType, leagueSlug: league.slug })];
}

// A window that names no clusters launches on every cluster
const launchesOn = (window: Pick<IWarmWindow, 'clusters'>, cluster: WarmPoolCluster): boolean =>
  !window.clusters || window.clusters.length === 0 || window.clusters.includes(cluster);

// Windows that start where the open ones end keep the pool going, so the dungeons live until the last of them ends
function endOfWindowsFollowing(open: PoolWindow[], all: PoolWindow[]): Date {
  let end = Math.max(...open.map((window) => window.end.getTime()));
  for (let extended = true; extended; ) {
    const longest = Math.max(end, ...all.filter((window) => window.start.getTime() <= end).map((window) => window.end.getTime()));
    extended = longest > end;
    end = longest;
  }
  return new Date(end);
}

export function requestWarmPool(request: IWarmPoolRequest & { id: string }, now: Date): WarmPool[] {
  if (request.cancelledAt || !(request.from <= now && now < request.until)) {
    return [];
  }

  // A request keeps its count from the start, which is both its burst and its floor
  const window = { key: request.from.toISOString(), start: request.from, end: request.until, burst: request.count, minSustain: request.count };
  return [poolOf(requestPoolKey(request.id), `request ${request.id} (${request.world})`, [window], request.until, { dungeonType: request.world, worldSlug: request.world })];
}

const poolOf = (key: string, label: string, windows: PoolWindow[], endsAt: Date, launch: WarmPool['launch']): WarmPool => ({
  key,
  label,
  windows,
  opensAt: new Date(Math.min(...windows.map((window) => window.start.getTime()))),
  endsAt,
  launch,
});

export interface DungeonView {
  id: string;
  dungeonName: string;
  launchedAt: Date;
  registeredAt: Date | null;
}

export interface PoolPlan {
  // Dungeons seen registered for the first time
  registered: string[];
  // Dungeons a player has taken
  taken: string[];
  // Dungeons that are gone without a player having taken them, `neverRegistered` ones never came up
  lost: { id: string; neverRegistered: boolean }[];
  // How many dungeons to launch to be back at the target
  launch: number;
}

// Decides what a pool needs. `instanceStates` maps a dungeon name to the state of its instance
export function planPool(target: number, dungeons: DungeonView[], instanceStates: Map<string, string>, now: Date): PoolPlan {
  const plan: PoolPlan = { registered: [], taken: [], lost: [], launch: 0 };

  for (const dungeon of dungeons) {
    const state = instanceStates.get(dungeon.dungeonName);
    if (state !== undefined) {
      if (!dungeon.registeredAt) plan.registered.push(dungeon.id);
      if (IN_PLAYER_HANDS.includes(state)) plan.taken.push(dungeon.id);
      continue;
    }

    // No instance: it is still booting, or it is gone
    const hasHadTimeToBoot = now.getTime() - dungeon.launchedAt.getTime() >= FARGATE_REGISTRATION_GRACE_MS;
    if (hasHadTimeToBoot) {
      plan.lost.push({ id: dungeon.id, neverRegistered: !dungeon.registeredAt });
    }
  }

  const unused = dungeons.length - plan.taken.length - plan.lost.length;
  plan.launch = Math.max(0, target - unused);
  return plan;
}
