import mongoose, { Schema } from 'mongoose';

import { extraFavoriteResourceTypes } from '@/extensions/favorites';

import type { ObjectId } from '.';

export const FAVORITE_RESOURCE_TYPES: [string, ...string[]] = [
  'dashboard',
  'savedSearch',
  ...extraFavoriteResourceTypes,
];

export interface IFavorite {
  _id: ObjectId;
  user: ObjectId;
  team: ObjectId;
  resourceType: string;
  resourceId: string;
  createdAt: Date;
  updatedAt: Date;
}

const favoriteSchema = new Schema<IFavorite>(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'User',
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'Team',
    },
    resourceType: {
      type: String,
      required: true,
      enum: FAVORITE_RESOURCE_TYPES,
    },
    resourceId: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
  },
);

favoriteSchema.index(
  { team: 1, user: 1, resourceType: 1, resourceId: 1 },
  { unique: true },
);

export default mongoose.model<IFavorite>('Favorite', favoriteSchema);
