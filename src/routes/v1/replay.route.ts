import httpStatus from 'http-status';
import express, { Request, Response, Router } from 'express';
import { validate } from '../../modules/validate';
import { catchAsync } from '../../modules/utils';
import { listReplays, recordReplay } from '../../modules/replay/replay.service';
import * as replayValidation from '../../modules/replay/replay.validation';

const router: Router = express.Router();

router
  .route('/')
  .get(
    validate(replayValidation.listReplays),
    catchAsync(async (req: Request, res: Response) => {
      const { player, league, runId, limit } = req.query as Record<string, string | undefined>;
      res.send(await listReplays({ player, league, runId, ...(limit ? { limit: Number(limit) } : {}) }));
    })
  )
  .post(
    validate(replayValidation.recordReplay),
    catchAsync(async (req: Request, res: Response) => {
      res.status(httpStatus.CREATED).send(await recordReplay({ ...req.body, startedAt: new Date(req.body.startedAt) }));
    })
  );

export default router;

/**
 * @swagger
 * tags:
 *   name: Replays
 *   description: ServerReplay recordings of dungeon runs, one per player of a run, stored in the cluster's backups bucket
 */

/**
 * @swagger
 * /replays:
 *   get:
 *     summary: List recordings, the latest first
 *     operationId: listReplays
 *     tags: [Replays]
 *     parameters:
 *       - in: query
 *         name: player
 *         schema:
 *           type: string
 *       - in: query
 *         name: league
 *         schema:
 *           type: string
 *       - in: query
 *         name: runId
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       "200":
 *         description: OK
 *   post:
 *     summary: Record a recording a dungeon uploaded
 *     description: >
 *       The backend links it to the run whose ID the player's events on the server carried while it recorded,
 *       and to the claim and league of that run.
 *       Recording a key again replaces its record
 *     operationId: recordReplay
 *     tags: [Replays]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [server, player, bucket, key, bytes, startedAt, durationMs]
 *             properties:
 *               server:
 *                 type: string
 *                 example: d700
 *               player:
 *                 type: string
 *               bucket:
 *                 type: string
 *                 example: tracked-out-backups
 *               key:
 *                 type: string
 *                 example: replays/do2-s3/2026-12-12/d700/4Ply-2026-12-12--17-02-11.mcpr
 *               bytes:
 *                 type: integer
 *               startedAt:
 *                 type: string
 *                 format: date-time
 *               durationMs:
 *                 type: integer
 *               world:
 *                 type: string
 *                 example: do2-s3
 *     responses:
 *       "201":
 *         description: Recorded
 */
