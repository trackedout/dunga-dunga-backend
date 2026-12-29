import Claim from '../claim/claim.model';
import { ClaimTypes } from '../claim/claim.interfaces';
import { NewCreatedScore } from '../score/score.interfaces';
import { getMapValue } from '../utils';
import logger from '../logger/logger';

// Set on the claim of a run once a league event handler has reset the run's scores (e.g. a hardcore death).
// The dungeon still holds the scoreboard from before the reset and uploads it again when the player leaves,
// so every later upload of that run would undo the reset
const SCORES_RESET_KEY = 'scores-reset';

type RunResetLookup = (runId: string) => Promise<boolean>;

export async function markRunScoresReset(runId: string): Promise<void> {
  await Claim.updateOne(
    { type: ClaimTypes.DUNGEON, 'metadata.run-id': runId },
    { $set: { [`metadata.${SCORES_RESET_KEY}`]: 'true' } }
  ).exec();
}

async function isRunScoresReset(runId: string): Promise<boolean> {
  const claim = await Claim.exists({ type: ClaimTypes.DUNGEON, 'metadata.run-id': runId, [`metadata.${SCORES_RESET_KEY}`]: 'true' }).exec();
  return claim !== null;
}

// Drops the scores a run uploads after a league event handler reset that run's scores
export async function dropScoresOfResetRuns(
  scores: NewCreatedScore[],
  isRunReset: RunResetLookup = isRunScoresReset
): Promise<NewCreatedScore[]> {
  const runIds = [...new Set(scores.map(runIdOf).filter((runId): runId is string => Boolean(runId)))];
  const resetRunIds = new Set<string>();
  for (const runId of runIds) {
    if (await isRunReset(runId)) {
      resetRunIds.add(runId);
    }
  }

  const kept = scores.filter((score) => !resetRunIds.has(runIdOf(score) ?? ''));
  if (kept.length < scores.length) {
    logger.info(
      `Dropping ${scores.length - kept.length} scores of ${scores[0]!.player}, runs ${[...resetRunIds].join(', ')} had their scores reset`
    );
  }
  return kept;
}

function runIdOf(score: NewCreatedScore): string | undefined {
  return getMapValue<string>(score.metadata, 'run-id');
}
