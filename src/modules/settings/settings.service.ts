import httpStatus from 'http-status';
import ApiError from '../errors/ApiError';
import League from '../league/league.model';
import World from '../world/world.model';
import Settings from './settings.model';
import { ISettings, ISettingsDoc } from './settings.interfaces';

// The slug of the one settings document the network reads
export const SERVER_SETTINGS_SLUG = 'server';

const leagueReferences = (settings: ISettings): Record<string, string> => ({
  defaultRunMode: settings.defaultRunMode,
  ...(settings.primaryLeague ? { primaryLeague: settings.primaryLeague } : {}),
  ...Object.fromEntries(Object.entries(settings.leagues).map(([role, slug]) => [`leagues.${role}`, slug])),
});

// Every league and world the settings name must exist, so a typo fails the sync
// instead of a lobby feature
const assertReferencesExist = async (settings: ISettings): Promise<void> => {
  const references = leagueReferences(settings);
  const known = new Set((await League.find({ slug: { $in: Object.values(references) } }, { slug: 1 }).lean()).map((l) => l.slug));
  const missing = Object.entries(references)
    .filter(([, slug]) => !known.has(slug))
    .map(([field, slug]) => `${field} (league '${slug}')`);
  if (!(await World.exists({ slug: settings.lobby.world }))) missing.push(`lobby.world (world '${settings.lobby.world}')`);
  if (missing.length > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Settings '${settings.slug}' name what does not exist: ${missing.join(', ')}`);
  }
};

export const upsertSettings = async (settings: ISettings): Promise<ISettingsDoc> => {
  await assertReferencesExist(settings);
  const existing = await Settings.findOne({ slug: settings.slug }).exec();
  if (existing) {
    existing.set(settings);
    await existing.save();
    return existing;
  }
  return Settings.create(settings);
};

export const getSettingsBySlug = async (slug: string): Promise<ISettingsDoc | null> => Settings.findOne({ slug }).exec();

export const getAllSettings = async (): Promise<ISettingsDoc[]> => Settings.find({}).exec();

// The network's settings. Throws when they were never synced from the leagues repo
export const getServerSettings = async (): Promise<ISettingsDoc> => {
  const settings = await getSettingsBySlug(SERVER_SETTINGS_SLUG);
  if (!settings) {
    throw new ApiError(
      httpStatus.SERVICE_UNAVAILABLE,
      `Settings '${SERVER_SETTINGS_SLUG}' are missing, sync them from the leagues repo with slug sync`
    );
  }
  return settings;
};
