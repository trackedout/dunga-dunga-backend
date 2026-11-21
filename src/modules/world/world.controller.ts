import httpStatus from 'http-status';
import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import * as worldService from './world.service';

export const getWorlds = catchAsync(async (_req: Request, res: Response) => {
  const worlds = await worldService.getAllWorlds();
  res.send({ results: worlds });
});

export const getWorldBySlug = catchAsync(async (req: Request, res: Response) => {
  const world = await worldService.getWorldBySlug(req.params['slug'] as string);
  if (!world) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'World not found' });
    return;
  }
  res.send(world);
});

// GET /worlds/:slug/server-spec — what container entrypoints read, see
// GET /leagues/:slug/server-spec. dungeonType is the world slug
export const getServerSpec = catchAsync(async (req: Request, res: Response) => {
  const world = await worldService.getWorldBySlug(req.params['slug'] as string);
  if (!world) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'World not found' });
    return;
  }
  res.send(worldService.toServerSpec(world));
});

// GET /worlds/:slug/builder-allowlist — the owners of the leagues playing the
// world, then the world's builders
export const getBuilderAllowlist = catchAsync(async (req: Request, res: Response) => {
  const world = await worldService.getWorldBySlug(req.params['slug'] as string);
  if (!world) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'World not found' });
    return;
  }
  const names = await worldService.getBuilderNames(world);
  res.send(names.map((name) => ({ name })));
});

export const upsertWorld = catchAsync(async (req: Request, res: Response) => {
  const world = await worldService.upsertWorld(req.body);
  res.status(httpStatus.OK).send(world);
});
