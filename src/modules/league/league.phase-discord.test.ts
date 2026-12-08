import { describe, expect, it } from '@jest/globals';
import { LEADERBOARD_URL, parseWebhookUrls, phaseEndedAnnouncement, phaseStartedAnnouncement } from './league.phase-discord';

const now = new Date('2026-01-15T00:00:00Z');
const phase2 = { phase: 2, start: '2026-01-15T01:00:00Z', end: '2026-01-29T01:00:00Z' };

describe('phaseStartedAnnouncement', () => {
  it('names the league when its first phase starts', () => {
    expect(phaseStartedAnnouncement('S3', { ...phase2, phase: 1 }, true)).toEqual({
      title: 'S3 has started',
      description: 'Phase 1 ends <t:1769648400:R> (<t:1769648400:F>)',
      colour: undefined,
    });
  });

  it('names the phase when a later phase starts', () => {
    expect(phaseStartedAnnouncement('S3', phase2, false, 0xff55ff).title).toBe('S3: Phase 2 has started');
  });
});

describe('phaseEndedAnnouncement', () => {
  it('says when queueing opens again after a break', () => {
    expect(phaseEndedAnnouncement('S3', 1, phase2, now).description).toBe(
      `Queueing is closed until phase 2 starts <t:1768438800:R> (<t:1768438800:F>)\nStandings: ${LEADERBOARD_URL}`
    );
  });

  it('only links the standings when the next phase starts straight away', () => {
    expect(phaseEndedAnnouncement('S3', 1, { ...phase2, start: now.toISOString() }, now).description).toBe(`Standings: ${LEADERBOARD_URL}`);
  });

  it('says the season is over after the last phase', () => {
    expect(phaseEndedAnnouncement('S3', 12, undefined, now)).toEqual({
      title: 'S3 is over',
      description: `Phase 12 was the last phase\nStandings: ${LEADERBOARD_URL}`,
      url: LEADERBOARD_URL,
      colour: undefined,
    });
  });
});

describe('parseWebhookUrls', () => {
  it('splits a comma-separated list and drops empty entries', () => {
    expect(parseWebhookUrls(' https://a/1, ,https://b/2,')).toEqual(['https://a/1', 'https://b/2']);
  });

  it('gives no webhooks when the variable is not set', () => {
    expect(parseWebhookUrls(undefined)).toEqual([]);
  });
});
