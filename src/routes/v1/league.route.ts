import express, { Router } from 'express';
import { validate } from '../../modules/validate';
import { leagueController, leagueValidation, sandboxController } from '../../modules/league';

const router: Router = express.Router();

router
  .route('/')
  .get(leagueController.getActiveLeagues)
  .post(validate(leagueValidation.upsertLeague), leagueController.upsertLeague);

router
  .route('/sandbox/update')
  .post(sandboxController.updateSandboxFromEvent);

router
  .route('/sandbox/active')
  .get(sandboxController.getActiveSandboxes);

router
  .route('/phases/current')
  .get(leagueController.getCurrentPhases);

router
  .route('/phases/primary')
  .get(leagueController.getPrimaryPhases);

router
  .route('/:slug')
  .get(validate(leagueValidation.getLeagueBySlug), leagueController.getLeagueBySlug);

router
  .route('/:slug/phases')
  .get(validate(leagueValidation.getLeagueBySlug), leagueController.getPhases);

router
  .route('/:slug/phases/transition')
  .post(validate(leagueValidation.transitionPhases), leagueController.transitionPhases);

router
  .route('/:slug/server-spec')
  .get(validate(leagueValidation.getLeagueBySlug), leagueController.getServerSpec);

router
  .route('/:slug/sandbox')
  .get(validate(leagueValidation.getLeagueBySlug), sandboxController.getSandboxInstance);

router
  .route('/:slug/sandbox/launch')
  .post(validate(leagueValidation.getLeagueBySlug), sandboxController.launchSandbox);

router
  .route('/:slug/sandbox/stop')
  .post(validate(leagueValidation.getLeagueBySlug), sandboxController.stopSandbox);

router
  .route('/:slug/builder-allowlist')
  .get(validate(leagueValidation.getLeagueBySlug), sandboxController.getBuilderAllowlist);

export default router;

/**
 * @swagger
 * tags:
 *   name: Leagues
 *   description: League management
 */

/**
 * @swagger
 * /leagues:
 *   get:
 *     summary: Get all active leagues
 *     description: Returns a list of all active league configurations.
 *     operationId: leaguesGet
 *     tags: [Leagues]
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
 *                     $ref: '#/components/schemas/League'
 *
 *   post:
 *     summary: Create or update a league
 *     description: Upsert a league configuration by slug.
 *     operationId: leaguesPost
 *     tags: [Leagues]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/League'
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/League'
 */

/**
 * @swagger
 * /leagues/sandbox/update:
 *   post:
 *     summary: Update sandbox instance state (internal)
 *     description: Called by job-scheduler to update sandbox state after ECS task changes.
 *     operationId: sandboxUpdate
 *     tags: [Leagues]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               slot:
 *                 type: string
 *               state:
 *                 type: string
 *                 enum: [LAUNCHING, RUNNING, STOPPING, STOPPED]
 *               taskArn:
 *                 type: string
 *               privateIp:
 *                 type: string
 *     responses:
 *       "200":
 *         description: Updated
 *       "404":
 *         description: No instance for slot
 */

/**
 * @swagger
 * /leagues/{slug}:
 *   get:
 *     summary: Get a league by slug
 *     description: Returns a specific league configuration.
 *     operationId: leaguesSlugGet
 *     tags: [Leagues]
 *     parameters:
 *       - in: path
 *         name: slug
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
 *               $ref: '#/components/schemas/League'
 *       "404":
 *         description: Not found
 */

/**
 * @swagger
 * /leagues/phases/current:
 *   get:
 *     summary: Get the phases of the current competitive league
 *     description: >
 *       Of the scored leagues with a phase schedule, returns the one with an active
 *       phase, else the one whose schedule ended last. The schedule is authored on the
 *       league, each phase's state is runtime state.
 *     operationId: leaguePhasesCurrent
 *     tags: [Leagues]
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeaguePhases'
 *       "404":
 *         description: No scored league has a phase schedule
 */

