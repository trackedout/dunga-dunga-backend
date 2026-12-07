import express, { Express } from 'express';
import helmet from 'helmet';
import { inHTMLData } from 'xss-filters';
import ExpressMongoSanitize from 'express-mongo-sanitize';
import compression from 'compression';
import cors from 'cors';
import httpStatus from 'http-status';
import config from './config/config';
import { morgan } from './modules/logger';
import { ApiError, errorConverter, errorHandler } from './modules/errors';
import feedRoute from './routes/v1/feed.route';
import playerRoute from './routes/v1/player.route';
import overviewRoute from './routes/v1/overview.route';
import killersRoute from './routes/v1/killers.route';
import cardStatsRoute from './routes/v1/card-stats.route';
import statsRoute from './routes/v1/stats.route';
import phasesRoute from './routes/v1/phases.route';
import leaderboardRoute from './routes/v1/leaderboard.route';
import { feedController } from './modules/feed';
import { leagueController } from './modules/league';
import { catalogController } from './modules/catalog';
import { eventController } from './modules/event';
import { scoreController } from './modules/score';

const ALLOWED_ORIGINS = config.publicCorsOrigins ?? [];

const app: Express = express();

console.log('Config:', config);

app.use(morgan.successHandler);
app.use(morgan.errorHandler);

app.use(helmet());
app.use(
  cors({
    origin: ALLOWED_ORIGINS.length > 0 ? ALLOWED_ORIGINS : false,
    methods: ['GET'],
  })
);
app.use(express.json({ limit: '10kb' }));
app.use(compression() as any);

// XSS sanitization
const xssClean = (obj: unknown): unknown => {
  if (typeof obj === 'string') return inHTMLData(obj).trim();
  if (Array.isArray(obj)) return obj.map(xssClean);
  if (obj && typeof obj === 'object') return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, xssClean(v)]));
  return obj;
};
app.use((req, _res, next) => {
  Object.assign(req.query, xssClean({ ...req.query }));
  next();
});

// MongoDB operator injection sanitization
app.use((req, _res, next) => {
  Object.assign(req.query, ExpressMongoSanitize.sanitize({ ...req.query }));
  next();
});

app.use('/ember/feed', feedRoute);
app.use('/ember/runs/:runId', feedController.getRunHandler);
app.use('/ember/players', playerRoute);
app.use('/ember/overview', overviewRoute);
app.use('/ember/killers', killersRoute);
app.use('/ember/card-stats', cardStatsRoute);
app.use('/ember/stats', statsRoute);
app.use('/ember/phases', phasesRoute);
app.use('/ember/leaderboard', leaderboardRoute);
app.get('/ember/leagues', leagueController.getPublicLeagues);
app.get('/ember/catalog/:slug', catalogController.getCatalogBySlug);
app.get('/ember/events/names', eventController.getEventNames);
app.get('/ember/scoreboards/names', scoreController.getScoreboardNames);

app.use((_req, _res, next) => {
  next(new ApiError(httpStatus.NOT_FOUND, 'Not found'));
});

app.use(errorConverter);
app.use(errorHandler);

export default app;
