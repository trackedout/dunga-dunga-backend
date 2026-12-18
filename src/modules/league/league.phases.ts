import League from './league.model';
import LeaguePhaseState from './league-phase.model';
import { ILeagueDoc } from './league.interfaces';
import { PhaseState } from './league-phase.interfaces';
import httpStatus from 'http-status';
import { ApiError } from '../errors';
import { formatDuration } from './league.phase-messages';
import { SERVER_SETTINGS_SLUG, getSettingsBySlug } from '../settings/settings.service';

export interface ILeaguePhase {
  phase: number;
  start: string;
  end: string;
  state: PhaseState;
}

// A league's authored phase schedule merged with its runtime phase state
export interface ILeaguePhases {
  leagueSlug: string;
  displayName: string;
  // The phase being played, null between phases and after the last one
  activePhase: number | null;
  // The highest completed phase. Phase stats exist for phases 1..leaderboardPhase,
  // so this is how far the leaderboard reaches. Null before the first phase ends
  leaderboardPhase: number | null;
  phases: ILeaguePhase[];
}

const hasSchedule = (league: ILeagueDoc): boolean => Boolean(league.scoring) && (league.phases?.length ?? 0) > 0;

const lastEnd = (phases: ILeaguePhases): number =>
  Math.max(...phases.phases.map((p) => new Date(p.end).getTime()));

const highestPhaseIn = (phases: ILeaguePhase[], state: PhaseState): number | null => {
  const numbers = phases.filter((p) => p.state === state).map((p) => p.phase);
  return numbers.length > 0 ? Math.max(...numbers) : null;
};

export const getLeaguePhases = async (league: ILeagueDoc): Promise<ILeaguePhases> => {
  const states = await LeaguePhaseState.find({ leagueSlug: league.slug }).lean().exec();
  const stateOf = new Map(states.map((s) => [s.phase, s.state]));
  const phases = [...(league.phases ?? [])]
    .sort((a, b) => a.phase - b.phase)
    .map((p) => ({ phase: p.phase, start: p.start, end: p.end, state: stateOf.get(p.phase) ?? 'NOT_STARTED' }));

  // Only a phase inside its window is being played: the next phase turns ACTIVE when the one before
  // ends, which can be before its window starts, and a phase stays ACTIVE until its transition runs
  const now = Date.now();
  const playingPhases = phases.filter((p) => new Date(p.start).getTime() <= now && now < new Date(p.end).getTime());

  return {
    leagueSlug: league.slug,
    displayName: league.displayName,
    activePhase: highestPhaseIn(playingPhases, 'ACTIVE'),
    leaderboardPhase: highestPhaseIn(phases, 'COMPLETED'),
    phases,
  };
};

// The competitive league the lobby shows: the settings' primary league. Without one, of the scored
// leagues with a phase schedule, the one with an active phase, else the one whose schedule ended last.
// Several leagues can share a schedule (S3 Competitive and S3 Pro Division), so only the primary
// league picks one of them reliably. Null when no league has a schedule
export const getCurrentCompetitiveLeaguePhases = async (): Promise<ILeaguePhases | null> => {
  const primary = await getPrimaryLeaguePhases();
  if (primary) return primary;

  const leagues = (await League.find({ 'phases.0': { $exists: true } }).exec()).filter(hasSchedule);
  const candidates = await Promise.all(leagues.map(getLeaguePhases));
  const byLatestEnd = candidates.sort((a, b) => lastEnd(b) - lastEnd(a));
  return byLatestEnd.find((c) => c.activePhase !== null) ?? byLatestEnd[0] ?? null;
};

// The league the settings name as primaryLeague. Null when they name none or it does not exist
export const getPrimaryLeaguePhases = async (): Promise<ILeaguePhases | null> => {
  const settings = await getSettingsBySlug(SERVER_SETTINGS_SLUG);
  const league = settings?.primaryLeague ? await League.findOne({ slug: settings.primaryLeague }).exec() : null;
  return league ? getLeaguePhases(league) : null;
};

export interface IPhaseFilter {
  leagueSlug: string;
  // The phase's authored start and end, null when the league has no such phase
  window: { start: Date; end: Date } | null;
}

// A website phase filter (feed, stats) covers one phase of the named league. The
// window is null when the league has no such phase. An unknown league is an error
export const getPhaseFilter = async (phase: number, leagueSlug: string | undefined): Promise<IPhaseFilter> => {
  if (!leagueSlug) throw new ApiError(httpStatus.BAD_REQUEST, 'A phase filter needs the league it belongs to');
  const league = await League.findOne({ slug: leagueSlug }, { phases: 1 }).lean().exec();
  if (!league) throw new ApiError(httpStatus.NOT_FOUND, `League not found: ${leagueSlug}`);
  const schedule = league.phases?.find((p) => p.phase === phase);
  return { leagueSlug, window: schedule ? { start: new Date(schedule.start), end: new Date(schedule.end) } : null };
};

type PhaseSchedule = Pick<ILeagueDoc, 'displayName' | 'slug' | 'phases'>;

// A league with a phase schedule can be queued, and its tomes submitted, only during a phase. The breaks
// between phases let runs finish before the phase transition gives out shards. A league without a
// schedule is always open. `action` completes "can no longer ..." when the last phase has been played
export const assertLeagueIsInPhase = (league: PhaseSchedule, now: Date, action = 'be queued'): void => {
  const phases = league.phases ?? [];
  if (phases.length === 0) return;

  const time = now.getTime();
  const inPhase = phases.some((p) => new Date(p.start).getTime() <= time && time < new Date(p.end).getTime());
  if (inPhase) return;

  const leagueName = league.displayName ?? league.slug;
  const next = phases
    .filter((p) => new Date(p.start).getTime() > time)
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())[0];
  const message = next
    ? `'${leagueName}' is between phases, phase ${next.phase} starts in ${formatDuration(new Date(next.start).getTime() - time)}`
    : `'${leagueName}' has played its last phase and can no longer ${action}`;
  throw new ApiError(httpStatus.PRECONDITION_FAILED, message);
};
