import express, { Router } from 'express';
import { validate } from '../../modules/validate';
import { settingsController, settingsValidation } from '../../modules/settings';

const router: Router = express.Router();

router
  .route('/')
  .get(settingsController.getAllSettings)
  .post(validate(settingsValidation.upsertSettings), settingsController.upsertSettings);

router
  .route('/:slug')
  .get(validate(settingsValidation.getSettingsBySlug), settingsController.getSettingsBySlug);

export default router;

/**
 * @swagger
 * tags:
 *   name: Settings
 *   description: Network-wide settings, authored in the leagues repo
 */

/**
 * @swagger
 * /settings:
 *   get:
 *     summary: Get all settings documents
 *     description: The network reads the one with slug `server`.
 *     operationId: settingsGet
 *     tags: [Settings]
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
 *                     $ref: '#/components/schemas/Settings'
 *
 *   post:
 *     summary: Create or replace a settings document
 *     description: Every league and world the settings name must exist.
 *     operationId: settingsPost
 *     tags: [Settings]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/Settings'
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Settings'
 *       "400":
 *         description: Invalid, or names a league or world that does not exist
 */

/**
 * @swagger
 * /settings/{slug}:
 *   get:
 *     summary: Get a settings document by slug
 *     operationId: settingsSlugGet
 *     tags: [Settings]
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
 *               $ref: '#/components/schemas/Settings'
 *       "404":
 *         description: Not found
 */
