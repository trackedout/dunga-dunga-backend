import logger from '../logger/logger';
import Score from '../score/score.model';
import LeaguePhaseStats from './league-phase-stats.model';
import LeaguePhaseAllocation from './league-phase-allocation.model';
import { ILeaguePhaseAllocation, ILeaguePhaseAllocationDoc } from './league-phase-allocation.interfaces';
import { getLeagueBySlug } from './league.service';
import { asMap } from '../utils';
import type { NewCreatedEvent } from '../event/event.interfaces';

const MONGO_DUPLICATE_KEY = 11000;
const EMBER_POTENTIAL = 'ember-potential';
const MAX_ATTEMPTS_PER_PLAYER = 3;
const MAX_SHARDS_PER_PLAYER = 22;
const MIN_POTENTIAL_EMBER_VALUE_TO_COUNT = 50;

type PlannedAllocation = Pick<ILeaguePhaseAllocation, 'player' | 'scoreboard' | 'shards' | 'remainingShards' | 'potentialEmberValue'>;

/**
 * What allocateShards needs from its caller. Events go through the event service (`createEvent`), the same
 * function the HTTP handler calls, so a trade changes the scoreboard. Creating events straight in the database
 * would record a trade that never happens
 */
export interface AllocationDeps {
  createEvent: (event: NewCreatedEvent) => Promise<unknown>;
  hasProcessedEvent: (name: string, idempotencyKey: string) => Promise<boolean>;
  // Whether the plan of this phase is already stored, and the way to record that it is
  planned: boolean;
  markPlanned: () => Promise<void>;
  // Called before each player so a long allocation keeps the transition's lease
  renewLease: () => Promise<void>;
}

export const allocationKey = (leagueSlug: string, phase: number, player: string): string =>
  `allocate-shards:${leagueSlug}:${phase}:${player}`;

/**
 * Allocates shards to players based on the ember-potential formula.
 *
 * Formula:
 *   potentialEmberValue = totalEscapedEmbers + (totalEscapedEmbers / totalCompRuns) * remainingShards
 *   shardsToAllocatePreCap = 17 - (pev - min) / (max - min) * 10
 *   shardsToAllocate = min(22, remainingShards + shardsToAllocatePreCap) - remainingShards
 *
 * Players with zero competitive runs get zero shards.
 *
 * It can be called again after a crash and gives each player their shards once:
 * 1. The plan is computed and stored once. The formula reads shard scores, so a plan computed after some
 *    players were paid would differ.
 * 2. Each stored allocation is applied by a trade-requested event with an idempotency key. After a crash, an
 *    allocation that was being applied is checked against the events before it is applied again.
 *
 * Throws when allocations are left to retry, so the caller tries again later
 */
export async function allocateShards(leagueSlug: string, phaseNumber: number, deps: AllocationDeps): Promise<void> {
  if (!deps.planned) {
    const plan = await planAllocations(leagueSlug, phaseNumber);
    await storePlan(leagueSlug, phaseNumber, plan);
    await deps.markPlanned();
    logger.info(`[allocate-shards] Planned ${plan.length} allocations for league "${leagueSlug}" phase ${phaseNumber}`);
  }

  await applyAllocations(leagueSlug, phaseNumber, deps);

  const unapplied = await LeaguePhaseAllocation.countDocuments({ leagueSlug, phase: phaseNumber, status: { $in: ['PENDING', 'APPLYING'] } });
  if (unapplied > 0) {
    throw new Error(`${unapplied} allocations of league "${leagueSlug}" phase ${phaseNumber} are not applied yet`);
  }

  const failed = await LeaguePhaseAllocation.find({ leagueSlug, phase: phaseNumber, status: 'FAILED' }).exec();
  if (failed.length > 0) {
    logger.error(`[allocate-shards] ${failed.length} allocations failed for league "${leagueSlug}" phase ${phaseNumber}: ${failed.map((a) => a.player).join(', ')}`);
  }
}

export const countFailedAllocations = (leagueSlug: string, phase: number): Promise<number> =>
  LeaguePhaseAllocation.countDocuments({ leagueSlug, phase, status: 'FAILED' }).exec();

