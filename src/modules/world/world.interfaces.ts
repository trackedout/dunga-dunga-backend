import { Model, Document } from 'mongoose';
import { WorldSource } from '../league/league.interfaces';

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
  // Required when source is 's3-zip', not allowed otherwise: a full
  // "s3://bucket/key" URI or a key relative to the backups bucket
  zip?: string;
}

export interface IWorldMinecraft {
  // The MC server version, always explicit (the baked-in version is spelled out too)
  version: string;
  // Network protocol of `version`. Queuing is rejected unless the player's client
  // reports it. 0 is an explicit "do not check the client version"
  protocol: number;
}

// A mod jar or datapack zip installed at container start. `source` decides the other fields

// Pinned to one Modrinth version, downloaded from the CDN url and verified against the sha512
export interface IWorldModrinthAsset {
  source: 'modrinth';
  // Modrinth project id and version id
  project: string;
  versionId: string;
  // File name the asset is saved as
  file: string;
  // Pinned https://cdn.modrinth.com/ url of the file
  url: string;
  // Hex sha512 of the file
  sha512: string;
  enabled: boolean;
}

// A GitHub release asset
export interface IWorldGithubAsset {
  source: 'github';
  // GitHub repo in "owner/name" form, e.g. "trackedout/Brilliance"
  repo: string;
  // Release asset filename to download, e.g. "brilliance-datapack.zip"
  asset: string;
  // Release tag to pull ("latest" or a pinned tag)
  version: string;
  enabled: boolean;
  // Whether the download sends the GITHUB_TOKEN auth header
  authenticated: boolean;
}

export type IWorldAsset = IWorldModrinthAsset | IWorldGithubAsset;

// The resource bundle the dungeon-family servers unpack into /config, /packs and
// /lists: a zip key relative to the backups bucket of the cluster, or only
// `none: true` for a world without a bundle
export type IWorldResources = { zip: string; none?: never } | { none: true; zip?: never };

// Either all four fields, or only `none: true` for a world without a resource pack
export type IWorldResourcePack =
  | { url: string; sha1: string; modernUrl: string; modernSha1: string; none?: never }
  | { none: true; url?: never; sha1?: never; modernUrl?: never; modernSha1?: never };

// The world to bootstrap from on first launch, restic copy within the sandbox
// bucket: "_base" for the once-off clean world, or another world's slug.
// `snapshotId` defaults to "latest". Unset means no fork: the world's own repo must
// already hold a snapshot, or its sandbox stops with an error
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
  // Claim routing filters. {} is an explicit "no filters"
  claimFilters: Record<string, string[]>;
  minecraft: IWorldMinecraft;
  // Datapacks layered onto this world, in order. [] is an explicit "none"
  datapacks: IWorldAsset[];
  // Mods installed on this world's servers (agronet is just one entry). [] is an
  // explicit "none"
  mods: IWorldAsset[];
  // Config, datapacks and lists bundle. { none: true } is an explicit "no bundle"
  resources: IWorldResources;
  // { none: true } is an explicit "this world has no resource pack"
  resourcePack: IWorldResourcePack;
}

export interface IWorldDoc extends IWorld, Document {
  createdAt: Date;
  updatedAt: Date;
}

export interface IWorldModel extends Model<IWorldDoc> {}

// What container entrypoints read from a server-spec endpoint. The shape is
// the one the league `server` block had, so the entrypoints keep working:
// dungeonType is the world slug, worldSource and worldZip come from the storage.
// The world's values are returned as stored, nothing is filled in
export interface IServerSpec {
  dungeonType: string;
  claimFilters: Record<string, string[]>;
  worldSource: WorldSource;
  worldZip?: string;
  minecraft: IWorldMinecraft;
  datapacks: IWorldAsset[];
  mods: IWorldAsset[];
  resources: IWorldResources;
  resourcePack: IWorldResourcePack;
}
