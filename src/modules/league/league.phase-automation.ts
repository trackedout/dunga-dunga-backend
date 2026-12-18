import os from 'os';
import logger from '../logger/logger';
import { notifyOps } from '../task';
import * as eventService from '../event/event.service';
import League from './league.model';
import LeaguePhaseState from './league-phase.model';
import LeaguePhaseTransition from './league-phase-transition.model';
import { ILeagueDoc } from './league.interfaces';
import { ILeaguePhaseTransitionDoc, ITransitionStep } from './league-phase-transition.interfaces';
import { computePhaseStats } from './league.stats';
import { allocateShards, countFailedAllocations, isPlayerInDungeon, resetFailedAllocations } from './league.allocate-shards';
import { publishLeaderboard } from './league.publish-leaderboard';
import { broadcastToPlayers, tellPlayer } from './league.notify-players';
import { isInviteOnly, listLeagueMembers } from './league.membership';
import { phaseEndedMessage, phaseOpenedMessage, phaseResultsMessage, shardsGivenMessage } from './league.phase-messages';
import { PhaseAnnouncement, announceOnDiscord, phaseEndedAnnouncement, phaseStartedAnnouncement } from './league.phase-discord';
import {
  LeaseLostError,
  acquireLease,
  completeTransition,
  failTransition,
  markStepDone,
  markStepPlanned,
  openTransition,
  recordStepFailure,
  resetFailedTransitions,
} from './league.phase-transition-record';

const MONGO_DUPLICATE_KEY = 11000;
const LEASE_MS = 2 * 60 * 1000;
const MAX_STEP_ATTEMPTS = 5;
const FIRST_RETRY_DELAY_MS = 5 * 1000;
const MAX_RETRY_DELAY_MS = 5 * 60 * 1000;

export interface TransitionDeps {
  now: () => Date;
  workerId: string;
  leaseMs: number;
  createEvent: typeof eventService.createEvent;
  hasProcessedEvent: typeof eventService.hasProcessedEvent;
  isInDungeon: (player: string) => Promise<boolean>;
  notifyOps: (message: string) => Promise<unknown>;
  broadcast: (message: string) => Promise<unknown>;
  tellPlayer: (player: string, message: string) => Promise<unknown>;
  announceOnDiscord: (announcement: PhaseAnnouncement) => Promise<unknown>;
}

export const defaultTransitionDeps = (): TransitionDeps => ({
  now: () => new Date(),
  workerId: `${os.hostname()}-${process.pid}`,
  leaseMs: LEASE_MS,
  createEvent: eventService.createEvent,
  hasProcessedEvent: eventService.hasProcessedEvent,
  isInDungeon: isPlayerInDungeon,
  notifyOps: (message) => notifyOps(message, 'lobby'),
  broadcast: broadcastToPlayers,
  tellPlayer,
  announceOnDiscord,
});

interface StepContext {
  league: ILeagueDoc;
  transition: ILeaguePhaseTransitionDoc;
  step: ITransitionStep;
  deps: TransitionDeps;
  renewLease: () => Promise<void>;
  markPlanned: () => Promise<void>;
}

// WAITING: the step cannot finish yet and runs again on the next check, without using up an attempt
type StepOutcome = 'DONE' | 'WAITING';

const stepRunners: Record<string, (context: StepContext) => Promise<StepOutcome>> = {
  'compute-stats': async ({ league, transition }) => {
    await computePhaseStats(league.slug, transition.fromPhase, transition.window.start, transition.window.end);
    return 'DONE';
  },

  'allocate-shards': async ({ league, transition, step, deps, renewLease, markPlanned }) => {
    if (transition.toPhase === null) {
      logger.info(`[phase-automation] Skipping allocate-shards, league "${league.slug}" has no next phase`);
      return 'DONE';
    }
    return allocateShards(league.slug, transition.toPhase, {
      createEvent: deps.createEvent,
      hasProcessedEvent: deps.hasProcessedEvent,
      isInDungeon: deps.isInDungeon,
      tellStaff: (message) => tellStaff(deps, `[${league.slug}] ${message}`),
      tellPlayerAboutShards: (player, shards) =>
        quietly(deps.tellPlayer(player, shardsGivenMessage(leagueName(league), shards, transition.toPhase as number))),
      now: deps.now,
      planned: step.planned === true,
      markPlanned,
      renewLease,
    });
  },

  'publish-leaderboard': async ({ league, transition }) => {
    await publishLeaderboard(league.slug, transition.fromPhase);
    return 'DONE';
  },

  // A message cannot be taken back, so a crash right after it sends it again
  'notify-players': async ({ league, transition, deps }) => {
    await tellLeague(deps, league, phaseResultsMessage(leagueName(league), transition.fromPhase, transition.toPhase === null));
    return 'DONE';
  },
};

