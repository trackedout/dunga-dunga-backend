import League from './league.model';
import LeaguePhaseState from './league-phase.model';
import { ILeagueDoc } from './league.interfaces';
import { PhaseState } from './league-phase.interfaces';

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

  return {
    leagueSlug: league.slug,
    displayName: league.displayName,
    activePhase: highestPhaseIn(phases, 'ACTIVE'),
    leaderboardPhase: highestPhaseIn(phases, 'COMPLETED'),
    phases,
  };
};

// The competitive league the lobby shows: of the scored leagues with a phase
// schedule, the one with an active phase, else the one whose schedule ended last.
// Null when no league has a schedule
export const getCurrentCompetitiveLeaguePhases = async (): Promise<ILeaguePhases | null> => {
  const leagues = (await League.find({ 'phases.0': { $exists: true } }).exec()).filter(hasSchedule);
  const candidates = await Promise.all(leagues.map(getLeaguePhases));
  const byLatestEnd = candidates.sort((a, b) => lastEnd(b) - lastEnd(a));
  return byLatestEnd.find((c) => c.activePhase !== null) ?? byLatestEnd[0] ?? null;
};
