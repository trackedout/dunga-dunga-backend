import httpStatus from 'http-status';
import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import * as leagueService from './league.service';
import * as leaguePhases from './league.phases';
import LeaguePhaseTransition from './league-phase-transition.model';
import { checkPhaseTransitions, defaultTransitionDeps, retryPhaseTransitions } from './league.phase-automation';

// GET /leagues returns ALL leagues (not just active). The lobby + agronet
// caches resolve leagues by slug/runTypeId and must see completed leagues so
// old-season decks still render and old claims still map to a mode. Playability
// is gated separately (at queue time), not by omitting the league here.
export const getActiveLeagues = catchAsync(async (_req: Request, res: Response) => {
  const leagues = await leagueService.getAllLeagues();
  res.send({ results: leagues });
});

// GET /ember/leagues is the public, read-only view of every league (all states,
// drafts included so staff test runs still render their badge) for the website
export const getPublicLeagues = catchAsync(async (_req: Request, res: Response) => {
  const leagues = await leagueService.getAllLeagues();
  res.send({
    results: leagues.map(({ slug, displayName, description, group, display, state, world, phases, joinPolicy }) => ({ slug, displayName, description, group, display, state, world, phases, joinPolicy })),
  });
});

export const getLeagueBySlug = catchAsync(async (req: Request, res: Response) => {
  const league = await leagueService.getLeagueBySlug(req.params['slug'] as string);
  if (!league) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
    return;
  }
  res.send(league);
});

// GET /leagues/:slug/server-spec — the authoritative runtime provisioning spec
// for a league's servers (dungeon/sandbox). Container entrypoints fetch this by
// slug and drive world source, MC version, datapacks, mods, and resource pack
// directly from it. The spec is the league's world (dungeonType is the world
// slug); a league without a world returns its deprecated `server` block. Returns
// just the spec so the entrypoint contract stays minimal and doesn't depend on
// unrelated league internals (items/trades/deck).
export const getServerSpec = catchAsync(async (req: Request, res: Response) => {
  const league = await leagueService.getLeagueBySlug(req.params['slug'] as string);
  if (!league) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
    return;
  }
  const spec = await leagueService.getServerSpec(league);
  if (!spec) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'World not found' });
    return;
  }
  res.send(spec);
});

// GET /leagues/:slug/phases — the league's phase schedule with each phase's state
export const getPhases = catchAsync(async (req: Request, res: Response) => {
  const league = await leagueService.getLeagueBySlug(req.params['slug'] as string);
  if (!league) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
    return;
  }
  res.send(await leaguePhases.getLeaguePhases(league));
});

export const transitionPhases = catchAsync(async (req: Request, res: Response) => {
  const slug = req.params['slug'] as string;
  const league = await leagueService.getLeagueBySlug(slug);
  if (!league) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
    return;
  }

  let retried = 0;
  if (req.body?.retry) {
    retried = await retryPhaseTransitions(slug);
  } else {
    await checkPhaseTransitions(defaultTransitionDeps(), slug);
  }
  const transitions = await LeaguePhaseTransition.find({ leagueSlug: slug }).sort({ fromPhase: 1 }).lean().exec();
  res.send({ leagueSlug: slug, retried, transitions });
});

// GET /leagues/phases/current — the phases of the competitive league the lobby shows
export const getCurrentPhases = catchAsync(async (_req: Request, res: Response) => {
  const phases = await leaguePhases.getCurrentCompetitiveLeaguePhases();
  if (!phases) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'No scored league has a phase schedule' });
    return;
  }
  res.send(phases);
});

// GET /leagues/phases/primary — the phases of the settings' primaryLeague, which the proxy advertises
export const getPrimaryPhases = catchAsync(async (_req: Request, res: Response) => {
  const phases = await leaguePhases.getPrimaryLeaguePhases();
  if (!phases) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'The settings name no primary league' });
    return;
  }
  res.send(phases);
});

export const upsertLeague = catchAsync(async (req: Request, res: Response) => {
  const league = await leagueService.upsertLeague(req.body);
  res.status(httpStatus.OK).send(league);
});
