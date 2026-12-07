import express, { Router } from 'express';
import { validate } from '../../modules/validate';
import { leaderboardController, leaderboardValidation } from '../../modules/leaderboard';

const router: Router = express.Router();

router.route('/').get(validate(leaderboardValidation.getLeaderboard), leaderboardController.getLeaderboardHandler);

export default router;

/**
 * @swagger
 * tags:
 *   name: Leaderboard
 *   description: The competitive standings of a league, per phase and in total
 */

/**
 * @swagger
 * /leaderboard:
 *   get:
 *     summary: Get the leaderboard of a league
 *     description: >
 *       Ranks the players of phases 1..leaderboardPhase by tomes submitted, like the lobby leaderboard.
 *       Players with equal tomes in a phase share its points, players with equal totals share a rank.
 *       Excluded players are left out. leaderboardPhase is the highest completed phase, null before the first ends.
 *     operationId: leaderboardGet
 *     tags: [Leaderboard]
 *     parameters:
 *       - in: query
 *         name: league
 *         required: true
 *         schema:
 *           type: string
 *         description: League slug
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 leagueSlug:
 *                   type: string
 *                 displayName:
 *                   type: string
 *                 leaderboardPhase:
 *                   type: integer
 *                   nullable: true
 *                 activePhase:
 *                   type: integer
 *                   description: Omitted between phases
 *                 phases:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       phase:
 *                         type: integer
 *                       start:
 *                         type: string
 *                         format: date-time
 *                       end:
 *                         type: string
 *                         format: date-time
 *                 players:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       rank:
 *                         type: integer
 *                       player:
 *                         type: string
 *                       totalPoints:
 *                         type: integer
 *                       perPhase:
 *                         type: object
 *                         description: Keyed by phase number. Phases the player did not score in are absent
 *                         additionalProperties:
 *                           type: object
 *                           properties:
 *                             points:
 *                               type: integer
 *                             tomesSubmitted:
 *                               type: integer
 *                             runs:
 *                               type: integer
 *                             wins:
 *                               type: integer
 *       "400":
 *         description: The league has no tomes scoring
 *       "404":
 *         description: League not found
 */
