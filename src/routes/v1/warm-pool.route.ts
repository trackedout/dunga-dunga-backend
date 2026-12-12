import express, { Router } from 'express';
import { validate } from '../../modules/validate';
import { warmPoolController, warmPoolValidation } from '../../modules/warmPool';

const router: Router = express.Router();

router.route('/').get(warmPoolController.getStatus);

router.route('/requests').post(validate(warmPoolValidation.createRequest), warmPoolController.createRequest);

router.route('/requests/:id').delete(validate(warmPoolValidation.cancelRequest), warmPoolController.cancelRequest);

export default router;

/**
 * @swagger
 * tags:
 *   name: Warm pool
 *   description: Fargate dungeons kept running before players queue for them
 */

/**
 * @swagger
 * /warm-pool:
 *   get:
 *     summary: Get the warm pools that are up
 *     description: >
 *       Every pool that is up (a phase of a league with a warmPool, or an ad-hoc request) with its target and
 *       dungeons, and the requests that have not ended.
 *     operationId: warmPoolGet
 *     tags: [Warm pool]
 *     responses:
 *       "200":
 *         description: OK
 */

/**
 * @swagger
 * /warm-pool/requests:
 *   post:
 *     summary: Keep dungeons of a world warm for a while
 *     description: >
 *       Keeps `count` unused dungeons of the world from `from` (default now) for `minutes`, or until `until`,
 *       whatever league plays the world. A dungeon a player takes is replaced. It adds to the pools of leagues.
 *     operationId: warmPoolRequestCreate
 *     tags: [Warm pool]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [world, count]
 *             properties:
 *               world: { type: string }
 *               count: { type: integer, minimum: 1, maximum: 20 }
 *               from: { type: string, format: date-time }
 *               minutes: { type: integer, minimum: 1, maximum: 1440 }
 *               until: { type: string, format: date-time }
 *               note: { type: string }
 *     responses:
 *       "201":
 *         description: Created
 */

/**
 * @swagger
 * /warm-pool/requests/{id}:
 *   delete:
 *     summary: Cancel a warm pool request
 *     description: Its unused dungeons are ended by the idle failsafe, a dungeon a player has taken plays on.
 *     operationId: warmPoolRequestCancel
 *     tags: [Warm pool]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       "200":
 *         description: OK
 */
