import mongoose from 'mongoose';
import toJSON from '../toJSON/toJSON';
import paginate from '../paginate/paginate';
import { IEventDoc, IEventModel } from './event.interfaces';

const eventSchema = new mongoose.Schema<IEventDoc, IEventModel>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    player: {
      type: String,
      required: true,
      trim: true,
    },
    count: {
      type: Number,
      required: false,
      default: 1,
    },
    server: {
      type: String,
      required: true,
      trim: true,
    },
    x: {
      type: Number,
      required: true,
    },
    y: {
      type: Number,
      required: true,
    },
    z: {
      type: Number,
      required: true,
    },
    sourceIP: {
      type: String,
      required: true,
      trim: true,
    },
    metadata: {
      type: Map<String, String>,
      required: false,
      index: false,
    },
    processingFailed: {
      type: Boolean,
      required: false,
      default: false,
    },
    error: {
      type: String,
      required: false,
    },
  },
  {
    timestamps: true,
  }
);

eventSchema.index({ player: 1, name: 1, 'metadata.run-id': 1 });
eventSchema.index({ name: 1, createdAt: 1 });
eventSchema.index({ server: 1, createdAt: 1 });
eventSchema.index({ player: 1, createdAt: 1 });
// Query-serving indexes key on the canonical identifier `metadata.slug`.
eventSchema.index({ player: 1, createdAt: 1, 'metadata.slug': 1 });
eventSchema.index({ 'metadata.run-id': 1, name: 1 });
eventSchema.index({ 'metadata.run-id': 1, 'metadata.slug': 1 });
eventSchema.index({ 'metadata.run-id': 1, 'metadata.slug': 1, name: 1 });
eventSchema.index({ name: 1, server: 1, createdAt: 1 });
eventSchema.index({ name: 1, 'metadata.slug': 1, createdAt: 1 });
// Only events that carry an idempotency key are indexed, so the lookup of a repeated event stays cheap on a large collection
eventSchema.index(
  { name: 1, 'metadata.idempotency-key': 1 },
  { partialFilterExpression: { 'metadata.idempotency-key': { $exists: true } } }
);

// add plugin that converts mongoose to json
// eslint-disable-next-line @typescript-eslint/no-explicit-any
eventSchema.plugin(toJSON as any);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
eventSchema.plugin(paginate as any);

const Event = mongoose.model<IEventDoc, IEventModel>('Event', eventSchema);

export default Event;
