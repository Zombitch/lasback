import crypto from 'crypto';
import { LuxAtlasMap } from './luxatlasmap.model.js';
import { isUuid, isPlainObject, validateCard, validateMapDocument } from './luxatlasmap.validator.js';

/**
 * Core Lux Atlas Map operations, kept free of req/res so both the REST
 * controller and the MCP server tools call the exact same logic — in
 * particular the same validation, so neither surface can drift from or
 * bypass the other's rules.
 *
 * Thrown errors carry `statusCode` (400/404/409); callers map it to the
 * right transport-level error.
 */

function fail(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
}

function validate(body) {
  try {
    return validateMapDocument(body);
  } catch (err) {
    return fail(err.message, 400);
  }
}

export async function listMapsData() {
  const maps = await LuxAtlasMap.find()
    .select('mapId title createdAt updatedAt')
    .sort({ updatedAt: -1 })
    .lean();

  return maps.map(({ mapId, title, createdAt, updatedAt }) => ({
    mapId,
    title,
    createdAt,
    updatedAt,
  }));
}

export async function getMapData(mapId) {
  if (!isUuid(mapId)) fail('Invalid mapId');

  const doc = await LuxAtlasMap.findOne({ mapId }).lean();
  if (!doc) fail('Map not found', 404);

  return {
    mapId: doc.mapId,
    updatedAt: doc.updatedAt,
    schemaVersion: doc.schemaVersion,
    title: doc.title,
    chapters: doc.chapters,
    cards: doc.cards,
  };
}

export async function createMapData(body) {
  const content = validate(body);
  const doc = await LuxAtlasMap.create({ mapId: crypto.randomUUID(), ...content });
  return { mapId: doc.mapId, createdAt: doc.createdAt, updatedAt: doc.updatedAt };
}

/**
 * Body: the full map document (replaces the stored one).
 * Optional `updatedAt` (as returned by GET/POST/PUT) enables optimistic
 * locking: if the stored map was modified since, throws a 409.
 */
export async function updateMapData(mapId, body) {
  if (!isUuid(mapId)) fail('Invalid mapId');

  const filter = { mapId };
  const expected = body?.updatedAt;
  if (expected !== undefined && expected !== null) {
    const date = typeof expected === 'string' ? new Date(expected) : null;
    if (!date || Number.isNaN(date.getTime())) fail('`updatedAt` must be an ISO date');
    filter.updatedAt = date;
  }

  const content = validate(body);

  const doc = await LuxAtlasMap.findOneAndUpdate(filter, { $set: content }, { new: true });
  if (doc) return { mapId: doc.mapId, updatedAt: doc.updatedAt };

  // No match: either the map does not exist, or it changed since `updatedAt`.
  const exists = await LuxAtlasMap.exists({ mapId });
  if (!exists) fail('Map not found', 404);
  fail('Map was modified since `updatedAt`; reload it and retry', 409);
}

/**
 * Patches one card inside a map, without the caller resending the rest of
 * the map. `body` is `{ updatedAt?, ...cardFields }`: any top-level card
 * field present replaces that field outright (nested objects like
 * `position`/`gameplayIdea` are replaced wholesale, not deep-merged — include
 * every key of one you want kept). `id` cannot be changed via the patch.
 *
 * Reads the map, patches the card in memory, revalidates it with the same
 * `validateCard` the full-document path uses (so chapterId/linkedTo
 * references are checked against the map's current chapters/cards), then
 * writes back conditioned on the `updatedAt` just read — so a concurrent
 * change between this function's own read and write is always caught, even
 * if the caller didn't pass `updatedAt` itself. Passing it adds an earlier,
 * clearer staleness check before the patch is even applied.
 */
export async function updateCardData(mapId, cardId, body) {
  if (!isUuid(mapId)) fail('Invalid mapId');
  if (!isUuid(cardId)) fail('Invalid cardId');
  if (!isPlainObject(body)) fail('Body must be a JSON object');

  const { updatedAt: expected, id: patchId, ...patch } = body;
  if (patchId !== undefined && patchId !== cardId) fail("Cannot change a card's id");

  const doc = await LuxAtlasMap.findOne({ mapId });
  if (!doc) fail('Map not found', 404);

  if (expected !== undefined && expected !== null) {
    const date = typeof expected === 'string' ? new Date(expected) : null;
    if (!date || Number.isNaN(date.getTime())) fail('`updatedAt` must be an ISO date');
    if (date.getTime() !== doc.updatedAt.getTime()) {
      fail('Map was modified since `updatedAt`; reload it and retry', 409);
    }
  }

  const cards = doc.cards.map((c) => ({ ...c }));
  const index = cards.findIndex((c) => c.id === cardId);
  if (index === -1) fail('Card not found', 404);

  const merged = { ...cards[index], ...patch, id: cardId };

  let sanitized;
  try {
    sanitized = validateCard(merged, 'card');
  } catch (err) {
    fail(err.message, 400);
  }

  const chapterIds = new Set(doc.chapters.map((c) => c.id));
  if (!chapterIds.has(sanitized.chapterId)) {
    fail(`card.chapterId references unknown chapterId ${sanitized.chapterId}`);
  }
  const cardIds = new Set(cards.map((c) => c.id));
  for (const target of sanitized.linkedTo) {
    if (!cardIds.has(target)) fail(`card.linkedTo references unknown card ${target}`);
  }

  cards[index] = sanitized;

  const updated = await LuxAtlasMap.findOneAndUpdate(
    { mapId, updatedAt: doc.updatedAt },
    { $set: { cards } },
    { new: true },
  );
  if (!updated) fail('Map was modified since read; reload it and retry', 409);

  return { mapId: updated.mapId, updatedAt: updated.updatedAt, card: sanitized };
}

