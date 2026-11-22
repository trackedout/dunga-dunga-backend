import httpStatus from 'http-status';
import ApiError from '../errors/ApiError';
import League from '../league/league.model';
import Catalog from './catalog.model';
import { ICatalog, ICatalogDoc } from './catalog.interfaces';

// The catalog is the league's, so the league must exist
export const upsertCatalog = async (catalog: ICatalog): Promise<ICatalogDoc> => {
  if (!(await League.exists({ slug: catalog.slug }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Catalog '${catalog.slug}' belongs to a league that does not exist`);
  }
  const existing = await Catalog.findOne({ slug: catalog.slug }).exec();
  if (existing) {
    existing.set(catalog);
    existing.markModified('cards');
    existing.markModified('artifacts');
    existing.markModified('items');
    existing.markModified('lobby');
    await existing.save();
    return existing;
  }
  return Catalog.create(catalog);
};

export const getCatalogBySlug = async (slug: string): Promise<ICatalogDoc | null> => Catalog.findOne({ slug }).exec();

export const getAllCatalogs = async (): Promise<ICatalogDoc[]> => Catalog.find({}).exec();