/**
 * @swagger
 * /leagues/phases/primary:
 *   get:
 *     summary: Get the phases of the primary league
 *     description: The phases of the league the settings name as primaryLeague, which the proxy advertises in the server list
 *     operationId: leaguePhasesPrimary
 *     tags: [Leagues]
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeaguePhases'
 *       "404":
 *         description: The settings name no primary league, or it does not exist
 */

/**
 * @swagger
 * /leagues/{slug}/phases:
 *   get:
 *     summary: Get a league's phases
 *     description: The league's phase schedule with the state of each phase.
 *     operationId: leaguePhases
 *     tags: [Leagues]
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
 *               $ref: '#/components/schemas/LeaguePhases'
 *       "404":
 *         description: League not found
 */

/**
 * @swagger
 * /leagues/{slug}/phases/transition:
 *   post:
 *     summary: End the league's phases that are over
 *     description: >
 *       Runs the phase transition check for this league now instead of waiting for the worker.
 *       Repeating it is safe, a phase ends once. With `retry` the transitions that ran out of
 *       attempts are put back to running first. Returns every transition record of the league.
 *     operationId: transitionLeaguePhases
 *     tags: [Leagues]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               retry:
 *                 type: boolean
 *     responses:
 *       "200":
 *         description: OK
 *       "404":
 *         description: League not found
 */

/**
 * @swagger
 * /leagues/{slug}/server-spec:
 *   get:
 *     summary: Get the authoritative server provisioning spec for a league
 *     description: >
 *       Returns the spec of the league's world (worldSource, worldZip, minecraft
 *       version, datapacks[], mods[], resourcePack, claimFilters), with dungeonType
 *       set to the world slug. A league without a world returns its deprecated
 *       `server` block. Container entrypoints fetch this by slug to drive world
 *       seeding and asset downloads.
 *     operationId: leagueServerSpec
 *     tags: [Leagues]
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
 *         description: League or world not found
 */

/**
 * @swagger
 * /leagues/{slug}/sandbox:
 *   get:
 *     summary: Get sandbox instance for a league
 *     description: Returns the active sandbox instance for the given league.
 *     operationId: leagueSandboxGet
 *     tags: [Leagues]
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
 *               $ref: '#/components/schemas/LeagueSandboxInstance'
 *       "404":
 *         description: No active sandbox instance
 */

/**
 * @swagger
 * /leagues/{slug}/sandbox/launch:
 *   post:
 *     summary: Launch a sandbox build server for a league
 *     description: Allocates a slot and schedules an ECS task to start the sandbox.
 *     operationId: leagueSandboxLaunch
 *     tags: [Leagues]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "202":
 *         description: Accepted (launching)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeagueSandboxInstance'
 *       "404":
 *         description: League or world not found
 *       "409":
 *         description: >
 *           The world is built on a persistent build server. The body names it in
 *           `buildServer` so the client can transfer the player there
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 code:
 *                   type: integer
 *                 message:
 *                   type: string
 *                 buildServer:
 *                   type: string
 *                   enum: [builders, builders2]
 */

/**
 * @swagger
 * /leagues/{slug}/sandbox/stop:
 *   post:
 *     summary: Stop a sandbox build server for a league
 *     description: Schedules the ECS task for termination.
 *     operationId: leagueSandboxStop
 *     tags: [Leagues]
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: Stopping
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeagueSandboxInstance'
 *       "404":
 *         description: No active sandbox instance
 */

/**
 * @swagger
 * /leagues/{slug}/builder-allowlist:
 *   get:
 *     summary: Get builder allowlist for a league
 *     description: Returns the whitelist of players allowed to join the league's build server, which is the league owner, then the builders of its world
 *     operationId: leagueBuilderAllowlist
 *     tags: [Leagues]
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
 *                 properties:
 *                   name:
 *                     type: string
 *       "404":
 *         description: League or world not found
 */
