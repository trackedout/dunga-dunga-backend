// What players read about phases. Times are relative, players are in many time zones

const MINUTE_MS = 60 * 1000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

const plural = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;

export const formatDuration = (ms: number): string => {
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes < 1) return 'less than a minute';
  if (minutes < MINUTES_PER_HOUR) return plural(minutes, 'minute');
  const hours = Math.round(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_PER_DAY) return plural(hours, 'hour');
  return plural(Math.round(hours / HOURS_PER_DAY), 'day');
};

interface PhaseWindow {
  phase: number;
  start: string;
  end: string;
}

const untilTime = (iso: string, now: Date): number => new Date(iso).getTime() - now.getTime();

export const phaseEndedMessage = (leagueName: string, ended: number, next: PhaseWindow | undefined, now: Date): string => {
  if (!next) return `[${leagueName}] Phase ${ended} has ended, that was the last phase of the season`;
  const opensIn = untilTime(next.start, now);
  if (opensIn <= 0) return `[${leagueName}] Phase ${ended} has ended`;
  return `[${leagueName}] Phase ${ended} has ended. Queueing is closed until phase ${next.phase} starts in ${formatDuration(opensIn)}`;
};

export const phaseOpenedMessage = (leagueName: string, opened: PhaseWindow, now: Date): string =>
  `[${leagueName}] Phase ${opened.phase} has started and ends in ${formatDuration(untilTime(opened.end, now))}`;

export const phaseResultsMessage = (leagueName: string, completed: number, isLastPhase: boolean): string =>
  isLastPhase
    ? `[${leagueName}] The final standings are in, see the leaderboard in the lobby`
    : `[${leagueName}] The standings of phase ${completed} are in, see the leaderboard in the lobby`;

export const shardsGivenMessage = (leagueName: string, shards: number, phase: number): string =>
  `You got +${shards} shards for phase ${phase} of ${leagueName}`;
