import crypto from 'crypto';
import { Game } from './game.model.js';
import { SaveSlot } from './saveSlot.model.js';
import { SaveVersion } from './saveVersion.model.js';

const MAX_VERSIONS = 101; // latest + 100 older
const MAX_SLOTS_PER_PLAYER = 20; // per game

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Validate that a value is a plain JSON object (not array, null, etc.)
 */
function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// ─── Controllers ─────────────────────────────────────────────────────────────

/**
 * POST /v1/games/:gameId/saves/:slotKey?
 *
 * Create a new save version for the authenticated player.
 * The playerId is taken from the JWT — never from the request body.
 *
 * `slotKey` is optional: when omitted, a UUID v4 is generated for a new slot.
 * Saving a payload identical to the latest version is a no-op (200).
 *
 * Body: { payload: {...}, clientBuild?: string }
 */
export async function createSave(req, res) {
  const { gameId } = req.params;
  const { payload, clientBuild } = req.body ?? {};
  const playerId = req.player.id;
  const providedKey = req.params.slotKey;

  if (!isPlainObject(payload)) {
    return res.status(400).json({
      success: false,
      message: '`payload` must be a JSON object',
    });
  }

  // Verify game exists
  const game = await Game.findById(gameId);
  if (!game) {
    return res.status(404).json({
      success: false,
      message: 'Game not found',
    });
  }

  // Validate slotKey format (only when provided)
  if (providedKey !== undefined && (!providedKey || providedKey.length > 50)) {
    return res.status(400).json({
      success: false,
      message: '`slotKey` must be 1-50 characters',
    });
  }

  const payloadHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');

  let slot = providedKey
    ? await SaveSlot.findOne({ gameId, playerId, slotKey: providedKey })
    : null;

  if (slot) {
    // Dedup: identical to the latest version → no new version
    const latest = await SaveVersion.findOne({ slotId: slot._id })
      .sort({ version: -1 })
      .lean();
    if (latest && latest.payloadHash === payloadHash) {
      return res.status(200).json({
        success: true,
        slotKey: slot.slotKey,
        created: false,
        deduplicated: true,
        version: latest.version,
        id: latest._id,
        payloadHash,
        createdAt: latest.createdAt,
      });
    }
  } else {
    // New slot: enforce per-player cap
    const slotCount = await SaveSlot.countDocuments({ gameId, playerId });
    if (slotCount >= MAX_SLOTS_PER_PLAYER) {
      return res.status(409).json({
        success: false,
        message: `Slot limit reached (${MAX_SLOTS_PER_PLAYER} per game)`,
      });
    }
  }

  if (!providedKey) {
    // Generate a unique key; the unique index guarantees non-existence
    for (let attempt = 0; attempt < 5 && !slot; attempt++) {
      try {
        slot = await SaveSlot.create({
          gameId,
          playerId,
          slotKey: crypto.randomUUID(),
          currentVersion: 1,
        });
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    if (!slot) {
      return res.status(500).json({
        success: false,
        message: 'Could not generate a unique slotKey',
      });
    }
  } else {
    // Find-or-create slot and atomically increment version counter
    slot = await SaveSlot.findOneAndUpdate(
      { gameId, playerId, slotKey: providedKey },
      { $inc: { currentVersion: 1 } },
      { new: true, upsert: true },
    );
  }

  const newVersion = slot.currentVersion;

  const saveVersion = await SaveVersion.create({
    slotId: slot._id,
    version: newVersion,
    payload,
    payloadHash,
    clientBuild: clientBuild?.toString().trim().slice(0, 100),
  });

  // Prune: keep only the latest MAX_VERSIONS
  const cutoffVersion = newVersion - MAX_VERSIONS;
  if (cutoffVersion > 0) {
    await SaveVersion.deleteMany({
      slotId: slot._id,
      version: { $lte: cutoffVersion },
    });
  }

  return res.status(201).json({
    success: true,
    slotKey: slot.slotKey,
    created: newVersion === 1,
    version: newVersion,
    id: saveVersion._id,
    payloadHash,
    createdAt: saveVersion.createdAt,
  });
}

/**
 * GET /v1/games/:gameId/saves/:slotKey/latest
 *
 * Return the most recent save for this slot (full payload included).
 */
export async function getLatestSave(req, res) {
  const { gameId, slotKey } = req.params;
  const playerId = req.player.id;

  const slot = await SaveSlot.findOne({ gameId, playerId, slotKey });
  if (!slot) {
    return res.status(404).json({
      success: false,
      message: 'No save found for this slot',
    });
  }

  const save = await SaveVersion.findOne({ slotId: slot._id })
    .sort({ version: -1 })
    .lean();

  if (!save) {
    return res.status(404).json({
      success: false,
      message: 'No save version found',
    });
  }

  return res.status(200).json({
    success: true,
    save: {
      id: save._id,
      version: save.version,
      payload: save.payload,
      payloadHash: save.payloadHash,
      clientBuild: save.clientBuild,
      createdAt: save.createdAt,
    },
  });
}

/**
 * GET /v1/games/:gameId/saves/:slotKey
 *
 * List version metadata for this slot (without payloads).
 *
 * Query: limit (default 50, max 101), before (ISO timestamp cursor)
 */
export async function listVersions(req, res) {
  const { gameId, slotKey } = req.params;
  const { limit = 50, before } = req.query;
  const playerId = req.player.id;

  const slot = await SaveSlot.findOne({ gameId, playerId, slotKey });
  if (!slot) {
    return res.status(404).json({
      success: false,
      message: 'No save found for this slot',
    });
  }

  const limitNum = Math.min(MAX_VERSIONS, Math.max(1, parseInt(limit, 10) || 50));
  const filter = { slotId: slot._id };

  if (before) {
    const d = new Date(before);
    if (!isNaN(d)) filter.createdAt = { $lt: d };
  }

  const versions = await SaveVersion.find(filter)
    .sort({ version: -1 })
    .limit(limitNum)
    .select('-payload')
    .lean();

  return res.status(200).json({
    success: true,
    slotKey,
    currentVersion: slot.currentVersion,
    versions: versions.map((v) => ({
      id: v._id,
      version: v.version,
      payloadHash: v.payloadHash,
      clientBuild: v.clientBuild,
      createdAt: v.createdAt,
    })),
  });
}

/**
 * GET /v1/games/:gameId/saves/:slotKey/:version
 *
 * Return a specific version (full payload included).
 */
export async function getVersion(req, res) {
  const { gameId, slotKey, version } = req.params;
  const playerId = req.player.id;

  const versionNum = parseInt(version, 10);
  if (isNaN(versionNum) || versionNum < 1) {
    return res.status(400).json({
      success: false,
      message: 'Invalid version number',
    });
  }

  const slot = await SaveSlot.findOne({ gameId, playerId, slotKey });
  if (!slot) {
    return res.status(404).json({
      success: false,
      message: 'No save found for this slot',
    });
  }

  const save = await SaveVersion.findOne({
    slotId: slot._id,
    version: versionNum,
  }).lean();

  if (!save) {
    return res.status(404).json({
      success: false,
      message: 'Version not found',
    });
  }

  return res.status(200).json({
    success: true,
    save: {
      id: save._id,
      version: save.version,
      payload: save.payload,
      payloadHash: save.payloadHash,
      clientBuild: save.clientBuild,
      createdAt: save.createdAt,
    },
  });
}

/**
 * DELETE /v1/games/:gameId/saves/:slotKey
 *
 * Delete a slot and all its versions. The slot is looked up with the playerId
 * from the JWT, so a player can only delete their own saves; someone else's
 * slotKey is indistinguishable from a missing one (404).
 */
export async function deleteSlot(req, res) {
  const { gameId, slotKey } = req.params;
  const playerId = req.player.id;

  const slot = await SaveSlot.findOneAndDelete({ gameId, playerId, slotKey });
  if (!slot) {
    return res.status(404).json({
      success: false,
      message: 'No save found for this slot',
    });
  }

  const { deletedCount } = await SaveVersion.deleteMany({ slotId: slot._id });

  return res.status(200).json({
    success: true,
    slotKey,
    deletedVersions: deletedCount,
  });
}
