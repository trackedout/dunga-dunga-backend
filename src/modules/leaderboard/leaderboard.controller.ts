import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import pick from '../utils/pick';
import { getLeaderboard } from './leaderboard.service';

export const getLeaderboardHandler = catchAsync(async (req: Request, res: Response) => {
  const { league } = pick(req.query, ['league']) as { league: string };
  res.send(await getLeaderboard(league));
});
