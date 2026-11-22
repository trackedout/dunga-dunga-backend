import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import { ICatalogDoc, ICatalogModel } from './catalog.interfaces';

// The entries are keyed documents with free-form NBT, so they are stored as they come
const catalogSchema = new mongoose.Schema<ICatalogDoc, ICatalogModel>(
  {
    slug: { type: String, required: true, unique: true, trim: true },
    cards: { type: mongoose.Schema.Types.Mixed, required: true },
    artifacts: { type: mongoose.Schema.Types.Mixed, required: true },
    items: { type: mongoose.Schema.Types.Mixed, required: true },
    lobby: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  {
    timestamps: true,
    collection: 'catalogs',
    // A league without content has empty maps, which must stay empty maps
    minimize: false,
  }
);

catalogSchema.plugin(toJSON);

const Catalog = mongoose.model<ICatalogDoc, ICatalogModel>('Catalog', catalogSchema);

export default Catalog;
