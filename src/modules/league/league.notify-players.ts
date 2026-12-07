import logger from '../logger/logger';
import { broadcastMessage, notifyPlayer } from '../task';
import DungeonInstance from '../event/instance.model';

// To the lobby and every dungeon, so players in a run hear it too
export async function broadcastToPlayers(message: string): Promise<void> {
  logger.info(`[notify-players] Broadcasting: ${message}`);
  const dungeons = await DungeonInstance.find({}, { name: 1 }).lean().exec();
  await Promise.all(['lobby', ...dungeons.map((d) => d.name)].map((server) => broadcastMessage(message, server)));
}

// Only Citadel delivers it, so a player in a dungeon or offline does not get it
export async function tellPlayer(player: string, message: string): Promise<void> {
  await notifyPlayer(player, message);
}
