import Claim from '../claim/claim.model';
import Config from '../config/config.model';
import Event from '../event/event.model';
import { slugFilterForRunType } from '../league/league.service';

const FEED_CACHE_TTL_MS = 10_000;
const feedCache = new Map<string, { result: unknown; expiresAt: number }>();
const feedInflight = new Map<string, Promise<FeedResult>>();

export interface FeedOptions {
  limit?: number;
  page?: number;
  runType?: string;
  outcome?: string;
  difficulty?: string | string[];
  player?: string;
  phase?: number;
  hasEvent?: string | string[];
}

export interface FeedSubEvent {
  id: string;
  eventName: string;
  artifactCode?: string;
  createdAt: string;
}

export interface FeedItem {
  id: string;
  eventName: string;
  player: string;
  runId: string | null;
  difficulty: string | null;
  runType: string | null;
  createdAt: string;
  server: string;
  runStartedAt?: string;
  artifactCode?: string;
  artifactPickup?: string;
  subEvents: FeedSubEvent[];
  runInfo?: {
    dungeon: string | null;
    difficulty: string | null;
    runType: string | null;
    startTime: number | null;
    endTime: number | null;
    datapackVersion: string | null;
    killer: string | null;
  };
  deathMessage?: string | null;
}

export interface FeedResult {
  results: FeedItem[];
  page: number;
  limit: number;
  totalPages: number;
  totalResults: number;
}

const SUB_EVENT_NAMES = ['clank-maxclank-reached'];

export async function getFeed(options: FeedOptions = {}): Promise<FeedResult> {
  const cacheKey = JSON.stringify(options);
  const cached = feedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result as FeedResult;

  const inflight = feedInflight.get(cacheKey);
  if (inflight) return inflight;

  const promise = _fetchFeed(options, cacheKey);
  feedInflight.set(cacheKey, promise);
  promise.finally(() => feedInflight.delete(cacheKey));
  return promise;
}

