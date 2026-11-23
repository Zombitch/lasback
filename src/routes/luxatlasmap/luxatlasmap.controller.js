import crypto from 'crypto';
import { LuxAtlasMap } from './luxatlasmap.model.js';
import { isUuid, validateMapDocument } from './luxatlasmap.validator.js';

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

/**
 * GET /luxatlasmap
 * Lists maps (summaries only, no chapters/cards).
 */
export async function listMaps(_req, res) {
  const maps = await LuxAtlasMap.find()
    .select('mapId title createdAt updatedAt')
    .sort({ updatedAt: -1 })
    .lean();
  return res.status(200).json({
    success: true,
    maps: maps.map(({ mapId, title, createdAt, updatedAt }) => ({
      mapId,
      title,
      createdAt,
      updatedAt,
    })),
  });
}

/**
 * GET /luxatlasmap/:mapId
 */
export async function getMap(req, res) {
  const { mapId } = req.params;
  if (!isUuid(mapId)) return bad(res, 'Invalid mapId');

  const doc = await LuxAtlasMap.findOne({ mapId }).lean();
  if (!doc) return bad(res, 'Map not found', 404);

  return res.status(200).json({
    success: true,
    map: {
      mapId: doc.mapId,
      updatedAt: doc.updatedAt,
      schemaVersion: doc.schemaVersion,
      title: doc.title,
      chapters: doc.chapters,
      cards: doc.cards,
    },
  });
}

/**
 * POST /luxatlasmap
 * Body: the map document. The server generates and returns `mapId`.
 */
export async function createMap(req, res) {
  let content;
  try {
    content = validateMapDocument(req.body);
  } catch (err) {
    return bad(res, err.message);
  }

  const doc = await LuxAtlasMap.create({ mapId: crypto.randomUUID(), ...content });

  return res.status(201).json({
    success: true,
    mapId: doc.mapId,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  });
}

/**
 * PUT /luxatlasmap/:mapId
 * Body: the full map document (replaces the stored one).
 * Optional `updatedAt` (as returned by GET/POST/PUT) enables optimistic
 * locking: if the stored map was modified since, responds 409.
 */
export async function updateMap(req, res) {
  const { mapId } = req.params;
  if (!isUuid(mapId)) return bad(res, 'Invalid mapId');

  const filter = { mapId };
  const expected = req.body?.updatedAt;
  if (expected !== undefined && expected !== null) {
    const date = typeof expected === 'string' ? new Date(expected) : null;
    if (!date || Number.isNaN(date.getTime())) return bad(res, '`updatedAt` must be an ISO date');
    filter.updatedAt = date;
  }

  let content;
  try {
    content = validateMapDocument(req.body);
  } catch (err) {
    return bad(res, err.message);
  }

  const doc = await LuxAtlasMap.findOneAndUpdate(filter, { $set: content }, { new: true });
  if (doc) {
    return res.status(200).json({ success: true, mapId: doc.mapId, updatedAt: doc.updatedAt });
  }

  // No match: either the map does not exist, or it changed since `updatedAt`.
  const exists = await LuxAtlasMap.exists({ mapId });
  if (!exists) return bad(res, 'Map not found', 404);
  return bad(res, 'Map was modified since `updatedAt`; reload it and retry', 409);
}
