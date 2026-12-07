import mongoose from 'mongoose';
import worker from './worker';
import config from './config/config';
import logger from './modules/logger/logger';
import { withContext } from './modules/logger';
import { checkPhaseTransitions } from './modules/league/league.phase-automation';

function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function runWorker() {
  worker
    .run()
    .then(async () => {
      await sleep(5000);
      runWorker();
    })
    .catch(async (err) => {
      logger.error('Error running background worker:', err);
      await sleep(5000);
      runWorker();
    });
}

// Phase transitions run on their own loop, so a slow step of the worker above (dungeon health checks
// that retry, recon) does not delay the end of a phase, and a failing transition does not stop the worker
async function runPhaseTransitions() {
  try {
    await withContext('check-phase-transitions', () => checkPhaseTransitions());
  } catch (err) {
    logger.error('Error checking phase transitions:', err);
  }
  await sleep(5000);
  runPhaseTransitions();
}

mongoose.connect(config.mongoose.url).then(() => {
  logger.info('Connected to MongoDB');

  runWorker();
  runPhaseTransitions();
});

const exitHandler = () => {
  process.exit(1);
};

const unexpectedErrorHandler = (error: string) => {
  logger.error(error);
  exitHandler();
};

process.on('uncaughtException', unexpectedErrorHandler);
process.on('unhandledRejection', unexpectedErrorHandler);

process.on('SIGTERM', () => {
  logger.info('SIGTERM received');
});