async function _fetchFeed(options: FeedOptions, cacheKey: string): Promise<FeedResult> {
  const limit = Math.min(options.limit ?? 30, 100);
  const page = Math.max(options.page ?? 1, 1);
  const skip = (page - 1) * limit;

  // Build claim match filter
  const matchStage: Record<string, unknown> = {
    'metadata.run-id': { $exists: true, $ne: '' },
  };
  if (options.player) matchStage['player'] = { $regex: options.player, $options: 'i' };

  // Phase filter: look up start/end times from configs and force competitive run type
  if (options.phase != null) {
    const entity = `phase-${options.phase}`;
    const phaseDocs = await Config.find({ entity, key: { $in: ['start-time', 'end-time'] } }).lean();
    const startDoc = phaseDocs.find((d) => d.key === 'start-time');
    const endDoc = phaseDocs.find((d) => d.key === 'end-time');
    if (startDoc) matchStage['createdAt'] = { ...((matchStage['createdAt'] as object) ?? {}), $gte: new Date(startDoc.value) };
    if (endDoc) matchStage['createdAt'] = { ...((matchStage['createdAt'] as object) ?? {}), $lte: new Date(endDoc.value) };
    // Phase filter always restricts to competitive (do2-s2-comp) runs
    matchStage['metadata.slug'] = 'do2-s2-comp';
  } else if (options.runType) {
    // Accept both short codes and full names; normalise to the canonical slug.
    matchStage['metadata.slug'] = await slugFilterForRunType(options.runType);
  }
  if (options.outcome === 'win') matchStage['metadata.game-won'] = 'true';
  if (options.outcome === 'loss' || options.outcome === 'invalid') {
    matchStage['metadata.game-won'] = { $ne: 'true' };
    matchStage['metadata.end-time'] = { $exists: true };
  }
  if (options.difficulty) {
    const difficulties = Array.isArray(options.difficulty) ? options.difficulty : [options.difficulty];
    matchStage['metadata.difficulty'] = difficulties.length === 1 ? difficulties[0] : { $in: difficulties };
  }

  const needsGameStartedLookup = options.outcome === 'loss' || options.outcome === 'invalid';
  const gameStartedLookup = {
    $lookup: {
      from: 'events',
      let: { runId: '$metadata.run-id' },
      pipeline: [
        { $match: { $expr: { $and: [{ $eq: ['$metadata.run-id', '$$runId'] }, { $eq: ['$name', 'game-started'] }] } } },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: '_gs',
    },
  };
  const gameStartedFilter = options.outcome === 'invalid' ? { $match: { _gs: { $size: 0 } } } : { $match: { _gs: { $not: { $size: 0 } } } };

  const [totalResults, docs] = await Promise.all([
    needsGameStartedLookup ? Claim.countDocuments(matchStage) : Claim.countDocuments(matchStage),
    Claim.aggregate([
      { $match: matchStage },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit * 3 }, // oversample to account for filtered-out invalidated runs
      ...(needsGameStartedLookup ? [gameStartedLookup, gameStartedFilter, { $unset: '_gs' }] : []),
      ...(options.hasEvent ? (() => {
        const events = Array.isArray(options.hasEvent) ? options.hasEvent : [options.hasEvent];
        return events.flatMap((ev, i) => [
          {
            $lookup: {
              from: 'events',
              let: { runId: '$metadata.run-id' },
              pipeline: [
                { $match: { $expr: { $and: [{ $eq: ['$metadata.run-id', '$$runId'] }, { $eq: ['$name', ev] }] } } },
                { $limit: 1 },
                { $project: { _id: 1 } },
              ],
              as: `_he${i}`,
            },
          },
          { $match: { [`_he${i}`]: { $not: { $size: 0 } } } },
          { $unset: `_he${i}` },
        ]);
      })() : []),
      { $limit: limit },
      // Look up all relevant events for this run
      {
        $lookup: {
          from: 'events',
          let: { runId: '$metadata.run-id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$metadata.run-id', '$$runId'] },
                    {
                      $or: [
                        { $in: ['$name', ['game-started', 'game-won', 'game-lost', 'player-died', ...SUB_EVENT_NAMES]] },
                        { $regexMatch: { input: '$name', regex: '^pickups-' } },
                      ],
                    },
                  ],
                },
              },
            },
            { $sort: { createdAt: 1 } },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                name: 1,
                createdAt: { $dateToString: { format: '%Y-%m-%dT%H:%M:%S.%LZ', date: '$createdAt' } },
                artifactCode: { $ifNull: ['$metadata.artifact', '$metadata.artifact-id'] },
                killer: '$metadata.killer',
                killerType: '$metadata.killer-type',
                deathMessage: '$metadata.death-message',
              },
            },
          ],
          as: '_events',
        },
      },
      { $unset: 'metadata.discord-message-id' },
      {
        $project: {
          _id: 0,
          id: { $toString: '$_id' },
          player: 1,
          server: '$claimant',
          runId: '$metadata.run-id',
          difficulty: '$metadata.difficulty',
          runType: {
            $let: {
              vars: { rt: '$metadata.slug' },
              in: {
                $switch: {
                  branches: [
                    { case: { $eq: ['$$rt', 'do2-s2-practice'] }, then: 'p' },
                    { case: { $in: ['$$rt', ['do2-s1-comp', 'do2-s2-comp']] }, then: 'c' },
                    { case: { $eq: ['$$rt', 'do2-s2-hardcore'] }, then: 'h' },
                  ],
                  default: '$$rt',
                },
              },
            },
          },
          createdAt: { $dateToString: { format: '%Y-%m-%dT%H:%M:%S.%LZ', date: '$createdAt' } },
          // Derive outcome event name from game-won metadata
          eventName: {
            $cond: {
              if: { $eq: ['$metadata.game-won', 'true'] },
              then: 'game-won',
              else: {
                $cond: {
                  if: { $gt: ['$metadata.end-time', null] },
                  then: {
                    $cond: {
                      // Invalidated: claim is invalid and game never started
                      if: {
                        $and: [
                          { $eq: ['$state', 'invalid'] },
                          {
                            $eq: [{ $size: { $filter: { input: '$_events', cond: { $eq: ['$$this.name', 'game-started'] } } } }, 0],
                          },
                        ],
                      },
                      then: 'game-invalidated',
                      else: 'game-lost',
                    },
                  },
                  else: 'game-started',
                },
              },
            },
          },
          runStartedAt: {
            $let: {
              vars: {
                startedEvt: {
                  $first: {
                    $filter: { input: '$_events', cond: { $eq: ['$$this.name', 'game-started'] } },
                  },
                },
              },
              in: '$$startedEvt.createdAt',
            },
          },
          subEvents: {
            $map: {
              input: {
                $filter: { input: '$_events', cond: { $in: ['$$this.name', SUB_EVENT_NAMES] } },
              },
              as: 'e',
              in: {
                id: '$$e.id',
                eventName: '$$e.name',
                artifactCode: '$$e.artifactCode',
                createdAt: '$$e.createdAt',
              },
            },
          },
          artifactPickup: {
            $getField: {
              field: 'name',
              input: {
                $first: {
                  $filter: {
                    input: '$_events',
                    as: 'e',
                    cond: {
                      $and: [{ $regexMatch: { input: '$$e.name', regex: '^pickups-' } }, { $ne: ['$$e.name', 'pickups-compass'] }],
                    },
                  },
                },
              },
            },
          },
          runInfo: {
            dungeon: '$claimant',
            difficulty: '$metadata.difficulty',
            runType: {
              $switch: {
                branches: [
                  { case: { $eq: ['$metadata.slug', 'do2-s2-practice'] }, then: 'p' },
                  { case: { $in: ['$metadata.slug', ['do2-s1-comp', 'do2-s2-comp']] }, then: 'c' },
                  { case: { $eq: ['$metadata.slug', 'do2-s2-hardcore'] }, then: 'h' },
                ],
                default: '$metadata.slug',
              },
            },
            startTime: {
              $cond: {
                if: { $gt: ['$metadata.start-time', null] },
                then: { $toInt: '$metadata.start-time' },
                else: null,
              },
            },
            endTime: {
              $cond: {
                if: { $gt: ['$metadata.end-time', null] },
                then: { $toInt: '$metadata.end-time' },
                else: null,
              },
            },
            datapackVersion: '$metadata.datapack-version',
            killer: { $ifNull: ['$metadata.killer', null] },
          },
          deathMessage: {
            $let: {
              vars: {
                deathEvt: {
                  $first: { $filter: { input: '$_events', as: 'e', cond: { $eq: ['$$e.name', 'player-died'] } } },
                },
              },
              in: '$$deathEvt.deathMessage',
            },
          },
        },
      },
    ]),
  ]);

  const totalPages = Math.ceil(totalResults / limit);
  const result = { results: docs as FeedItem[], page, limit, totalPages, totalResults };
  feedCache.set(cacheKey, { result, expiresAt: Date.now() + FEED_CACHE_TTL_MS });
  return result;
}

