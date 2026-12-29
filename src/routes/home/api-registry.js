/**
 * Single source of truth for the API tab (docs + live tester).
 *
 * `method` + `path` here are what the server actually calls when a request
 * comes in through POST /dashboard/api-tester — the browser only ever sends
 * an `apiId` plus user-edited params/query/body, never a raw path. This is
 * what keeps the tester from being an open SSRF/proxy: only routes listed
 * here can ever be reached, and path segments are always encoded before
 * being substituted in.
 *
 * `requiresJwt` controls whether the tester shows an editable Authorization
 * field; `x-api-key` is never editable — the server injects it from
 * config.apiKeys.
 */
export const apiRegistry = {
  'analytics-event': {
    method: 'POST',
    path: '/analytics/event',
    requiresJwt: false,
    description: 'Enregistre un événement analytics (action utilisateur, in-game, etc.).',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      source: 'my-game',
      version: '1.0.0',
      userId: 'player-123',
      sessionId: 'a1b2c3d4',
      action: 'level_up',
      category: 'gameplay',
      platform: 'web',
      value: '42',
      duration: 1500,
      metadata: { level: 5 },
    },
    bodyNote: 'Seul `action` est obligatoire, tous les autres champs sont optionnels.',
    response: {
      success: true,
      id: '6650f1a2b3c4d5e6f7089012',
      timestamp: '2026-07-29T12:00:00.000Z',
    },
  },
  'analytics-events': {
    method: 'GET',
    path: '/analytics/events',
    requiresJwt: false,
    description: "Liste paginée des événements bruts, filtrable et triée du plus récent au plus ancien.",
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    query: [
      { name: 'source', note: 'optionnel — filtre exact' },
      { name: 'action', note: 'optionnel — filtre exact' },
      { name: 'category', note: 'optionnel — filtre exact' },
      { name: 'userId', note: 'optionnel — filtre exact' },
      { name: 'sessionId', note: 'optionnel — filtre exact' },
      { name: 'country', note: 'optionnel — filtre exact' },
      { name: 'from', note: 'optionnel — date ISO' },
      { name: 'to', note: 'optionnel — date ISO' },
      { name: 'page', note: 'optionnel — défaut 1' },
      { name: 'limit', note: 'optionnel — défaut 50, max 500' },
    ],
    response: {
      success: true,
      total: 1523,
      page: 1,
      limit: 50,
      pages: 31,
      events: [{ _id: '6650f1a2b3c4d5e6f7089012', action: 'level_up', source: 'my-game' }],
    },
  },
  'analytics-stats': {
    method: 'GET',
    path: '/analytics/stats',
    requiresJwt: false,
    description: 'Retourne des statistiques agrégées (par source, action, pays, plateforme, jour…).',
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    query: [
      { name: 'source', note: 'optionnel — filtre par source' },
      { name: 'from', note: 'optionnel — date ISO (incluse)' },
      { name: 'to', note: 'optionnel — date ISO (incluse)' },
    ],
    response: {
      success: true,
      total: 1523,
      uniqueUsers: 340,
      uniqueSessions: 512,
      avgValue: 27.4,
      avgDuration: 842,
      totalDuration: 128000,
      bySource: [{ _id: 'my-game', count: 1523 }],
      byAction: [{ _id: 'level_up', count: 210 }],
      byDay: [{ _id: '2026-07-29', count: 12 }],
    },
  },
  'rank-post': {
    method: 'POST',
    path: '/rank',
    requiresJwt: false,
    description: 'Enregistre une soumission de valeurs classées (score, stats…) associées à des labels.',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      source: 'my-game',
      version: '1.0.0',
      userId: 'player-123',
      values: [10, 42, 3],
      labels: ['strength', 'speed', 'luck'],
    },
    bodyNote:
      '`values` et `labels` doivent être des tableaux de même taille : values[i] correspond à labels[i]. Une nouvelle soumission remplace la précédente pour le même userId/source.',
    response: {
      success: true,
      id: '6650f1a2b3c4d5e6f7089099',
      timestamp: '2026-07-29T12:00:00.000Z',
    },
  },
  'rank-get': {
    method: 'GET',
    path: '/rank',
    requiresJwt: false,
    description: "Retourne le classement d'un userId pour un label donné (égalités départagées par additionalLabels, dans l'ordre), avec les 5 entrées au-dessus et en dessous.",
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    query: [
      { name: 'userId', note: 'requis' },
      { name: 'label', note: 'requis' },
      { name: 'source', note: 'requis' },
      { name: 'additionalLabels', note: "optionnel — labels séparés par virgule, ex: Clones,Floor. Départagent les égalités sur `label` dans l'ordre donné, et sont renvoyés en plus dans additionalValues" },
    ],
    response: {
      success: true,
      userId: 'player-123',
      label: 'strength',
      source: 'my-game',
      rank: 12,
      total: 340,
      value: 87,
      additionalValues: { Clones: 4, Floor: 12 },
      before: [{ userId: 'player-045', value: 91, additionalValues: { Clones: 6, Floor: 15 } }],
      after: [{ userId: 'player-198', value: 83, additionalValues: { Clones: 2, Floor: 9 } }],
    },
  },
  'auth-register': {
    method: 'POST',
    path: '/v1/auth/register',
    requiresJwt: false,
    description: 'Crée un compte joueur et retourne un access token (15 min) et un refresh token (1 jour).',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      username: 'PlayerOne',
      email: 'player@example.com',
      password: 'hunter22',
    },
    bodyNote: '`username` ≥ 3 caractères, `password` 8–72 caractères.',
    response: {
      success: true,
      accessToken: '<jwt>',
      refreshToken: '<refresh token>',
      expiresIn: 900,
      player: { id: '6650f1a2b3c4d5e6f7089001', username: 'PlayerOne', email: 'player@example.com' },
    },
  },
  'auth-login': {
    method: 'POST',
    path: '/v1/auth/login',
    requiresJwt: false,
    description: 'Authentifie un joueur existant et retourne un access token (15 min) et un refresh token (1 jour).',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      email: 'player@example.com',
      password: 'hunter22',
    },
    response: {
      success: true,
      accessToken: '<jwt>',
      refreshToken: '<refresh token>',
      expiresIn: 900,
      player: { id: '6650f1a2b3c4d5e6f7089001', username: 'PlayerOne', email: 'player@example.com' },
    },
  },
  'auth-refresh': {
    method: 'POST',
    path: '/v1/auth/refresh',
    requiresJwt: false,
    description:
      "Échange un refresh token contre une nouvelle paire access token / refresh token. Le refresh token présenté est invalidé (rotation) : il faut stocker le nouveau.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      refreshToken: '<refresh token>',
    },
    response: {
      success: true,
      accessToken: '<jwt>',
      refreshToken: '<refresh token>',
      expiresIn: 900,
      player: { id: '6650f1a2b3c4d5e6f7089001', username: 'PlayerOne', email: 'player@example.com' },
    },
  },
  'auth-logout': {
    method: 'POST',
    path: '/v1/auth/logout',
    requiresJwt: false,
    description:
      "Invalide la session liée au refresh token. L'access token en cours expire seul (15 min max).",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      refreshToken: '<refresh token>',
    },
    response: { success: true },
  },
  'saves-create': {
    method: 'POST',
    path: '/v1/games/:gameId/saves/:slotKey',
    requiresJwt: true,
    description:
      "Crée une nouvelle version de sauvegarde pour le joueur authentifié (identifié via le JWT, jamais via le body).",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Authorization', value: 'Bearer <jwt>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    params: [
      { name: 'gameId', note: 'identifiant du jeu' },
      { name: 'slotKey', note: 'optionnel — 1-50 caractères. Absent : un nouveau slot est créé avec un UUID v4 renvoyé dans la réponse' },
    ],
    body: {
      payload: { level: 12, gold: 340, inventory: ['sword', 'shield'] },
      clientBuild: '1.4.2',
    },
    bodyNote: '`payload` doit être un objet JSON (pas un tableau). Payload identique à la dernière version : 200 avec `deduplicated: true`, aucune version créée. Max 20 slots par joueur et par jeu (409).',
    response: {
      success: true,
      slotKey: 'main-save',
      created: false,
      version: 7,
      id: '6650f1a2b3c4d5e6f7089033',
      payloadHash: 'e3b0c44298fc1c1...',
      createdAt: '2026-07-29T12:00:00.000Z',
    },
  },
  'saves-delete': {
    method: 'DELETE',
    path: '/v1/games/:gameId/saves/:slotKey',
    requiresJwt: true,
    description:
      "Supprime un slot et toutes ses versions. Seul le joueur propriétaire (identifié via le JWT) peut supprimer son slot.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Authorization', value: 'Bearer <jwt>' },
    ],
    params: [
      { name: 'gameId', note: 'identifiant du jeu' },
      { name: 'slotKey', note: 'identifiant du slot' },
    ],
    bodyNote: "404 si le slot n'existe pas ou appartient à un autre joueur.",
    response: {
      success: true,
      slotKey: 'main-save',
      deletedVersions: 7,
    },
  },
  'saves-latest': {
    method: 'GET',
    path: '/v1/games/:gameId/saves/:slotKey/latest',
    requiresJwt: true,
    description: "Retourne la sauvegarde la plus récente d'un slot, payload complet inclus.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Authorization', value: 'Bearer <jwt>' },
    ],
    params: [
      { name: 'gameId', note: 'identifiant du jeu' },
      { name: 'slotKey', note: 'identifiant du slot' },
    ],
    response: {
      success: true,
      save: {
        id: '6650f1a2b3c4d5e6f7089033',
        version: 7,
        payload: { level: 12, gold: 340 },
        payloadHash: 'e3b0c44298fc1c1...',
        clientBuild: '1.4.2',
        createdAt: '2026-07-29T12:00:00.000Z',
      },
    },
  },
  'saves-list': {
    method: 'GET',
    path: '/v1/games/:gameId/saves/:slotKey',
    requiresJwt: true,
    description:
      "Liste les métadonnées des versions d'un slot (sans payload), triées de la plus récente à la plus ancienne.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Authorization', value: 'Bearer <jwt>' },
    ],
    params: [
      { name: 'gameId', note: 'identifiant du jeu' },
      { name: 'slotKey', note: 'identifiant du slot' },
    ],
    query: [
      { name: 'limit', note: 'optionnel — défaut 50, max 101' },
      { name: 'before', note: 'optionnel — curseur ISO, ne renvoie que les versions plus anciennes' },
    ],
    response: {
      success: true,
      slotKey: 'main-save',
      currentVersion: 7,
      versions: [
        { id: '6650f1a2b3c4d5e6f7089033', version: 7, payloadHash: 'e3b0c44...', createdAt: '2026-07-29T12:00:00.000Z' },
      ],
    },
  },
  'saves-version': {
    method: 'GET',
    path: '/v1/games/:gameId/saves/:slotKey/:version',
    requiresJwt: true,
    description: "Retourne une version spécifique d'une sauvegarde, payload complet inclus.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Authorization', value: 'Bearer <jwt>' },
    ],
    params: [
      { name: 'gameId', note: 'identifiant du jeu' },
      { name: 'slotKey', note: 'identifiant du slot' },
      { name: 'version', note: 'numéro de version (entier)' },
    ],
    response: {
      success: true,
      save: {
        id: '6650f1a2b3c4d5e6f7089020',
        version: 3,
        payload: { level: 8, gold: 120 },
        payloadHash: 'a1b2c3d4e5f6...',
        clientBuild: '1.3.0',
        createdAt: '2026-06-01T09:00:00.000Z',
      },
    },
  },
  'feature-get': {
    method: 'GET',
    path: '/feature-interruptor',
    requiresJwt: false,
    description: "Retourne le statut activé/désactivé d'une fonctionnalité pour une app donnée.",
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    query: [
      { name: 'appId', note: 'requis' },
      { name: 'featureId', note: 'requis' },
      { name: 'featureName', note: 'optionnel' },
    ],
    response: {
      success: true,
      appId: 'my-app',
      appName: 'My App',
      featureId: 'new-shop',
      featureName: 'New Shop UI',
      value: true,
    },
  },
  'luxatlasmap-list': {
    method: 'GET',
    path: '/luxatlasmap',
    requiresJwt: false,
    description: 'Liste les story maps (résumés : mapId, title, dates).',
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    response: {
      success: true,
      maps: [{ mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d', title: 'The Gilded Threshold', createdAt: '2026-11-20T10:00:00.000Z', updatedAt: '2026-11-20T10:00:00.000Z' }],
    },
  },
  'luxatlasmap-get': {
    method: 'GET',
    path: '/luxatlasmap/:mapId',
    requiresJwt: false,
    description: 'Retourne une story map complète (chapitres + cartes) avec son updatedAt.',
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    params: [{ name: 'mapId', note: 'identifiant renvoyé par POST /luxatlasmap' }],
    response: {
      success: true,
      map: { mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d', updatedAt: '2026-11-20T10:00:00.000Z', schemaVersion: 1, title: 'The Gilded Threshold', chapters: ['…'], cards: ['…'] },
    },
  },
  'luxatlasmap-create': {
    method: 'POST',
    path: '/luxatlasmap',
    requiresJwt: false,
    description: 'Crée une story map. Le serveur génère et renvoie le mapId.',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      schemaVersion: 1,
      title: 'The Gilded Threshold',
      chapters: [{ id: '6b1d2a10-4c0e-4a1a-8f11-000000000001', title: 'Prologue', order: 0 }],
      cards: [
        {
          id: '6b1d2a10-4c0e-4a1a-8f11-100000000001',
          title: 'The Night Ferry',
          icon: '⛴',
          description: 'The player boards the last ferry to a city that is not on any chart.',
          gameplayIdea: {
            category: 'Traversal',
            difficulty: 'Easy',
            durationEstimate: '4 min',
            systemsRequired: ['Boat locomotion'],
            freeText: 'A quiet ride.',
          },
          extraData: 'Mood: wet brass and low thunder.',
          linkedTo: [],
          chapterId: '6b1d2a10-4c0e-4a1a-8f11-000000000001',
          order: 0,
          position: { x: 48, y: 80 },
        },
      ],
    },
    bodyNote: 'Corps max 10 Mo. Les ids sont des UUID générés par le client ; linkedTo et chapterId doivent référencer des éléments existants.',
    response: { success: true, mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d', createdAt: '2026-11-20T10:00:00.000Z', updatedAt: '2026-11-20T10:00:00.000Z' },
  },
  'luxatlasmap-update': {
    method: 'PUT',
    path: '/luxatlasmap/:mapId',
    requiresJwt: false,
    description: 'Remplace entièrement une story map. updatedAt optionnel : renvoie 409 si la map a changé entre-temps.',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    params: [{ name: 'mapId', note: 'identifiant de la map' }],
    body: {
      schemaVersion: 1,
      title: 'The Gilded Threshold',
      chapters: [{ id: '6b1d2a10-4c0e-4a1a-8f11-000000000001', title: 'Prologue', order: 0 }],
      cards: [
        {
          id: '6b1d2a10-4c0e-4a1a-8f11-100000000001',
          title: 'The Night Ferry',
          icon: '⛴',
          description: 'The player boards the last ferry to a city that is not on any chart.',
          gameplayIdea: {
            category: 'Traversal',
            difficulty: 'Easy',
            durationEstimate: '4 min',
            systemsRequired: ['Boat locomotion'],
            freeText: 'A quiet ride.',
          },
          extraData: 'Mood: wet brass and low thunder.',
          linkedTo: [],
          chapterId: '6b1d2a10-4c0e-4a1a-8f11-000000000001',
          order: 0,
          position: { x: 48, y: 80 },
        },
      ],
    },
    bodyNote: 'Ajoutez updatedAt (reçu au dernier GET/POST/PUT) pour activer le verrou optimiste.',
    response: { success: true, mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d', updatedAt: '2026-11-20T11:00:00.000Z' },
  },
  'luxatlasmap-update-card': {
    method: 'PATCH',
    path: '/luxatlasmap/:mapId/cards/:cardId',
    requiresJwt: false,
    description: "Modifie une seule carte d'une story map, sans renvoyer le reste de la map. Seuls les champs fournis changent.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    params: [
      { name: 'mapId', note: 'identifiant de la map' },
      { name: 'cardId', note: 'identifiant de la carte' },
    ],
    body: {
      title: 'The Night Ferry (revised)',
      position: { x: 60, y: 90 },
    },
    bodyNote:
      "`updatedAt` optionnel. `position` et `gameplayIdea`, si fournis, remplacent tout le champ (pas de fusion profonde) : incluez toutes les clés à conserver. L'id de la carte ne peut pas être changé.",
    response: {
      success: true,
      mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d',
      updatedAt: '2026-11-20T11:05:00.000Z',
      card: { id: '6b1d2a10-4c0e-4a1a-8f11-100000000001', title: 'The Night Ferry (revised)' },
    },
  },
  'luxatlasmap-clear': {
    method: 'DELETE',
    path: '/luxatlasmap/:mapId/content',
    requiresJwt: false,
    description: 'Vide une story map (chapters et cards) en gardant le document (mapId, title, createdAt).',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    params: [{ name: 'mapId', note: 'identifiant de la map' }],
    body: {},
    bodyNote: '`updatedAt` optionnel (reçu au dernier GET/POST/PUT) pour activer le verrou optimiste.',
    response: { success: true, mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d', updatedAt: '2026-11-20T11:10:00.000Z' },
  },
  'luxatlasmap-delete': {
    method: 'DELETE',
    path: '/luxatlasmap/:mapId',
    requiresJwt: false,
    description: 'Supprime une story map entièrement (contenu et document).',
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    params: [{ name: 'mapId', note: 'identifiant de la map' }],
    body: {},
    bodyNote: '`updatedAt` optionnel (reçu au dernier GET/POST/PUT) pour activer le verrou optimiste.',
    response: { success: true, mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d' },
  },
  'luxatlasmap-delete-card': {
    method: 'DELETE',
    path: '/luxatlasmap/:mapId/cards/:cardId',
    requiresJwt: false,
    description: "Supprime une carte d'une story map. Retire aussi son id des linkedTo des autres cartes.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    params: [
      { name: 'mapId', note: 'identifiant de la map' },
      { name: 'cardId', note: 'identifiant de la carte' },
    ],
    body: {},
    bodyNote: '`updatedAt` optionnel (reçu au dernier GET/POST/PUT) pour activer le verrou optimiste.',
    response: { success: true, mapId: '0b9f5c1e-7d2a-4c3b-9a41-5e6f7a8b9c0d', updatedAt: '2026-11-20T11:15:00.000Z' },
  },
  'visit-post': {
    method: 'POST',
    path: '/visit',
    requiresJwt: false,
    description:
      "Enregistre une visite (url, langue, origine). L'IP et le user-agent sont lus automatiquement depuis la requête.",
    docHeaders: [
      { name: 'x-api-key', value: '<votre clé API>' },
      { name: 'Content-Type', value: 'application/json' },
    ],
    body: {
      url: 'https://my-game.com/home',
      lang: 'fr-FR',
      origin: 'https://my-game.com',
    },
    response: { status: 'ok' },
  },
  'visit-get': {
    method: 'GET',
    path: '/visit',
    requiresJwt: false,
    description: 'Liste les 500 dernières visites enregistrées.',
    docHeaders: [{ name: 'x-api-key', value: '<votre clé API>' }],
    response: {
      status: 'ok',
      visits: [{ ip: '203.0.113.4', agent: 'Mozilla/5.0…', url: 'https://my-game.com/home', createdAt: '2026-07-29T12:00:00.000Z' }],
    },
  },
};
