import httpStatus from 'http-status';
import express, { Request, Response, Router } from 'express';
import { validate } from '../../modules/validate';
import { catchAsync } from '../../modules/utils';
import { getServerRoutes, recordServerAddress } from '../../modules/server/server-address.service';
import * as serverAddressValidation from '../../modules/server/server-address.validation';

const router: Router = express.Router();

router.route('/routes').get(
  catchAsync(async (_req: Request, res: Response) => {
    res.send(await getServerRoutes());
  })
);

router.route('/:name/address').put(
  validate(serverAddressValidation.recordAddress),
  catchAsync(async (req: Request, res: Response) => {
    await recordServerAddress(req.params['name'] as string, req.body.address);
    res.status(httpStatus.NO_CONTENT).send();
  })
);

export default router;

/**
 * @swagger
 * tags:
 *   name: Servers
 *   description: Where ECS-backed servers can be reached
 */

/**
 * @swagger
 * /servers/routes:
 *   get:
 *     summary: Where the proxy reaches the ECS-backed servers that are up
 *     description: >
 *       Fargate dungeons that registered and have a reported address, and sandboxes that launch or run. The proxy
 *       registers each name at its task's IP, so it does not go through the name's endpoint
 *     operationId: getServerRoutes
 *     tags: [Servers]
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   name:
 *                     type: string
 *                     example: d700
 *                   host:
 *                     type: string
 *                     example: 172.31.27.245
 *                   port:
 *                     type: integer
 *                     example: 25565
 */

/**
 * @swagger
 * /servers/{name}/address:
 *   put:
 *     summary: Record the private IP of an ECS-backed server
 *     description: The job-scheduler reports it when a launch gets its task's IP, and again on every endpoint resync
 *     operationId: recordServerAddress
 *     tags: [Servers]
 *     parameters:
 *       - in: path
 *         name: name
 *         required: true
 *         schema:
 *           type: string
 *         example: d700
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - address
 *             properties:
 *               address:
 *                 type: string
 *                 example: 172.31.27.245
 *     responses:
 *       "204":
 *         description: Recorded
 *       "400":
 *         description: Not an ECS-backed server name or not an IPv4 address
 */