// Everyone hears about an open league. An invite-only league is news only to its members, who are told
// in the lobby, so a member in a dungeon or offline does not get it
async function tellLeague(deps: TransitionDeps, league: ILeagueDoc, message: string): Promise<void> {
  if (!isInviteOnly(league)) {
    await deps.broadcast(message);
    return;
  }
  const members = await listLeagueMembers(league);
  await Promise.all(members.map((member) => deps.tellPlayer(member, message)));
}

// One transition at a time per league, oldest phase first. A FAILED one blocks the league until it is retried
export async function checkPhaseTransitions(deps: TransitionDeps = defaultTransitionDeps(), onlyLeagueSlug?: string): Promise<void> {
  const leagues = await League.find({
    'phaseTransition.autoTransition': true,
    ...(onlyLeagueSlug ? { slug: onlyLeagueSlug } : {}),
  }).exec();

  for (const league of leagues) {
    try {
      await transitionLeague(league, deps);
      await openStartedPhase(league, deps);
    } catch (e: any) {
      logger.error(`[phase-automation] League "${league.slug}": ${e?.stack ?? e}`);
    }
  }
}

export async function retryPhaseTransitions(leagueSlug: string, deps: TransitionDeps = defaultTransitionDeps()): Promise<number> {
  const failed = await LeaguePhaseTransition.find({ leagueSlug, status: 'FAILED' }).exec();
  for (const transition of failed) {
    if (transition.toPhase !== null) {
      await resetFailedAllocations(leagueSlug, transition.toPhase);
    }
  }
  const reset = await resetFailedTransitions(leagueSlug);
  await checkPhaseTransitions(deps, leagueSlug);
  return reset;
}

async function transitionLeague(league: ILeagueDoc, deps: TransitionDeps): Promise<void> {
  const running = await LeaguePhaseTransition.findOne({ leagueSlug: league.slug, status: 'RUNNING' }).sort({ fromPhase: 1 }).exec();
  if (running) {
    await runTransition(running, league, deps);
    return;
  }

  if (await LeaguePhaseTransition.exists({ leagueSlug: league.slug, status: 'FAILED' })) {
    return;
  }

  const ended = await findEndedActivePhase(league, deps.now());
  if (!ended) {
    return;
  }

  const next = [...league.phases].filter((p) => p.phase > ended.phase).sort((a, b) => a.phase - b.phase)[0];
  logger.info(`[phase-automation] League "${league.slug}" phase ${ended.phase} has ended (end: ${ended.end}). Transitioning...`);
  const stepNames = league.phaseTransition?.actions ?? [];
  const isNew = await openTransition({
    leagueSlug: league.slug,
    fromPhase: ended.phase,
    toPhase: next?.phase ?? null,
    window: { start: new Date(ended.start), end: new Date(ended.end) },
    stepNames,
  });
  if (isNew) {
    await tellStaff(deps, `[${league.slug}] Phase ${ended.phase} has ended, running ${stepNames.join(', ') || 'no steps'}`);
    await quietly(tellLeague(deps, league, phaseEndedMessage(leagueName(league), ended.phase, next, deps.now())));
    await quietly(deps.announceOnDiscord(phaseEndedAnnouncement(leagueName(league), ended.phase, next, deps.now(), league.display?.colour)));
  }

  const opened = await LeaguePhaseTransition.findOne({ leagueSlug: league.slug, fromPhase: ended.phase }).exec();
  if (opened?.status === 'RUNNING') {
    await runTransition(opened, league, deps);
  }
}

