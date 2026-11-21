import express, { Router } from 'express';
import { validate } from '../../modules/validate';
import { worldController, worldValidation } from '../../modules/world';

const router: Router = express.Router();

router
  .route('/')
  .get(worldController.getWorlds)
  .post(validate(worldValidation.upsertWorld), worldController.upsertWorld);

router
  .route('/:slug')
  .get(validate(worldValidation.getWorldBySlug), worldController.getWorldBySlug);

router
  .route('/:slug/server-spec')
  .get(validate(worldValidation.getWorldBySlug), worldController.getServerSpec);

router
  .route('/:slug/builder-allowlist')
  .get(validate(worldValidation.getWorldBySlug), worldController.getBuilderAllowlist);

export default router;

/**
 * @swagger
 * tags:
 *   name: Worlds
 *   description: Worlds, the places leagues play in
 */

/**
 * @swagger
 * /worlds:
 *   get:
 *     summary: Get all worlds
 *     description: Returns every world configuration.
 *     operationId: worldsGet
 *     tags: [Worlds]
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 results:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/World'
 *
 *   post:
 *     summary: Create or update a world
 *     description: >
 *       Upsert a world configuration by slug. The document replaces the stored one,
 *       so an optional field that is left out is cleared. Every field a server
 *       needs is required: storage (with zip for s3-zip), claimFilters, minecraft
 *       (version and protocol), datapacks, mods and resourcePack. "None" is
 *       explicit: {} for claimFilters, [] for datapacks and mods, and an object
 *       with only none set to true for resourcePack. A build server can have only
 *       one world, a second one is refused with 409.
 *     operationId: worldsPost
 *     tags: [Worlds]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/World'
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/World'
 *       "400":
 *         description: A required field is missing or partial
 *       "409":
 *         description: The build server already builds another world
 */

/**
 * @swagger
 * /worlds/{slug}:
 *   get:
 *     summary: Get a world by slug
 *     description: Returns a specific world configuration.
 *     operationId: worldsSlugGet
 *     tags: [Worlds]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema:
 *           type: string
 *         description: World slug
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/World'
 *       "404":
 *         description: Not found
 */

/**
 * @swagger
 * /worlds/{slug}/server-spec:
 *   get:
 *     summary: Get the server provisioning spec for a world
 *     description: >
 *       Returns what container entrypoints read: dungeonType (the world slug),
 *       worldSource and worldZip (from the storage), claimFilters, minecraft,
 *       datapacks, mods and resourcePack.
 *     operationId: worldServerSpec
 *     tags: [Worlds]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeagueServer'
 *       "404":
 *         description: World not found
 */

/**
 * @swagger
 * /worlds/{slug}/builder-allowlist:
 *   get:
 *     summary: Get the builder allowlist for a world
 *     description: >
 *       Returns the whitelist of players allowed to join the world's build server:
 *       the owners of the leagues playing the world, then the world's builders.
 *     operationId: worldBuilderAllowlist
 *     tags: [Worlds]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/LeagueBuilderAllowlistEntry'
 *       "404":
 *         description: World not found
 */