/** Puts the FAILED allocations of a phase back to PENDING with fresh attempts */
export const resetFailedAllocations = async (leagueSlug: string, phase: number): Promise<void> => {
  await LeaguePhaseAllocation.updateMany(
    { leagueSlug, phase, status: 'FAILED' },
    { $set: { status: 'PENDING', attempts: 0, error: null } }
  ).exec();
};

async function planAllocations(leagueSlug: string, phaseNumber: number): Promise<PlannedAllocation[]> {
  const league = await getLeagueBySlug(leagueSlug);
  if (!league) {
    throw new Error(`League "${leagueSlug}" not found`);
  }

  const allocationType = league.phaseTransition?.allocation?.type ?? 'none';
  if (allocationType === 'none') {
    logger.info(`[allocate-shards] League "${leagueSlug}" has allocation type none, nobody gets shards`);
    return [];
  }
  if (allocationType !== EMBER_POTENTIAL) {
    throw new Error(`League "${leagueSlug}" has allocation type "${allocationType}", only "${EMBER_POTENTIAL}" and "none" are supported`);
  }

  const excludedPlayers = new Set(league.phaseTransition?.excludedPlayers || []);

  // items is a Mongoose Map at runtime but typed as Record
  const items = asMap(league.items);
  const shardItem = items.get('shards');
  if (!shardItem || !shardItem.scoreboard) {
    throw new Error(`League "${leagueSlug}" has no shards scoreboard defined`);
  }
  const emberItem = items.get('embers');
  if (!emberItem || !emberItem.scoreboard) {
    throw new Error(`League "${leagueSlug}" has no embers scoreboard defined`);
  }

  const shardScores = await Score.find({ slug: league.slug, key: shardItem.scoreboard }).exec();
  const emberScores = await Score.find({ slug: league.slug, key: emberItem.scoreboard }).exec();
  const emberMap = new Map(emberScores.map((s) => [s.player, s.value]));

  // Sum runs across all completed phases
  const completedPhaseNumbers = (league.phases || []).filter((p) => p.phase < phaseNumber).map((p) => p.phase);
  const compRunsMap = new Map<string, number>();
  const stats = await LeaguePhaseStats.find({ leagueSlug: league.slug, phase: { $in: completedPhaseNumbers } }).exec();
  for (const stat of stats) {
    compRunsMap.set(stat.player, (compRunsMap.get(stat.player) || 0) + (stat.stats?.total || 0));
  }

  const players = shardScores
    .filter((score) => !excludedPlayers.has(score.player))
    .map((score) => {
      const remainingShards = score.value;
      const totalCompRuns = compRunsMap.get(score.player) || 0;
      const totalEscapedEmbers = emberMap.get(score.player) || 0;
      const potentialEmberValue =
        totalCompRuns === 0 ? 0 : totalEscapedEmbers + (totalEscapedEmbers / totalCompRuns) * remainingShards;
      return { player: score.player, remainingShards, totalCompRuns, potentialEmberValue };
    });

  const activePlayers = players.filter((p) => p.totalCompRuns > 0 && p.potentialEmberValue > MIN_POTENTIAL_EMBER_VALUE_TO_COUNT);
  if (activePlayers.length === 0) {
    logger.info(`[allocate-shards] No active players found for league "${leagueSlug}"`);
    return [];
  }

  const allPEV = activePlayers.map((p) => p.potentialEmberValue);
  const minPEV = Math.min(...allPEV);
  const maxPEV = Math.max(...allPEV);
  const range = maxPEV - minPEV || 1; // Avoid division by zero

  return players
    .filter((p) => p.totalCompRuns > 0)
    .map((p) => {
      const shardsToAllocatePreCap = 17 - ((p.potentialEmberValue - minPEV) / range) * 10;
      const shards = Math.round(Math.min(MAX_SHARDS_PER_PLAYER, p.remainingShards + shardsToAllocatePreCap) - p.remainingShards);
      return {
        player: p.player,
        scoreboard: shardItem.scoreboard as string,
        shards,
        remainingShards: p.remainingShards,
        potentialEmberValue: p.potentialEmberValue,
      };
    })
    .filter((allocation) => allocation.shards > 0); // Never take shards away
}

