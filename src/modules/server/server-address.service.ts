import DungeonInstance from '../event/instance.model';
import { InstanceStates } from '../event/instance.interfaces';
import LeagueSandbox from '../league/league-sandbox.model';
import ServerAddress from './server-address.model';
import { FARGATE_DUNGEON_NAME_REGEX, isEcsBacked } from './serverType';

export const MINECRAFT_PORT = 25565;

// Where the proxy reaches an ECS-backed server that is up
export interface ServerRoute {
  name: string;
  host: string;
  port: number;
}

export async function recordServerAddress(name: string, address: string): Promise<void> {
  await ServerAddress.updateOne({ name }, { $set: { address } }, { upsert: true }).exec();
}

// The host to reach a server at. An ECS-backed server's instance ip is the name of its endpoint, its task's
// private IP skips the endpoint. Until the job-scheduler reports one, the endpoint name still routes
export async function connectHostOf(server: { name: string; ip: string }): Promise<string> {
  if (!isEcsBacked(server.name)) {
    return server.ip;
  }
  const reported = await ServerAddress.findOne({ name: server.name }).lean().exec();
  return reported?.address ?? server.ip;
}

// The ECS-backed servers that are up, at their task's IP. A Fargate dungeon is up while its instance passes its
// health checks (a stopped task stays unreachable for minutes before its instance is removed), a sandbox while
// it launches or runs and has an IP
export async function getServerRoutes(): Promise<ServerRoute[]> {
  const [dungeons, sandboxes] = await Promise.all([fargateDungeonRoutes(), sandboxRoutes()]);
  return [...dungeons, ...sandboxes].sort((a, b) => a.name.localeCompare(b.name));
}

async function fargateDungeonRoutes(): Promise<ServerRoute[]> {
  const instances = await DungeonInstance.find({
    name: { $regex: FARGATE_DUNGEON_NAME_REGEX },
    state: { $ne: InstanceStates.UNREACHABLE },
  })
    .select('name')
    .lean()
    .exec();
  const addresses = await ServerAddress.find({ name: { $in: instances.map((instance) => instance.name) } })
    .lean()
    .exec();
  return addresses.map(({ name, address }) => ({ name, host: address, port: MINECRAFT_PORT }));
}

async function sandboxRoutes(): Promise<ServerRoute[]> {
  const sandboxes = await LeagueSandbox.find({ state: { $in: ['LAUNCHING', 'RUNNING'] }, privateIp: { $ne: '' } })
    .lean()
    .exec();
  return sandboxes.map(({ slot, privateIp }) => ({ name: slot, host: privateIp, port: MINECRAFT_PORT }));
}