// Tells players once that a phase has started. Creates its state when no
// transition has, which is how the first phase of a league starts
async function openStartedPhase(league: ILeagueDoc, deps: TransitionDeps): Promise<void> {
  const now = deps.now().getTime();
  const started = (league.phases ?? []).find((p) => new Date(p.start).getTime() <= now && now < new Date(p.end).getTime());
  if (!started) {
    return;
  }

  const key = { leagueSlug: league.slug, phase: started.phase };
  try {
    await LeaguePhaseState.updateOne(key, { $setOnInsert: { state: 'ACTIVE' } }, { upsert: true }).exec();
  } catch (e: any) {
    if (e?.code !== MONGO_DUPLICATE_KEY) {
      throw e;
    }
  }
  const opened = await LeaguePhaseState.updateOne(
    { ...key, state: { $in: ['ACTIVE', 'NOT_STARTED'] }, openedAt: null },
    { $set: { state: 'ACTIVE', openedAt: deps.now() } }
  ).exec();
  if (opened.modifiedCount === 1) {
    logger.info(`[phase-automation] League "${league.slug}" phase ${started.phase} has started`);
    await tellStaff(deps, `[${league.slug}] Phase ${started.phase} has started`);
    await quietly(tellLeague(deps, league, phaseOpenedMessage(leagueName(league), started, deps.now())));
    const isFirstPhase = league.phases.every((p) => p.phase >= started.phase);
    await quietly(deps.announceOnDiscord(phaseStartedAnnouncement(leagueName(league), started, isFirstPhase, league.display?.colour)));
  }
}

async function findEndedActivePhase(league: ILeagueDoc, now: Date) {
  if (!league.phases || league.phases.length === 0) {
    return null;
  }
  const states = await LeaguePhaseState.find({ leagueSlug: league.slug, state: 'ACTIVE' }).sort({ phase: 1 }).exec();
  for (const state of states) {
    const config = league.phases.find((p) => p.phase === state.phase);
    if (config && now > new Date(config.end)) {
      return config;
    }
  }
  return null;
}

async function runTransition(candidate: ILeaguePhaseTransitionDoc, league: ILeagueDoc, deps: TransitionDeps): Promise<void> {
  const leased = await acquireLease(candidate._id, deps.workerId, deps.now(), deps.leaseMs);
  if (!leased) {
    return; // another runner has it
  }

  try {
    await applyPhaseStates(leased);
    await runSteps(leased, league, deps);
  } catch (e: any) {
    if (e instanceof LeaseLostError) {
      logger.warn(`[phase-automation] ${e.message}, leaving it to the runner that took over`);
      return;
    }
    throw e;
  }
}

async function applyPhaseStates(transition: ILeaguePhaseTransitionDoc): Promise<void> {
  const { leagueSlug, fromPhase, toPhase } = transition;

  const completed = await LeaguePhaseState.updateOne({ leagueSlug, phase: fromPhase, state: 'ACTIVE' }, { $set: { state: 'COMPLETED' } }).exec();
  if (completed.modifiedCount === 1) {
    logger.info(`[phase-automation] League "${leagueSlug}" phase ${fromPhase} marked as COMPLETED`);
  }

  if (toPhase === null) {
    logger.info(`[phase-automation] League "${leagueSlug}" has no more phases to activate`);
    return;
  }

  // A repeat after the next phase ended must not reopen it
  const started = await LeaguePhaseState.updateOne({ leagueSlug, phase: toPhase, state: 'NOT_STARTED' }, { $set: { state: 'ACTIVE' } }).exec();
  const created = await LeaguePhaseState.updateOne(
    { leagueSlug, phase: toPhase },
    { $setOnInsert: { state: 'ACTIVE' } },
    { upsert: true }
  ).exec();
  if (started.modifiedCount === 1 || created.upsertedCount === 1) {
    logger.info(`[phase-automation] League "${leagueSlug}" phase ${toPhase} marked as ACTIVE`);
  }
}

async function runSteps(transition: ILeaguePhaseTransitionDoc, league: ILeagueDoc, deps: TransitionDeps): Promise<void> {
  const renewLease = async () => {
    const renewed = await acquireLease(transition._id, deps.workerId, deps.now(), deps.leaseMs);
    if (!renewed) {
      throw new LeaseLostError(transition);
    }
  };

  for (const step of transition.steps) {
    if (step.status === 'DONE') {
      continue;
    }
    if (step.status === 'FAILED') {
      await failTransition(transition, deps.workerId);
      return;
    }
    if (step.nextAttemptAt && step.nextAttemptAt > deps.now()) {
      return;
    }

    const succeeded = await runStep(transition, league, step, deps, renewLease);
    if (!succeeded) {
      return;
    }
  }

  if (await completeTransition(transition, deps.workerId)) {
    logger.info(`[phase-automation] League "${league.slug}" phase ${transition.fromPhase} transition is complete`);
    await tellStaff(deps, `[${league.slug}] Phase ${transition.fromPhase} transition is complete`);
  }
}

