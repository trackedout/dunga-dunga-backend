import logger from '../logger/logger';
import Score from '../score/score.model';
import Player from '../event/player.model';
import { QueueStates } from '../event/player.interfaces';
import LeaguePhaseStats from './league-phase-stats.model';
import LeaguePhaseAllocation from './league-phase-allocation.model';
import { ILeaguePhaseAllocation, ILeaguePhaseAllocationDoc } from './league-phase-allocation.interfaces';
import { getLeagueBySlug } from './league.service';
import { asMap } from '../utils';
import type { NewCreatedEvent } from '../event/event.interfaces';

const MONGO_DUPLICATE_KEY = 11000;
const EMBER_POTENTIAL = 'ember-potential';
const MAX_ATTEMPTS_PER_PLAYER = 3;
const DEFAULT_MAX_SHARDS_PER_PLAYER = 22;
const MIN_POTENTIAL_EMBER_VALUE_TO_COUNT = 50;

// A dungeon server loads the player's scores when they join it and writes them all back when they
// leave, spectators included, which would overwrite shards given in between
const DUNGEON_STATES = [QueueStates.IN_TRANSIT_TO_DUNGEON, QueueStates.IN_DUNGEON, QueueStates.SPECTATING];

type PlannedAllocation = Pick<ILeaguePhaseAllocation, 'player' | 'scoreboard' | 'shards' | 'remainingShards' | 'potentialEmberValue'>;

// Events go through createEvent: creating them in the database skips performTrade, so no score changes
export interface AllocationDeps {
  createEvent: (event: NewCreatedEvent) => Promise<unknown>;
  hasProcessedEvent: (name: string, idempotencyKey: string) => Promise<boolean>;
  isInDungeon: (player: string) => Promise<boolean>;
  tellStaff: (message: string) => Promise<unknown>;
  tellPlayerAboutShards: (player: string, shards: number) => Promise<unknown>;
  now: () => Date;
  planned: boolean;
  markPlanned: () => Promise<void>;
  renewLease: () => Promise<void>;
}

// WAITING: every allocation that is not applied belongs to a player in a dungeon
export type AllocationOutcome = 'DONE' | 'WAITING';

export const isPlayerInDungeon = async (player: string): Promise<boolean> =>
  Boolean(await Player.exists({ playerName: player, state: { $in: DUNGEON_STATES } }).exec());

export const allocationKey = (leagueSlug: string, phase: number, player: string): string =>
  `allocate-shards:${leagueSlug}:${phase}:${player}`;

/**
 * Allocates shards to players based on the ember-potential formula.
 *
 * Formula:
 *   potentialEmberValue = totalEscapedEmbers + (totalEscapedEmbers / totalCompRuns) * remainingShards
 *   shardsToAllocatePreCap = 17 - (pev - min) / (max - min) * 10
 *   shardsToAllocate = min(maxShards, remainingShards + shardsToAllocatePreCap) - remainingShards
 *
 * maxShards is the allocation's maxShards in the league spec, 22 when it sets none.
 *
 * Players with zero competitive runs get zero shards.
 *
 * The plan is stored before anything is applied, because the formula reads shard scores that applying changes.
 * A player in a dungeon gets their shards on a later call, once they have left it
 */
