import { EmbedBuilder, WebhookClient } from 'discord.js';
import logger from '../logger/logger';

// Always the latest standings, so phase ends link to it instead of posting them
export const LEADERBOARD_URL = 'https://ember.trackedout.org/leaderboard';

const USERNAME = 'Dunga-Dunga';

export interface PhaseAnnouncement {
  title: string;
  description?: string;
  url?: string;
  colour?: number | undefined;
}

interface PhaseWindow {
  phase: number;
  start: string;
  end: string;
}

// Discord shows these in each reader's own time zone: "in 2 days (Sunday, 21 December 2026 21:00)"
const discordTime = (iso: string): string => {
  const unixSeconds = Math.floor(new Date(iso).getTime() / 1000);
  return `<t:${unixSeconds}:R> (<t:${unixSeconds}:F>)`;
};

export const phaseStartedAnnouncement = (leagueName: string, started: PhaseWindow, isFirstPhase: boolean, colour?: number): PhaseAnnouncement =>
  isFirstPhase
    ? { title: `${leagueName} has started`, description: `Phase ${started.phase} ends ${discordTime(started.end)}`, colour }
    : { title: `${leagueName}: Phase ${started.phase} has started`, description: `Ends ${discordTime(started.end)}`, colour };

export const phaseEndedAnnouncement = (
  leagueName: string,
  ended: number,
  next: PhaseWindow | undefined,
  now: Date,
  colour?: number
): PhaseAnnouncement => {
  const leaderboard = `Standings: ${LEADERBOARD_URL}`;
  if (!next) {
    return { title: `${leagueName} is over`, description: `Phase ${ended} was the last phase\n${leaderboard}`, url: LEADERBOARD_URL, colour };
  }
  const hasBreak = new Date(next.start).getTime() > now.getTime();
  const breakLine = hasBreak ? `Queueing is closed until phase ${next.phase} starts ${discordTime(next.start)}\n` : '';
  return { title: `${leagueName}: Phase ${ended} has ended`, description: `${breakLine}${leaderboard}`, url: LEADERBOARD_URL, colour };
};

// DISCORD_PHASE_WEBHOOK_URLS is a comma-separated list, every webhook gets every announcement
export const parseWebhookUrls = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url.length > 0);

let webhooks: WebhookClient[] | null = null;

const phaseWebhooks = (): WebhookClient[] => {
  if (webhooks === null) {
    webhooks = parseWebhookUrls(process.env['DISCORD_PHASE_WEBHOOK_URLS']).map((url) => new WebhookClient({ url }));
    logger.info(`[phase-discord] ${webhooks.length} phase webhooks configured`);
  }
  return webhooks;
};

// A failing webhook is logged by its position, its URL holds its token
export async function announceOnDiscord(announcement: PhaseAnnouncement): Promise<void> {
  const embed = new EmbedBuilder().setTitle(announcement.title);
  if (announcement.description) embed.setDescription(announcement.description);
  if (announcement.url) embed.setURL(announcement.url);
  if (announcement.colour !== undefined) embed.setColor(announcement.colour);

  const results = await Promise.allSettled(phaseWebhooks().map((webhook) => webhook.send({ username: USERNAME, embeds: [embed] })));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      logger.error(`[phase-discord] Phase webhook ${index + 1} failed: ${result.reason?.message ?? result.reason}`);
    }
  });
}
