import express, { Router } from 'express';
import { validate } from '../../modules/validate';
import { catalogController, catalogValidation } from '../../modules/catalog';

const router: Router = express.Router();

router
  .route('/')
  .get(catalogController.getAllCatalogs)
  .post(validate(catalogValidation.upsertCatalog), catalogController.upsertCatalog);

router
  .route('/:slug')
  .get(validate(catalogValidation.getCatalogBySlug), catalogController.getCatalogBySlug);

export default router;

/**
 * @swagger
 * tags:
 *   name: Catalog
 *   description: The resolved cards, artifacts, items and lobby of each league, authored in the specs repo
 */

/**
 * @swagger
 * /catalog:
 *   get:
 *     summary: Get the catalog of every league
 *     operationId: catalogGet
 *     tags: [Catalog]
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
 *                     $ref: '#/components/schemas/Catalog'
 *
 *   post:
 *     summary: Create or replace the catalog of a league
 *     description: The league must exist. The document replaces the stored one.
 *     operationId: catalogPost
 *     tags: [Catalog]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/Catalog'
 *     responses:
 *       "200":
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Catalog'
 *       "400":
 *         description: Invalid, or the league does not exist
 */

/**
 * @swagger
 * /catalog/{slug}:
 *   get:
 *     summary: Get the catalog of a league
 *     operationId: catalogSlugGet
 *     tags: [Catalog]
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
 *               $ref: '#/components/schemas/Catalog'
 *       "404":
 *         description: Not found
 */
