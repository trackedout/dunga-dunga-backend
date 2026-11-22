import httpStatus from 'http-status';
import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import * as catalogService from './catalog.service';

export const getAllCatalogs = catchAsync(async (_req: Request, res: Response) => {
  res.send({ results: await catalogService.getAllCatalogs() });
});

export const getCatalogBySlug = catchAsync(async (req: Request, res: Response) => {
  const catalog = await catalogService.getCatalogBySlug(req.params['slug'] as string);
  if (!catalog) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'Catalog not found' });
    return;
  }
  res.send(catalog);
});

export const upsertCatalog = catchAsync(async (req: Request, res: Response) => {
  res.status(httpStatus.OK).send(await catalogService.upsertCatalog(req.body));
});
