export const SUPPORTED_SCHEMA_VERSION = 1;
export const MAX_CHAPTERS = 500;
export const MAX_CARDS = 10000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStringArray = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');

/** Optional string field: returns trimmed value, '' when absent, or throws. */
function optString(obj, key, where) {
  const v = obj[key];
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new Error(`${where}.${key} must be a string`);
  return v.trim();
}

function validateChapter(raw, i) {
  const where = `chapters[${i}]`;
  if (!isPlainObject(raw)) throw new Error(`${where} must be an object`);
  if (!isUuid(raw.id)) throw new Error(`${where}.id must be a UUID`);
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new Error(`${where}.title is required`);
  }
  if (!Number.isInteger(raw.order)) throw new Error(`${where}.order must be an integer`);
  return { id: raw.id, title: raw.title.trim(), order: raw.order };
}

function validateGameplayIdea(raw, where) {
  if (raw === undefined || raw === null) {
    return {
      category: '',
      difficulty: '',
      durationEstimate: '',
      systemsRequired: [],
      freeText: '',
    };
  }
  if (!isPlainObject(raw)) throw new Error(`${where} must be an object`);
  if (raw.systemsRequired !== undefined && !isStringArray(raw.systemsRequired)) {
    throw new Error(`${where}.systemsRequired must be an array of strings`);
  }
  return {
    category: optString(raw, 'category', where),
    difficulty: optString(raw, 'difficulty', where),
    durationEstimate: optString(raw, 'durationEstimate', where),
    systemsRequired: (raw.systemsRequired ?? []).map((s) => s.trim()),
    freeText: optString(raw, 'freeText', where),
  };
}

/**
 * Validates a single card object, fully formed (not a partial patch — the
 * caller is responsible for merging a patch onto an existing card first).
 * `where` is the error-message prefix, e.g. `cards[3]` or `card`.
 */
export function validateCard(raw, where) {
  if (!isPlainObject(raw)) throw new Error(`${where} must be an object`);
  if (!isUuid(raw.id)) throw new Error(`${where}.id must be a UUID`);
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new Error(`${where}.title is required`);
  }
  if (!isUuid(raw.chapterId)) throw new Error(`${where}.chapterId must be a UUID`);
  if (!Number.isInteger(raw.order)) throw new Error(`${where}.order must be an integer`);
  if (
    !isPlainObject(raw.position) ||
    !Number.isFinite(raw.position.x) ||
    !Number.isFinite(raw.position.y)
  ) {
    throw new Error(`${where}.position must be { x: number, y: number }`);
  }
  if (raw.linkedTo !== undefined && !(Array.isArray(raw.linkedTo) && raw.linkedTo.every(isUuid))) {
    throw new Error(`${where}.linkedTo must be an array of UUIDs`);
  }

  return {
    id: raw.id,
    title: raw.title.trim(),
    icon: optString(raw, 'icon', where),
    description: optString(raw, 'description', where),
    gameplayIdea: validateGameplayIdea(raw.gameplayIdea, `${where}.gameplayIdea`),
    extraData: optString(raw, 'extraData', where),
    linkedTo: [...new Set(raw.linkedTo ?? [])],
    chapterId: raw.chapterId,
    order: raw.order,
    position: { x: raw.position.x, y: raw.position.y },
  };
}

/**
 * Validates a map document and returns a sanitized copy containing only known
 * fields. Throws an Error with a client-safe message on the first problem.
 */
export function validateMapDocument(body) {
  if (!isPlainObject(body)) throw new Error('Body must be a JSON object');

  if (body.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    throw new Error(`Unsupported schemaVersion (expected ${SUPPORTED_SCHEMA_VERSION})`);
  }
  if (typeof body.title !== 'string' || !body.title.trim()) {
    throw new Error('`title` is required and must be a string');
  }
  if (!Array.isArray(body.chapters) || !Array.isArray(body.cards)) {
    throw new Error('`chapters` and `cards` must be arrays');
  }
  if (body.chapters.length > MAX_CHAPTERS) throw new Error(`Too many chapters (max ${MAX_CHAPTERS})`);
  if (body.cards.length > MAX_CARDS) throw new Error(`Too many cards (max ${MAX_CARDS})`);

  const chapters = body.chapters.map(validateChapter);
  const cards = body.cards.map((c, i) => validateCard(c, `cards[${i}]`));

  const chapterIds = new Set();
  for (const c of chapters) {
    if (chapterIds.has(c.id)) throw new Error(`Duplicate chapter id ${c.id}`);
    chapterIds.add(c.id);
  }

  const cardIds = new Set();
  for (const c of cards) {
    if (cardIds.has(c.id)) throw new Error(`Duplicate card id ${c.id}`);
    cardIds.add(c.id);
  }

  for (const c of cards) {
    if (!chapterIds.has(c.chapterId)) {
      throw new Error(`Card ${c.id} references unknown chapterId ${c.chapterId}`);
    }
    for (const target of c.linkedTo) {
      if (!cardIds.has(target)) throw new Error(`Card ${c.id} links to unknown card ${target}`);
    }
  }

  return {
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    title: body.title.trim(),
    chapters,
    cards,
  };
}
