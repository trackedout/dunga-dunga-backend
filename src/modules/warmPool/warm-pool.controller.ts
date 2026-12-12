import httpStatus from 'http-status';
import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import * as warmPoolService from './warm-pool.service';

export const getStatus = catchAsync(async (_req: Request, res: Response) => {
  res.send(await warmPoolService.getWarmPoolStatus());
});

export const createRequest = catchAsync(async (req: Request, res: Response) => {
  const request = await warmPoolService.createWarmPoolRequest(req.body);
  res.status(httpStatus.CREATED).send(request);
});

export const cancelRequest = catchAsync(async (req: Request, res: Response) => {
  res.send(await warmPoolService.cancelWarmPoolRequest(req.params['id'] as string));
});
