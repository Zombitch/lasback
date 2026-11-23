import mongoose from 'mongoose';

/**
 * One story map (chapters + cards). The content is validated and sanitized in
 * the controller, then stored embedded in a single document so a save is atomic.
 */
const luxAtlasMapSchema = new mongoose.Schema(
  {
    mapId: { type: String, required: true, unique: true },
    schemaVersion: { type: Number, required: true },
    title: { type: String, required: true, trim: true },
    chapters: { type: [mongoose.Schema.Types.Mixed], default: [] },
    cards: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

export const LuxAtlasMap = mongoose.model('LuxAtlasMap', luxAtlasMapSchema);
