import express, { Router } from 'express';
import { Request, Response } from 'express';
import httpStatus from 'http-status';
import catchAsync from '../../modules/utils/catchAsync';
import League from '../../modules/league/league.model';
import { getCurrentCompetitiveLeaguePhases, getLeaguePhases } from '../../modules/league/league.phases';

const router: Router = express.Router();

// The phases of ?league=<slug>, or of the current competitive league. The response
// keeps the { activePhase, phases } shape the website reads
router.route('/').get(
  catchAsync(async (req: Request, res: Response) => {
    const slug = typeof req.query['league'] === 'string' ? req.query['league'] : undefined;
    const league = slug ? await League.findOne({ slug }).exec() : null;
    if (slug && !league) {
      res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
      return;
    }

    const phases = league ? await getLeaguePhases(league) : await getCurrentCompetitiveLeaguePhases();
    if (!phases) {
      res.send({ phases: [] });
      return;
    }
    res.send({ ...phases, activePhase: phases.activePhase ?? undefined });
  })
);

export default router;
