import express, { Router } from 'express';
import docsRoute from './swagger.route';
import eventRoute from './event.route';
import cardRoute from './card.route';
import itemRoute from './item.route';
import scoreRoute from './score.route';
import claimRoute from './claim.route';
import tasksRoute from './tasks.route';
import statusRoute from './status.route';
import configRoute from './config.route';
import instanceRoute from './instance.route';
import serverRoute from './server.route';
import partyRoute from './party.route';
import leagueRoute from './league.route';
import worldRoute from './world.route';
import settingsRoute from './settings.route';
import catalogRoute from './catalog.route';
import leaderboardRoute from './leaderboard.route';
import warmPoolRoute from './warm-pool.route';
import replayRoute from './replay.route';
import config from '../../config/config';

const router = express.Router();

interface IRoute {
  path: string;
  route: Router;
}

const defaultIRoute: IRoute[] = [
  {
    path: '/events',
    route: eventRoute,
  },
  {
    path: '/inventory',
    route: cardRoute,
  },
  {
    path: '/scores',
    route: scoreRoute,
  },
  {
    path: '/claims',
    route: claimRoute,
  },
  {
    path: '/storage',
    route: itemRoute,
  },
  {
    path: '/tasks',
    route: tasksRoute,
  },
  {
    path: '/status',
    route: statusRoute,
  },
  {
    path: '/configs',
    route: configRoute,
  },
  {
    path: '/instances',
    route: instanceRoute,
  },
  {
    path: '/servers',
    route: serverRoute,
  },
  {
    path: '/parties',
    route: partyRoute,
  },
  {
    path: '/leagues',
    route: leagueRoute,
  },
  {
    path: '/worlds',
    route: worldRoute,
  },
  {
    path: '/settings',
    route: settingsRoute,
  },
  {
    path: '/catalog',
    route: catalogRoute,
  },
  {
    path: '/leaderboard',
    route: leaderboardRoute,
  },
  {
    path: '/warm-pool',
    route: warmPoolRoute,
  },
  {
    path: '/replays',
    route: replayRoute,
  },
];

const devIRoute: IRoute[] = [
  // IRoute available only in development mode
  {
    path: '/docs',
    route: docsRoute,
  },
];

defaultIRoute.forEach((route) => {
  router.use(route.path, route.route);
});

/* istanbul ignore next */
if (config.env === 'development') {
  devIRoute.forEach((route) => {
    router.use(route.path, route.route);
  });
}

export default router;
