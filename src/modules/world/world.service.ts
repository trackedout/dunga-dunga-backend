import World from './world.model';
import League from '../league/league.model';
import { IServerSpec, IWorld, IWorldDoc } from './world.interfaces';

export const upsertWorld = async (world: IWorld): Promise<IWorldDoc> => {
  const existing = await World.findOne({ slug: world.slug }).exec();
  if (existing) {
    Object.assign(existing, world);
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
// dungeon type and the storage under the names the entrypoints expect
export const toServerSpec = (world: IWorldDoc): IServerSpec => {
  const { slug, storage, claimFilters, minecraft, datapacks, mods, resourcePack } = world.toJSON();
  return {
    dungeonType: slug,
    claimFilters,
    worldSource: storage.source,
    ...(storage.zip && { worldZip: storage.zip }),
    minecraft,
    datapacks,
    mods,
    resourcePack,
  };
};

// Owners of the leagues playing the world, then the world's own builders, without duplicates
export const getBuilderNames = async (world: IWorldDoc): Promise<string[]> => {
  const leagues = await League.find({ world: world.slug }).select({ owner: 1 }).lean().exec();
  const owners = leagues.map((league) => league.owner);
  return [...new Set([...owners, ...(world.builders ?? [])])];
};
