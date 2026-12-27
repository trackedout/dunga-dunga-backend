import httpStatus from 'http-status';
import League from './league.model';
import LeaguePhaseState from './league-phase.model';
import { ILeague, ILeagueDoc } from './league.interfaces';
import { PhaseState } from './league-phase.interfaces';
import { BuildServer, IServerSpec } from '../world/world.interfaces';
import * as worldService from '../world/world.service';
import { ILeagueServer } from './league.interfaces';
import logger from '../logger/logger';
import ApiError from '../errors/ApiError';

export const upsertLeague = async (league: ILeague): Promise<ILeagueDoc> => {
  const existing = await League.findOne({ slug: league.slug }).exec();
  if (existing) {
    // A spec without a warm pool, a members collection, a group, run scores or run commands drops them, Object.assign alone would keep the stored one
    Object.assign(existing, { warmPool: undefined, membersFromCollection: undefined, group: undefined, initRunWithScores: undefined, initRunWithCommands: undefined, ...league });
    await existing.save();
    return existing;
  }
  return League.create(league);
};

export const getLeagueBySlug = async (slug: string): Promise<ILeagueDoc | null> => {
  return League.findOne({ slug }).exec();
};

// A draft league is playable only by the builders of its world. A draft whose
// world is missing or does not exist has no builders, so nobody can play it
export const assertPlayerCanPlayDraft = async (league: ILeagueDoc, playerName: string) => {
  const world = league.world ? await worldService.getWorldBySlug(league.world) : null;
  if (!world || !worldService.isBuilder(world, playerName)) {
    throw new ApiError(httpStatus.PRECONDITION_FAILED, `'${league.displayName ?? league.slug}' has not been released yet and cannot be played`);
  }
};

// Resolve a league from a run identifier. Post-migration the identifier is
// always the league slug (metadata.slug / cards.deckType), so this is a slug
// lookup. Kept as a named helper for the ingestion/worker call sites.
export const getLeagueByRunType = async (runType: string): Promise<ILeagueDoc | null> => {
  if (!runType) return null;
  return getLeagueBySlug(runType);
};

// Build the metadata.slug filter for a run-type query parameter. An unknown
// value is returned unchanged, so unknown/test values still filter to themselves.
// The API filters runs by a league slug, by a world slug (every league playing
// that world, i.e. one season), or by a run mode code that spans every league of
// that mode: p = practice, c = competitive (all seasons), h = hardcore.
// The mode of a league is its display.runTypeId.
const RUN_MODE_TYPE_IDS: Record<string, number> = { p: 1, c: 2, h: 3 };

export const slugFilterForRunType = async (input: string): Promise<string | { $in: string[] }> => {
  const league = await getLeagueBySlug(input);
  if (league) return league.slug;

  const runTypeId = RUN_MODE_TYPE_IDS[input];
  if (runTypeId === undefined) {
    const worldLeagues = await League.find({ world: input }).select({ slug: 1 }).lean().exec();
    return worldLeagues.length > 0 ? { $in: worldLeagues.map((l) => l.slug) } : input;
  }

  const leagues = await League.find({ 'display.runTypeId': runTypeId }).select({ slug: 1 }).lean().exec();
  return { $in: leagues.map((l) => l.slug) };
};

export const getActiveLeagues = async (): Promise<ILeagueDoc[]> => {
  return League.find({ state: 'active' }).exec();
};

// Every league regardless of state. The lobby/agronet league caches need this
// so completed leagues (e.g. a finished competitive season) still resolve by
// slug — players can select and view their old decks; playing is gated at queue
// time. Deck/shard SEEDING deliberately still uses getActiveLeagues (you only
// seed decks for active leagues).
export const getAllLeagues = async (): Promise<ILeagueDoc[]> => {
  return League.find({}).exec();
};

// Phase states for the do2-s2-comp (competitive) league's initial seeding
const defaultCompetitivePhaseStates: { phase: number; state: PhaseState }[] = [
  { phase: 1, state: 'COMPLETED' },
  { phase: 2, state: 'COMPLETED' },
  { phase: 3, state: 'COMPLETED' },
  { phase: 4, state: 'COMPLETED' },
  { phase: 5, state: 'COMPLETED' },
  { phase: 6, state: 'COMPLETED' },
  { phase: 7, state: 'COMPLETED' },
  { phase: 8, state: 'COMPLETED' },
  { phase: 9, state: 'ACTIVE' },
];

export const seedDefaultPhases = async (): Promise<void> => {
  const leagueSlug = 'do2-s2-comp';
  const existing = await LeaguePhaseState.findOne({ leagueSlug }).exec();
  if (existing) {
    logger.info(`Phase states for '${leagueSlug}' already exist, skipping seed`);
    return;
  }

  const phases = defaultCompetitivePhaseStates.map((p) => ({ ...p, leagueSlug }));
  await LeaguePhaseState.insertMany(phases);
  logger.info(`Seeded ${phases.length} phase states for '${leagueSlug}'`);
};

// The functions below read through the league's world. A league that has no
// world falls back to its own deprecated `server` and `builders` fields. Burn is
// migrated; production is not yet, so the fallback stays until it is. Each use
// logs a warning so a league that was left out of the migration is noticed
const warnLeagueHasNoWorld = (league: ILeagueDoc, reading: string): void => {
  logger.warn(`League '${league.slug}' has no world, reading its deprecated ${reading}; migrate it to a world`);
};

// They return null when the league names a world that does not exist
export const getServerSpec = async (league: ILeagueDoc): Promise<IServerSpec | ILeagueServer | null> => {
  if (!league.world) {
    warnLeagueHasNoWorld(league, 'server block');
    return league.server ?? null;
  }
  const world = await worldService.getWorldBySlug(league.world);
  return world ? worldService.toServerSpec(world) : null;
};

// The league owner, then the world's builders
export const getBuilderNames = async (league: ILeagueDoc): Promise<string[] | null> => {
  if (!league.world) {
    warnLeagueHasNoWorld(league, 'builders block');
    return [...new Set([league.owner, ...(league.builders?.players ?? [])])];
  }
  const world = await worldService.getWorldBySlug(league.world);
  return world ? [...new Set([league.owner, ...(world.builders ?? [])])] : null;
};

// The dungeon routing key of the league: the slug of the world it plays. A
// league without a world falls back to its deprecated server.dungeonType
export const getDungeonType = (league: ILeagueDoc): string | undefined => {
  if (!league.world) warnLeagueHasNoWorld(league, 'server.dungeonType');
  return league.world ?? league.server?.dungeonType;
};

export interface PersistentBuildServer {
  // True when a persistent build server owns the world, so no on-demand sandbox may launch
  owned: boolean;
  // Known for leagues with a world only. Legacy leagues do not record which server it is
  buildServer?: BuildServer | undefined;
}

export const getPersistentBuildServer = async (league: ILeagueDoc): Promise<PersistentBuildServer | null> => {
  if (!league.world) {
    warnLeagueHasNoWorld(league, 'builders.preventSandboxing');
    return { owned: Boolean(league.builders?.preventSandboxing) };
  }
  const world = await worldService.getWorldBySlug(league.world);
  if (!world) return null;
  return { owned: Boolean(world.buildServer), buildServer: world.buildServer };
};
