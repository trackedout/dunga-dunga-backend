import ExpressMongoSanitize from 'express-mongo-sanitize';

// The fields whose keys are scoreboard names, which start with $ ($dungeon) or hold dots
// (do2.config.ec.level1Zones), so the sanitizer would strip them. Their request validation fixes
// their shape and they are stored as data, never used in a query
const SCOREBOARD_KEYED_FIELDS = ['initRunWithScores'];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Strips MongoDB operators from a request body, except from its scoreboard-keyed fields
export const sanitizeBody = (body: unknown): unknown => {
  if (!isPlainObject(body)) return ExpressMongoSanitize.sanitize(body as Record<string, unknown>);

  const kept = Object.fromEntries(SCOREBOARD_KEYED_FIELDS.filter((field) => field in body).map((field) => [field, body[field]]));
  const rest = Object.fromEntries(Object.entries(body).filter(([field]) => !SCOREBOARD_KEYED_FIELDS.includes(field)));
  return { ...ExpressMongoSanitize.sanitize(rest), ...kept };
};
