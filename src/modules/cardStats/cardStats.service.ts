import Event from '../event/event.model';
import { slugFilterForRunType } from '../league/league.service';
import { cardShorthand } from './card-names';

export const getCardStats = async (runType?: string, since?: string, until?: string) => {
  const nameFilter = {
    $or: [
      { name: { $gte: 'card-played-', $lt: 'card-played.' } },
      { name: { $gte: 'card-bought-', $lt: 'card-bought.' } },
    ],
  };
  const extra: Record<string, unknown> = {};
  if (runType) extra['metadata.slug'] = await slugFilterForRunType(runType);
  const dateFilter: Record<string, Date> = {};
  if (since) dateFilter['$gte'] = new Date(since);
  if (until) dateFilter['$lt'] = new Date(until);
  if (Object.keys(dateFilter).length) extra['createdAt'] = dateFilter;
  const match = Object.keys(extra).length ? { $and: [nameFilter, extra] } : nameFilter;

  // 'card-played-' and 'card-bought-' are both 12 chars
  const results = await Event.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          card: { $substr: ['$name', 12, -1] },
          type: {
            $cond: [{ $regexMatch: { input: '$name', regex: '^card-played-' } }, 'played', 'bought'],
          },
        },
        total: { $sum: 1 },
      },
    },
    {
      $group: {
        _id: '$_id.card',
        played: { $sum: { $cond: [{ $eq: ['$_id.type', 'played'] }, '$total', 0] } },
        bought: { $sum: { $cond: [{ $eq: ['$_id.type', 'bought'] }, '$total', 0] } },
      },
    },
    { $sort: { played: -1 } },
    { $project: { _id: 0, card: '$_id', played: 1, bought: 1 } },
  ]);

  // Normalize old full-name suffixes to shorthands, then merge duplicates
  const merged = new Map<string, { played: number; bought: number }>();
  for (const r of results as Array<{ card: string; played: number; bought: number }>) {
    const key = cardShorthand(r.card);
    const existing = merged.get(key);
    if (existing) {
      existing.played += r.played;
      existing.bought += r.bought;
    } else {
      merged.set(key, { played: r.played, bought: r.bought });
    }
  }

  const normalized = [...merged.entries()]
    .map(([card, { played, bought }]) => ({ card, played, bought }))
    .sort((a, b) => b.played - a.played);

  return { results: normalized };
};