/**
 * Empties a map's chapters and cards, keeping the map document itself
 * (mapId, title, createdAt). `body` is `{ updatedAt? }`, checked the same
 * way as updateMapData's.
 */
export async function clearMapData(mapId, body) {
  if (!isUuid(mapId)) fail('Invalid mapId');

  const filter = { mapId };
  const expected = body?.updatedAt;
  if (expected !== undefined && expected !== null) {
    const date = typeof expected === 'string' ? new Date(expected) : null;
    if (!date || Number.isNaN(date.getTime())) fail('`updatedAt` must be an ISO date');
    filter.updatedAt = date;
  }

  const doc = await LuxAtlasMap.findOneAndUpdate(
    filter,
    { $set: { chapters: [], cards: [] } },
    { new: true },
  );
  if (doc) return { mapId: doc.mapId, updatedAt: doc.updatedAt };

  const exists = await LuxAtlasMap.exists({ mapId });
  if (!exists) fail('Map not found', 404);
  fail('Map was modified since `updatedAt`; reload it and retry', 409);
}

/**
 * Deletes a map entirely (its content and the map document itself). `body`
 * is `{ updatedAt? }`, checked the same way as clearMapData's.
 */
export async function deleteMapData(mapId, body) {
  if (!isUuid(mapId)) fail('Invalid mapId');

  const filter = { mapId };
  const expected = body?.updatedAt;
  if (expected !== undefined && expected !== null) {
    const date = typeof expected === 'string' ? new Date(expected) : null;
    if (!date || Number.isNaN(date.getTime())) fail('`updatedAt` must be an ISO date');
    filter.updatedAt = date;
  }

  const doc = await LuxAtlasMap.findOneAndDelete(filter);
  if (doc) return { mapId: doc.mapId };

  const exists = await LuxAtlasMap.exists({ mapId });
  if (!exists) fail('Map not found', 404);
  fail('Map was modified since `updatedAt`; reload it and retry', 409);
}

/**
 * Deletes one card from a map. Also strips the deleted card's id from every
 * other card's `linkedTo`, so the map stays valid against
 * validateMapDocument without the caller having to clean that up itself.
 *
 * `body` is `{ updatedAt? }`, checked the same way as updateCardData's: read
 * the map, remove the card in memory, then write back conditioned on the
 * `updatedAt` just read, so a concurrent change is always caught even if the
 * caller didn't pass `updatedAt` itself.
 */
export async function deleteCardData(mapId, cardId, body) {
  if (!isUuid(mapId)) fail('Invalid mapId');
  if (!isUuid(cardId)) fail('Invalid cardId');

  const doc = await LuxAtlasMap.findOne({ mapId });
  if (!doc) fail('Map not found', 404);

  const expected = body?.updatedAt;
  if (expected !== undefined && expected !== null) {
    const date = typeof expected === 'string' ? new Date(expected) : null;
    if (!date || Number.isNaN(date.getTime())) fail('`updatedAt` must be an ISO date');
    if (date.getTime() !== doc.updatedAt.getTime()) {
      fail('Map was modified since `updatedAt`; reload it and retry', 409);
    }
  }

  const exists = doc.cards.some((c) => c.id === cardId);
  if (!exists) fail('Card not found', 404);

  const cards = doc.cards
    .filter((c) => c.id !== cardId)
    .map((c) => (c.linkedTo?.includes(cardId) ? { ...c, linkedTo: c.linkedTo.filter((id) => id !== cardId) } : c));

  const updated = await LuxAtlasMap.findOneAndUpdate(
    { mapId, updatedAt: doc.updatedAt },
    { $set: { cards } },
    { new: true },
  );
  if (!updated) fail('Map was modified since read; reload it and retry', 409);

  return { mapId: updated.mapId, updatedAt: updated.updatedAt };
}
