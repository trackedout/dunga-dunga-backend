import httpStatus from 'http-status';
import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import * as settingsService from './settings.service';

export const getAllSettings = catchAsync(async (_req: Request, res: Response) => {
  res.send({ results: await settingsService.getAllSettings() });
});

export const getSettingsBySlug = catchAsync(async (req: Request, res: Response) => {
  const settings = await settingsService.getSettingsBySlug(req.params['slug'] as string);
  if (!settings) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'Settings not found' });
    return;
  }
  res.send(settings);
});

export const upsertSettings = catchAsync(async (req: Request, res: Response) => {
  res.status(httpStatus.OK).send(await settingsService.upsertSettings(req.body));
});
