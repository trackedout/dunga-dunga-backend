import Claim from '../claim/claim.model';
import { ClaimTypes } from '../claim/claim.interfaces';
import Event from '../event/event.model';
import logger from '../logger/logger';
import Replay from './replay.model';

const DEFAULT_LIST_LIMIT = 50;

export interface NewReplay {
  server: string;
  player: string;
  bucket: string;
  key: string;
  bytes: number;
  startedAt: Date;
  durationMs: number;
  world?: string;
}

export interface ReplayFilter {
  player?: string | undefined;
  league?: string | undefined;
  runId?: string | undefined;
  limit?: number;
}

// The run a recording shows. Agronet puts the run ID on every event of the run, and a player in a dungeon sends
// one at least every 15 seconds. It loads the run ID of its claim before the player arrives, the latest event of
// the recording's time has it
async function findRunId({ server, player, startedAt, durationMs }: NewReplay): Promise<string | undefined> {
  const event = await Event.findOne({
    server,
    player,
    createdAt: { $gte: startedAt, $lte: new Date(startedAt.getTime() + durationMs) },
    'metadata.run-id': { $exists: true },
  })
    .sort({ createdAt: -1 })
    .select('metadata')
    .exec();
  return event?.metadata?.get('run-id');
}

// The run fields of a recording: its run ID, and the claim and league of the run when it was played for a claim
async function findRun(replay: NewReplay) {
  const runId = await findRunId(replay);
  if (!runId) {
    logger.warn(
      `No event of ${replay.player} on ${replay.server} tells the run of the replay that started at ${replay.startedAt.toISOString()}`
    );
    return {};
  }
  const claim = await Claim.findOne({ type: ClaimTypes.DUNGEON, 'metadata.run-id': runId }).exec();
  return claim ? { runId, claimId: claim.id, league: claim.metadata?.get('slug') } : { runId };
}

// Records an uploaded recording. A dungeon that uploads a recording again replaces the record of its key
export async function recordReplay(replay: NewReplay) {
  const run = await findRun(replay);
  return Replay.findOneAndUpdate({ key: replay.key }, { $set: { ...replay, ...run } }, { upsert: true, returnDocument: 'after' }).exec();
}

// The latest recordings first
export async function listReplays({ player, league, runId, limit = DEFAULT_LIST_LIMIT }: ReplayFilter) {
  const filter = {
    ...(player ? { player } : {}),
    ...(league ? { league } : {}),
    ...(runId ? { runId } : {}),
  };
  return Replay.find(filter).sort({ startedAt: -1 }).limit(limit).exec();
}