// Storing is safe to repeat: the unique key (leagueSlug, phase, player) rejects rows that already exist
async function storePlan(leagueSlug: string, phase: number, plan: PlannedAllocation[]): Promise<void> {
  if (plan.length === 0) {
    return;
  }
  try {
    await LeaguePhaseAllocation.insertMany(
      plan.map((allocation) => ({ ...allocation, leagueSlug, phase, status: 'PENDING', attempts: 0 })),
      { ordered: false }
    );
  } catch (e: any) {
    const onlyDuplicates = (e?.writeErrors ?? []).every((we: any) => we?.err?.code === MONGO_DUPLICATE_KEY || we?.code === MONGO_DUPLICATE_KEY);
    if (!onlyDuplicates || !e?.writeErrors?.length) {
      throw e;
    }
  }
}

async function applyAllocations(leagueSlug: string, phase: number, deps: AllocationDeps): Promise<void> {
  const open = await LeaguePhaseAllocation.find({ leagueSlug, phase, status: { $in: ['PENDING', 'APPLYING'] } })
    .sort({ player: 1 })
    .exec();

  for (const allocation of open) {
    await deps.renewLease();
    await applyAllocation(allocation, deps);
  }
}

async function applyAllocation(allocation: ILeaguePhaseAllocationDoc, deps: AllocationDeps): Promise<void> {
  const key = allocationKey(allocation.leagueSlug, allocation.phase, allocation.player);

  // APPLYING means a runner stopped between creating the event and recording it
  if (allocation.status === 'APPLYING' && (await deps.hasProcessedEvent('trade-requested', key))) {
    await setStatus(allocation, 'APPLYING', { status: 'APPLIED', error: null });
    return;
  }

  if (allocation.status === 'PENDING') {
    const claimed = await setStatus(allocation, 'PENDING', { status: 'APPLYING' }, { attempts: 1 });
    if (!claimed) {
      return;
    }
  }

  try {
    await deps.createEvent(shardEvent(allocation, key));
    await setStatus(allocation, 'APPLYING', { status: 'APPLIED', error: null });
    logger.info(
      `[allocate-shards] ${allocation.player}: +${allocation.shards} shards (PEV=${allocation.potentialEmberValue.toFixed(0)}, remaining=${allocation.remainingShards})`
    );
  } catch (e: any) {
    const exhausted = allocation.attempts + 1 >= MAX_ATTEMPTS_PER_PLAYER;
    await setStatus(allocation, 'APPLYING', { status: exhausted ? 'FAILED' : 'PENDING', error: `${e?.message ?? e}` });
    logger.error(`[allocate-shards] ${allocation.player}: ${e?.message ?? e}${exhausted ? ', giving up' : ''}`);
  }
}

// Conditional on the status the caller saw, so two runners cannot both move an allocation
async function setStatus(
  allocation: ILeaguePhaseAllocationDoc,
  from: ILeaguePhaseAllocation['status'],
  set: Partial<ILeaguePhaseAllocation>,
  inc?: { attempts: number }
): Promise<boolean> {
  const result = await LeaguePhaseAllocation.updateOne(
    { _id: allocation._id, status: from },
    { $set: set, ...(inc ? { $inc: inc } : {}) }
  ).exec();
  return result.modifiedCount === 1;
}

function shardEvent(allocation: ILeaguePhaseAllocationDoc, idempotencyKey: string): NewCreatedEvent {
  return {
    name: 'trade-requested',
    server: 'lobby',
    player: allocation.player,
    count: 1,
    x: 0,
    y: 0,
    z: 0,
    sourceIP: '127.0.0.1',
    metadata: new Map(
      Object.entries({
        slug: allocation.leagueSlug,
        'source-scoreboard': '',
        'source-inversion-scoreboard': '',
        'source-count': '0',
        'target-scoreboard': allocation.scoreboard,
        'target-count': String(allocation.shards),
        reason: `Phase ${allocation.phase} start`,
        'idempotency-key': idempotencyKey,
      })
    ),
  };
}