export async function allocateShards(leagueSlug: string, phaseNumber: number, deps: AllocationDeps): Promise<AllocationOutcome> {
  if (!deps.planned) {
    const plan = await planAllocations(leagueSlug, phaseNumber);
    await storePlan(leagueSlug, phaseNumber, plan);
    await deps.markPlanned();
    logger.info(`[allocate-shards] Planned ${plan.length} allocations for league "${leagueSlug}" phase ${phaseNumber}`);
    await deps.tellStaff(`Planned shards for ${plan.length} players for phase ${phaseNumber}`);
  }

  const playersInDungeon = await applyAllocations(leagueSlug, phaseNumber, deps);

  const unapplied = await LeaguePhaseAllocation.countDocuments({ leagueSlug, phase: phaseNumber, status: { $in: ['PENDING', 'APPLYING'] } });
  if (unapplied > playersInDungeon.length) {
    throw new Error(`${unapplied - playersInDungeon.length} allocations of league "${leagueSlug}" phase ${phaseNumber} are not applied yet`);
  }

  const failed = await LeaguePhaseAllocation.find({ leagueSlug, phase: phaseNumber, status: 'FAILED' }).exec();
  if (failed.length > 0) {
    logger.error(`[allocate-shards] ${failed.length} allocations failed for league "${leagueSlug}" phase ${phaseNumber}: ${failed.map((a) => a.player).join(', ')}`);
  }

  if (playersInDungeon.length > 0) {
    logger.info(`[allocate-shards] Waiting for players to leave their dungeon in league "${leagueSlug}" phase ${phaseNumber}: ${playersInDungeon.join(', ')}`);
    return 'WAITING';
  }
  return 'DONE';
}

export const countFailedAllocations = (leagueSlug: string, phase: number): Promise<number> =>
  LeaguePhaseAllocation.countDocuments({ leagueSlug, phase, status: 'FAILED' }).exec();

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

  const maxShards = league.phaseTransition?.allocation?.maxShards ?? DEFAULT_MAX_SHARDS_PER_PLAYER;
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
      const shards = Math.round(Math.min(maxShards, p.remainingShards + shardsToAllocatePreCap) - p.remainingShards);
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

// Returns the players that were skipped because they are in a dungeon
async function applyAllocations(leagueSlug: string, phase: number, deps: AllocationDeps): Promise<string[]> {
  const open = await LeaguePhaseAllocation.find({ leagueSlug, phase, status: { $in: ['PENDING', 'APPLYING'] } })
    .sort({ player: 1 })
    .exec();

  const playersInDungeon: string[] = [];
  for (const allocation of open) {
    await deps.renewLease();
    // Checked right before applying, to keep the window in which the player can join a dungeon short
    if (await deps.isInDungeon(allocation.player)) {
      playersInDungeon.push(allocation.player);
      await markWaiting(allocation, deps);
      continue;
    }
    await applyAllocation(allocation, deps);
  }
  return playersInDungeon;
}

// Tells staff once per allocation, the step checks again every few seconds
async function markWaiting(allocation: ILeaguePhaseAllocationDoc, deps: AllocationDeps): Promise<void> {
  const result = await LeaguePhaseAllocation.updateOne({ _id: allocation._id, waitingSince: null }, { $set: { waitingSince: deps.now() } }).exec();
  if (result.modifiedCount === 1) {
    await deps.tellStaff(`${allocation.player} is in a dungeon, their +${allocation.shards} shards will be allocated once their run ends`);
  }
}

async function applyAllocation(allocation: ILeaguePhaseAllocationDoc, deps: AllocationDeps): Promise<void> {
  const key = allocationKey(allocation.leagueSlug, allocation.phase, allocation.player);

  // APPLYING: a runner stopped between creating the event and recording it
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
    const afterWaiting = allocation.waitingSince ? ' after leaving their dungeon' : '';
    await deps.tellStaff(`${allocation.player}: +${allocation.shards} shards${afterWaiting} (PEV ${allocation.potentialEmberValue.toFixed(0)}, had ${allocation.remainingShards})`);
    await deps.tellPlayerAboutShards(allocation.player, allocation.shards);
  } catch (e: any) {
    const exhausted = allocation.attempts + 1 >= MAX_ATTEMPTS_PER_PLAYER;
    await setStatus(allocation, 'APPLYING', { status: exhausted ? 'FAILED' : 'PENDING', error: `${e?.message ?? e}` });
    logger.error(`[allocate-shards] ${allocation.player}: ${e?.message ?? e}${exhausted ? ', giving up' : ''}`);
    await deps.tellStaff(`${allocation.player}: giving shards failed${exhausted ? ', giving up' : ''}: ${e?.message ?? e}`);
  }
}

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
