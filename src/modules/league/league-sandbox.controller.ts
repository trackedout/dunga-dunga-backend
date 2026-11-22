import httpStatus from 'http-status';
import { Request, Response } from 'express';
import catchAsync from '../utils/catchAsync';
import { Task } from '../task';
import * as leagueService from './league.service';
import * as sandboxService from './league-sandbox.service';
import * as worldService from '../world/world.service';
import LeagueSandbox from './league-sandbox.model';
import logger from '../logger/logger';

const scheduleJob = (args: string[]) =>
  Task.create({
    type: 'run-job',
    arguments: args,
    server: 'job-scheduler',
    state: 'SCHEDULED',
    sourceIP: '127.0.0.1',
  });

export const getSandboxInstance = catchAsync(async (req: Request, res: Response) => {
  const slug = req.params['slug'] as string;
  const instance = await sandboxService.getSandboxByLeague(slug);
  if (!instance) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'No active sandbox instance' });
    return;
  }
  res.send(instance);
});

export const launchSandbox = catchAsync(async (req: Request, res: Response) => {
  const slug = req.params['slug'] as string;

  const league = await leagueService.getLeagueBySlug(slug);
  if (!league) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
    return;
  }

  const buildServer = await leagueService.getPersistentBuildServer(league);
  if (!buildServer) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'World not found' });
    return;
  }

  // A league whose build world is owned by a persistent build server
  // (builders / builders2) must not get an on-demand sandbox — two writers
  // would diverge from the persistent server's restic snapshot. The body names
  // the server so the client can transfer the player there
  if (buildServer.owned) {
    res.status(httpStatus.CONFLICT).send({
      code: 409,
      message: `League '${slug}' is built on a persistent build server; on-demand sandboxes are disabled`,
      buildServer: buildServer.buildServer,
    });
    return;
  }

  // A sandbox saves the world to the world's restic repo. A world stored as an s3
  // zip is frozen and has no snapshot there, so a sandbox would fail or boot its fork
  // source and save edits nobody plays
  const world = league.world ? await worldService.getWorldBySlug(league.world) : null;
  if (world && world.storage.source !== 'restic') {
    res.status(httpStatus.CONFLICT).send({
      code: 409,
      message: `World '${world.slug}' is stored as ${world.storage.source}, only restic worlds can be edited in a sandbox`,
    });
    return;
  }

  const existing = await sandboxService.getSandboxByLeague(slug);
  if (existing && existing.state !== 'STOPPED') {
    res.send(existing);
    return;
  }

  if (league.world) {
    const worldSandbox = await sandboxService.getActiveSandboxOfWorld(league.world, slug);
    if (worldSandbox) {
      res.status(httpStatus.CONFLICT).send({
        code: 409,
        message: `World '${league.world}' already has a sandbox running for league '${worldSandbox.leagueSlug}'`,
      });
      return;
    }
  }

  const slot = await sandboxService.allocateSlot();
  const instance = await sandboxService.createSandboxInstance(slug, slot);

  const env = process.env['NODE_ENV'] === 'production' ? 'prod' : 'dev';
  const launchArgs = [`launch-ecs-sandbox-${env}`, slot, `league=${slug}`];
  if (league.world) {
    launchArgs.push(`world=${league.world}`);
  }
  await scheduleJob(launchArgs);

  logger.info(`Sandbox launch requested for league ${slug} on slot ${slot}`);
  res.status(httpStatus.ACCEPTED).send(instance);
});

export const stopSandbox = catchAsync(async (req: Request, res: Response) => {
  const slug = req.params['slug'] as string;

  const instance = await sandboxService.getSandboxByLeague(slug);
  if (!instance) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'No active sandbox instance' });
    return;
  }

  await sandboxService.updateSandboxState(slug, { state: 'STOPPING' });

  const env = process.env['NODE_ENV'] === 'production' ? 'prod' : 'dev';
  await scheduleJob([`terminate-ecs-sandbox-${env}`, instance.slot]);

  logger.info(`Sandbox stop requested for league ${slug} (slot ${instance.slot})`);
  res.send({ message: 'Stopping sandbox', slot: instance.slot });
});

export const getBuilderAllowlist = catchAsync(async (req: Request, res: Response) => {
  const slug = req.params['slug'] as string;

  const league = await leagueService.getLeagueBySlug(slug);
  if (!league) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'League not found' });
    return;
  }

  const uniqueNames = await leagueService.getBuilderNames(league);
  if (!uniqueNames) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'World not found' });
    return;
  }

  const whitelist = uniqueNames.map((name) => ({ name }));
  res.send(whitelist);
});

export const getActiveSandboxes = catchAsync(async (_req: Request, res: Response) => {
  const instances = await sandboxService.getActiveInstances();
  res.send(instances);
});

export const updateSandboxFromEvent = catchAsync(async (req: Request, res: Response) => {
  const { slot, state, taskArn, privateIp } = req.body;

  const instance = await LeagueSandbox.findOne({ slot, state: { $ne: 'STOPPED' } }).exec();

  if (!instance) {
    res.status(httpStatus.NOT_FOUND).send({ code: 404, message: 'No instance for slot' });
    return;
  }

  const update: Record<string, string> = {};
  if (state) update['state'] = state;
  if (taskArn) update['taskArn'] = taskArn;
  if (privateIp) update['privateIp'] = privateIp;

  await sandboxService.updateSandboxState(instance.leagueSlug, update);
  res.send({ message: 'Updated', leagueSlug: instance.leagueSlug });
});
