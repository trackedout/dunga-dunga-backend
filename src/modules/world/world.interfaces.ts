import { Model, Document } from 'mongoose';
import { ILeagueAsset, ILeagueMinecraft, ILeagueResourcePack, WorldSource } from '../league/league.interfaces';

// A world is the place leagues play in. Several leagues can play one world
// (do2-s2-comp, do2-s2-practice and do2-s2-hardcore all play do2-s2). It owns
// the dungeon routing key (its slug, which replaces the league's
// server.dungeonType), its storage, how it is built, and every server asset.
// Assets are world-only: a custom mod set means a separate world.

// Persistent build servers
export type BuildServer = 'builders' | 'builders2';

export interface IWorldStorage {
  // 'restic': restore the world's own latest restic snapshot from
  // tracked-out-sandboxes-<env>/<slug>. A missing snapshot fails the instance.
  // 's3-zip': pull a prebuilt dungeon world zip from the backups bucket
  source: WorldSource;
  // Only used when source is 's3-zip': a full "s3://bucket/key" URI or a key
  // relative to the backups bucket. Unset keeps the legacy per-dungeon-type prefix
  zip?: string;
}

// The world to bootstrap from on first launch, restic copy within the sandbox
// bucket. `snapshotId` defaults to "latest". Unset forks the "_base" repo
export interface IWorldForkFrom {
  world: string;
  snapshotId?: string;
}

export interface IWorld {
  // Also the dungeon-type / queue-routing key of the dungeons playing this world
  slug: string;
  // Set: a persistent build server owns the world, so on-demand s4xx sandboxes
  // are refused (a second writer would diverge from the server's snapshot).
  // Unset: the world is built in on-demand sandboxes
  buildServer?: BuildServer;
  // Players allowed to build, besides the owners of the leagues playing the world
  builders?: string[];
  idleTimeoutMinutes?: number;
  forkFrom?: IWorldForkFrom;
  storage: IWorldStorage;
  // Claim routing filters
  claimFilters: Record<string, string[]>;
  minecraft: ILeagueMinecraft;
  // Datapacks layered onto this world, in order
  datapacks: ILeagueAsset[];
  // Mods installed on this world's servers (agronet is just one entry)
  mods: ILeagueAsset[];
  resourcePack: ILeagueResourcePack;
}

export interface IWorldDoc extends IWorld, Document {
  createdAt: Date;
  updatedAt: Date;
}

export interface IWorldModel extends Model<IWorldDoc> {}

// What container entrypoints read from a server-spec endpoint. The shape is
// the one the league `server` block had, so the entrypoints keep working:
// dungeonType is the world slug, worldSource and worldZip come from the storage
export interface IServerSpec {
  dungeonType: string;
  claimFilters: Record<string, string[]>;
  worldSource: WorldSource;
  worldZip?: string;
  minecraft: ILeagueMinecraft;
  datapacks: ILeagueAsset[];
  mods: ILeagueAsset[];
  resourcePack: ILeagueResourcePack;
}
