import {
  listMapsData,
  getMapData,
  createMapData,
  updateMapData,
  updateCardData,
  clearMapData,
  deleteMapData,
  deleteCardData,
} from './luxatlasmap.service.js';

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

function handleServiceError(res, err) {
  if (err.statusCode) return bad(res, err.message, err.statusCode);
  throw err;
}

/**
 * GET /luxatlasmap
 * Lists maps (summaries only, no chapters/cards).
 */
export async function listMaps(_req, res) {
  const maps = await listMapsData();
  return res.status(200).json({ success: true, maps });
}

/**
 * GET /luxatlasmap/:mapId
 */
export async function getMap(req, res) {
  try {
    const map = await getMapData(req.params.mapId);
    return res.status(200).json({ success: true, map });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

/**
 * POST /luxatlasmap
 * Body: the map document. The server generates and returns `mapId`.
 */
export async function createMap(req, res) {
  try {
    const result = await createMapData(req.body);
    return res.status(201).json({ success: true, ...result });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

/**
 * PUT /luxatlasmap/:mapId
 * Body: the full map document (replaces the stored one).
 * Optional `updatedAt` (as returned by GET/POST/PUT) enables optimistic
 * locking: if the stored map was modified since, responds 409.
 */
export async function updateMap(req, res) {
  try {
    const result = await updateMapData(req.params.mapId, req.body);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

/**
 * PATCH /luxatlasmap/:mapId/cards/:cardId
 * Body: only the card fields to change, plus optional `updatedAt` for an
 * extra staleness check. Nested objects (position, gameplayIdea) are
 * replaced wholesale when included — include every key you want kept.
 */
export async function updateCard(req, res) {
  try {
    const result = await updateCardData(req.params.mapId, req.params.cardId, req.body);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

/**
 * DELETE /luxatlasmap/:mapId/content
 * Empties the map's chapters and cards; the map document itself is kept.
 * Optional `updatedAt` in the body enables the same optimistic locking as
 * PUT /luxatlasmap/:mapId.
 */
export async function clearMap(req, res) {
  try {
    const result = await clearMapData(req.params.mapId, req.body);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

/**
 * DELETE /luxatlasmap/:mapId
 * Deletes the map entirely (its content and the map document itself).
 * Optional `updatedAt` in the body enables the same optimistic locking as
 * PUT /luxatlasmap/:mapId.
 */
export async function deleteMap(req, res) {
  try {
    const result = await deleteMapData(req.params.mapId, req.body);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleServiceError(res, err);
  }
}

/**
 * DELETE /luxatlasmap/:mapId/cards/:cardId
 * Removes the card and strips it from any other card's `linkedTo`. Optional
 * `updatedAt` in the body enables the same optimistic locking as
 * PATCH /luxatlasmap/:mapId/cards/:cardId.
 */
export async function deleteCard(req, res) {
  try {
    const result = await deleteCardData(req.params.mapId, req.params.cardId, req.body);
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return handleServiceError(res, err);
  }
}
