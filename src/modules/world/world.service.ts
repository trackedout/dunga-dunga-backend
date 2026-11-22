import httpStatus from 'http-status';
import World from './world.model';
import ApiError from '../errors/ApiError';
import League from '../league/league.model';
import { IServerSpec, IWorld, IWorldDoc } from './world.interfaces';

// A persistent build server produces one world's snapshot, so two worlds on one
// server would have two writers
const assertBuildServerIsFree = async (world: IWorld): Promise<void> => {
  if (!world.buildServer) return;
  const other = await World.findOne({ buildServer: world.buildServer, slug: { $ne: world.slug } }).exec();
  if (other) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `Build server '${world.buildServer}' already builds world '${other.slug}'; a build server can have only one world`
    );
  }
};

// The posted document replaces the stored one: an optional field that is left out
// is cleared, not kept from the previous version
const OPTIONAL_FIELDS = ['buildServer', 'builders', 'idleTimeoutMinutes', 'forkFrom'] as const;

export const upsertWorld = async (world: IWorld): Promise<IWorldDoc> => {
  await assertBuildServerIsFree(world);
  const existing = await World.findOne({ slug: world.slug }).exec();
  if (existing) {
    OPTIONAL_FIELDS.forEach((field) => existing.set(field, undefined));
    existing.set(world);
    await existing.save();
    return existing;
  }
  return World.create(world);
};

export const getWorldBySlug = async (slug: string): Promise<IWorldDoc | null> => {
  return World.findOne({ slug }).exec();
};

export const getAllWorlds = async (): Promise<IWorldDoc[]> => {
  return World.find({}).exec();
};

// The spec container entrypoints read: the world's assets with the slug as the
// dungeon type and the storage under the names the entrypoints expect. Values are
// passed through as stored, never filled in
export const toServerSpec = (world: IWorldDoc): IServerSpec => {
  const { slug, storage, claimFilters, minecraft, datapacks, mods, resources, resourcePack } = world.toJSON();
  return {
    dungeonType: slug,
    claimFilters,
    worldSource: storage.source,
    ...(storage.zip && { worldZip: storage.zip }),
    minecraft,
    datapacks,
    mods,
    resources,
    resourcePack,
  };
};

// Minecraft player names are case-insensitive
export const isBuilder = (world: IWorldDoc, playerName: string): boolean => {
  const name = playerName.toLowerCase();
  return (world.builders ?? []).some((builder) => builder.toLowerCase() === name);
};

// Owners of the leagues playing the world, then the world's own builders, without duplicates
export const getBuilderNames = async (world: IWorldDoc): Promise<string[]> => {
  const leagues = await League.find({ world: world.slug }).select({ owner: 1 }).lean().exec();
  const owners = leagues.map((league) => league.owner);
  return [...new Set([...owners, ...(world.builders ?? [])])];
};