export interface RunDetailEvent {
  name: string;
  createdAt: string;
  count?: number;
  metadata?: Record<string, string>;
}

export interface RunDetail {
  runId: string;
  player: string;
  runType: string | null;
  difficulty: string | null;
  outcome: 'win' | 'loss' | 'in-progress' | 'invalidated';
  invalidationReason: string | null;
  artifactFound: string | null;
  cardsPlayed: string[];
  cardsBought: string[];
  durationSeconds: number | null;
  startTime: string | null;
  endTime: string | null;
  server: string;
  datapackVersion: string | null;
  // The world the dungeon loaded and the snapshot it loaded it from, written by
  // the dungeon instance. Absent on runs that predate them
  world: string | null;
  snapshot: string | null;
  killer: string | null;
  maxClankReached: boolean;
  events: RunDetailEvent[];
  scores: Array<{ key: string; value: number; diff: number }>;
  claimCreatedAt: string | null;
  instanceJoinedAt: string | null;
}

export async function getRunById(runId: string): Promise<RunDetail | null> {
  const [events, claim] = await Promise.all([
    Event.find({ 'metadata.run-id': runId }).sort({ createdAt: 1 }).lean(),
    Claim.findOne({ 'metadata.run-id': runId }).lean(),
  ]);

  if (!events.length) return null;

  const first = events[0]!;
  const player: string = first.player ?? '';

  // Derive from any event's metadata (they share run metadata)
  const allMeta = (e: typeof first) => e.metadata as unknown as Record<string, string>;

  // Find the richest metadata (game-won/lost events tend to have end-time)
  const richMeta = events.reduce((best, e) => {
    const m = allMeta(e);
    return m['end-time'] ? m : best;
  }, allMeta(first));

  const rawRunType = richMeta['slug'] ?? null;
  const runTypeMap: Record<string, string> = { 'do2-s2-practice': 'p', 'do2-s1-comp': 'c', 'do2-s2-comp': 'c', 'do2-s2-hardcore': 'h' };
  const runType = rawRunType ? (runTypeMap[rawRunType] ?? rawRunType) : null;
  const claimMetaRaw = claim ? (claim.metadata as unknown as Record<string, string>) : null;
  const difficulty = richMeta['difficulty'] ?? claimMetaRaw?.['difficulty'] ?? null;
  const runMetadataValue = (key: string): string | null =>
    claimMetaRaw?.[key] ?? events.map((e) => allMeta(e)[key]).find(Boolean) ?? null;
  const startTimeSec = richMeta['start-time']
    ? parseInt(richMeta['start-time'], 10)
    : claimMetaRaw?.['start-time']
      ? parseInt(claimMetaRaw['start-time'], 10)
      : null;
  const endTimeSec = richMeta['end-time']
    ? parseInt(richMeta['end-time'], 10)
    : claimMetaRaw?.['end-time']
      ? parseInt(claimMetaRaw['end-time'], 10)
      : null;
  const durationSeconds = startTimeSec && endTimeSec ? endTimeSec - startTimeSec : null;
  const killer = richMeta['killer'] ?? null;

  const hasWon = events.some((e) => e.name === 'game-won');
  const hasLost = events.some((e) => e.name === 'game-lost');
  const hasStarted = events.some((e) => e.name === 'game-started');
  const claimMeta = claim ? (claim.metadata as unknown as Record<string, string>) : null;
  const outcome: RunDetail['outcome'] = hasWon
    ? 'win'
    : hasLost
      ? 'loss'
      : claimMeta?.['game-won'] === 'true'
        ? 'win'
        : !hasStarted && claim?.state === 'invalid'
          ? 'invalidated'
          : claimMeta?.['end-time']
            ? 'loss'
            : 'in-progress';
  const invalidationReason = outcome === 'invalidated' ? ((claim as any)?.stateReason ?? null) : null;

  const artifactEvt = events.find((e) => e.name === 'gamestate-player-artifact-submitted');
  const artifactMeta = artifactEvt ? (artifactEvt.metadata as unknown as Record<string, string>) : null;
  const artifactFound = artifactMeta ? (artifactMeta['artifact'] ?? artifactMeta['artifact-id'] ?? null) : null;

  const cardsPlayed = [...new Set(events.filter((e) => e.name.startsWith('card-played-')).map((e) => e.name.replace('card-played-', '')))];

  const cardsBought = [...new Set(events.filter((e) => e.name.startsWith('card-bought-')).map((e) => e.name.replace('card-bought-', '')))];

  const maxClankReached = events.some((e) => e.name === 'clank-maxclank-reached');

  const startEvt = events.find((e) => e.name === 'game-started');
  const startTime =
    startEvt?.createdAt.toISOString() ??
    (claimMetaRaw?.['start-time'] ? new Date(parseInt(claimMetaRaw['start-time'], 10) * 1000).toISOString() : null) ??
    events[0]?.createdAt.toISOString() ??
    null;
  const endEvt = events.find((e) => e.name === 'game-won' || e.name === 'game-lost');
  const endTime =
    endEvt?.createdAt.toISOString() ??
    (claimMetaRaw?.['end-time'] ? new Date(parseInt(claimMetaRaw['end-time'], 10) * 1000).toISOString() : null) ??
    (claim ? ((claim.updatedAt as Date | undefined)?.toISOString() ?? null) : null);

  const server = (claim?.claimant as string | undefined) ?? first.server ?? '';

  const INTERNAL_PREFIXES = [
    'spam-',
    'entity-testing-',
    'entity-controller-',
    'dungeon-setup-',
    'datapack-setup-',
    'dev-',
    'dropper-room-',
    'gamestate-game-',
    'card-count-on-join',
    'card-visibility-updated',
    'proxy-ping',
    'server-online',
    'joined-server',
    'joined-network',
    'joined-queue',
    'player-seen',
    'evokers-',
    'player-actions-egg-hunt-',
    'player-actions-locate-',
    'player-actions-yeti-',
    'player-actions-trick',
    'player-actions-treat',
    'player-actions-dungeon-masters',
    'player-actions-found-',
    'player-actions-reached-',
    'player-actions-rusty-',
    'player-actions-door-bomb',
    'player-actions-key-level-',
    'embers-dropped',
    'embers-released',
    'treasure-dropped',
    'treasure-released',
  ];
  const isInternal = (name: string) => INTERNAL_PREFIXES.some((p) => name.startsWith(p));

  const eventList: RunDetailEvent[] = events
    .filter((e) => e.name !== 'score-modified' && !isInternal(e.name))
    .map((e) => {
      const meta = e.metadata as unknown as Record<string, string>;
      const entry: RunDetailEvent = { name: e.name, createdAt: e.createdAt.toISOString() };
      if ((e as any).count != null) entry.count = (e as any).count;
      if (meta && Object.keys(meta).length) entry.metadata = meta;
      return entry;
    });

  const scores = events
    .filter((e) => e.name === 'score-modified')
    .map((e) => {
      const m = e.metadata as unknown as Record<string, string>;
      return { key: m['score-key'] ?? '', value: parseInt(m['score-new-value'] ?? '0', 10), diff: parseInt(m['score-diff'] ?? '0', 10) };
    });

  return {
    runId,
    player,
    runType,
    difficulty,
    outcome,
    invalidationReason,
    artifactFound,
    cardsPlayed,
    cardsBought,
    durationSeconds,
    startTime,
    endTime,
    server,
    datapackVersion: claimMetaRaw?.['datapack-version'] ?? null,
    world: runMetadataValue('world'),
    snapshot: runMetadataValue('snapshot'),
    killer,
    maxClankReached,
    events: eventList,
    scores,
    claimCreatedAt: claim?.createdAt ? (claim.createdAt as Date).toISOString() : null,
    instanceJoinedAt: events.find((e) => e.name === 'card-count-on-join')?.createdAt.toISOString() ?? null,
  };
}