async function runStep(
  transition: ILeaguePhaseTransitionDoc,
  league: ILeagueDoc,
  step: ITransitionStep,
  deps: TransitionDeps,
  renewLease: () => Promise<void>
): Promise<boolean> {
  const runner = stepRunners[step.name];
  if (!runner) {
    logger.warn(`[phase-automation] Unknown action "${step.name}" for league "${league.slug}"`);
    await markStepDone(transition, deps.workerId, step.name);
    return true;
  }

  logger.info(`[phase-automation] Running ${step.name} for league "${league.slug}" phase ${transition.fromPhase}`);
  try {
    const outcome = await runner({
      league,
      transition,
      step,
      deps,
      renewLease,
      markPlanned: () => markStepPlanned(transition, deps.workerId, step.name),
    });
    if (outcome === 'WAITING') {
      return false;
    }
    await markStepDone(transition, deps.workerId, step.name);
    await tellStaff(deps, `[${league.slug}] Phase ${transition.fromPhase}: ${step.name} done`);
    await warnAboutFailedAllocations(step, transition, deps);
    return true;
  } catch (e: any) {
    if (e instanceof LeaseLostError) {
      throw e;
    }
    await failStep(transition, step, e, deps);
    return false;
  }
}

async function failStep(transition: ILeaguePhaseTransitionDoc, step: ITransitionStep, error: any, deps: TransitionDeps): Promise<void> {
  const attempt = step.attempts + 1;
  const exhausted = attempt >= MAX_STEP_ATTEMPTS;
  const retryAt = exhausted ? null : new Date(deps.now().getTime() + retryDelayMs(attempt));
  const message = `${error?.message ?? error}`;

  logger.error(`[phase-automation] League "${transition.leagueSlug}" phase ${transition.fromPhase} step ${step.name} failed (attempt ${attempt}): ${message}`);
  await recordStepFailure(transition, deps.workerId, step.name, { error: message, retryAt });

  if (exhausted) {
    await failTransition(transition, deps.workerId);
    await tellStaff(deps, `[${transition.leagueSlug}] Ending phase ${transition.fromPhase} failed at ${step.name}: ${message}. Retry with POST /v1/leagues/${transition.leagueSlug}/phases/transition`);
  } else {
    await tellStaff(deps, `[${transition.leagueSlug}] Phase ${transition.fromPhase}: ${step.name} failed (attempt ${attempt} of ${MAX_STEP_ATTEMPTS}), retrying in ${retryDelayMs(attempt) / 1000}s: ${message}`);
  }
}

async function warnAboutFailedAllocations(step: ITransitionStep, transition: ILeaguePhaseTransitionDoc, deps: TransitionDeps): Promise<void> {
  if (step.name !== 'allocate-shards' || transition.toPhase === null) {
    return;
  }
  const failed = await countFailedAllocations(transition.leagueSlug, transition.toPhase);
  if (failed > 0) {
    await tellStaff(deps, `[${transition.leagueSlug}] ${failed} shard allocations for phase ${transition.toPhase} failed, see leaguePhaseAllocations`);
  }
}

const leagueName = (league: ILeagueDoc): string => league.displayName ?? league.slug;

// Player and Discord messages are best effort, a lost one must not stop the transition
const quietly = (message: Promise<unknown>): Promise<unknown> =>
  message.catch((e) => logger.error(`[phase-automation] Could not message players: ${e}`));

// Staff in the lobby with the debug tag see these. A lost message must not stop the transition
export const tellStaff = (deps: Pick<TransitionDeps, 'notifyOps'>, message: string): Promise<unknown> =>
  deps.notifyOps(message).catch((e) => logger.error(`[phase-automation] Could not notify ops: ${e}`));

const retryDelayMs = (attempt: number): number => Math.min(FIRST_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
