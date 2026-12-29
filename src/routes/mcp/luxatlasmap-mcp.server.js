import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  listMapsData,
  getMapData,
  createMapData,
  updateMapData,
  updateCardData,
  clearMapData,
  deleteMapData,
  deleteCardData,
} from '../luxatlasmap/luxatlasmap.service.js';
import { isUuid } from '../luxatlasmap/luxatlasmap.validator.js';

const toolError = (err) => ({
  content: [{ type: 'text', text: err.message }],
  isError: true,
});

// zod's own `.uuid()` enforces strict RFC 4122 version/variant bits, which is
// stricter than the REST API's `isUuid` (luxatlasmap.validator.js). Using
// that same check here means an id either surface accepts, the other does
// too — no drift between what REST and MCP will take.
const uuidSchema = z.string().refine(isUuid, { message: 'must be a UUID' });

const chaptersSchema = z.array(z.record(z.string(), z.unknown())).describe('Array of { id, title, order }.');
const cardsSchema = z
  .array(z.record(z.string(), z.unknown()))
  .describe(
    'Array of { id, title, chapterId, order, position: {x,y}, icon?, description?, ' +
      'gameplayIdea?, extraData?, linkedTo? }.',
  );

/**
 * Builds a fresh MCP server exposing the Lux Atlas Map API as tools, for AI
 * agents (Claude, Codex, ...).
 *
 * Reuses the same service functions as the REST controller, so tool
 * behavior (validation, optimistic locking, error messages) never drifts
 * from the REST API's.
 */
export function buildLuxAtlasMapMcpServer() {
  const server = new McpServer({ name: 'luxatlasmap', version: '1.0.0' });

  server.registerTool(
    'list_lux_atlas_maps',
    {
      title: 'List Lux Atlas Maps',
      description:
        'Lists Lux Atlas story maps as summaries (mapId, title, createdAt, updatedAt). ' +
        'Does not include chapters or cards — call get_lux_atlas_map for full content.',
      inputSchema: {},
    },
    async () => {
      const maps = await listMapsData();
      return { content: [{ type: 'text', text: JSON.stringify({ maps }, null, 2) }] };
    },
  );

  server.registerTool(
    'get_lux_atlas_map',
    {
      title: 'Get Lux Atlas Map',
      description:
        'Fetches one Lux Atlas story map in full, including its chapters and cards. ' +
        'Use a mapId returned by list_lux_atlas_maps.',
      inputSchema: {
        mapId: uuidSchema.describe('The map id, as returned by list_lux_atlas_maps.'),
      },
    },
    async ({ mapId }) => {
      try {
        const map = await getMapData(mapId);
        return { content: [{ type: 'text', text: JSON.stringify({ map }, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'update_lux_atlas_map',
    {
      title: 'Update Lux Atlas Map',
      description:
        'Replaces the full content (schemaVersion, title, chapters, cards) of an EXISTING Lux Atlas ' +
        'story map. Use create_lux_atlas_map to make a new one instead. `updatedAt` is required and must ' +
        'be the value last seen from get_lux_atlas_map or list_lux_atlas_maps: if the stored map changed ' +
        'since, the call is rejected with a conflict instead of overwriting it — re-read the map and retry.',
      inputSchema: {
        mapId: uuidSchema.describe('The map id to update.'),
        updatedAt: z
          .string()
          .min(1)
          .describe(
            'ISO timestamp last seen for this map (from get_lux_atlas_map/list_lux_atlas_maps). ' +
              'Required to prevent blindly overwriting concurrent changes.',
          ),
        schemaVersion: z.number().int(),
        title: z.string().min(1),
        chapters: chaptersSchema,
        cards: cardsSchema,
      },
    },
    async ({ mapId, ...body }) => {
      try {
        const result = await updateMapData(mapId, body);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'create_lux_atlas_map',
    {
      title: 'Create Lux Atlas Map',
      description:
        'Creates a new Lux Atlas story map (schemaVersion, title, chapters, cards). The server generates ' +
        'and returns the new mapId — never invent one. Use update_lux_atlas_map to change an existing map.',
      inputSchema: {
        schemaVersion: z.number().int(),
        title: z.string().min(1),
        chapters: chaptersSchema,
        cards: cardsSchema,
      },
    },
    async (body) => {
      try {
        const result = await createMapData(body);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'update_lux_atlas_card',
    {
      title: 'Update Lux Atlas Card',
      description:
        'Patches one card inside an existing Lux Atlas story map, without resending the rest of the map. ' +
        'Only the fields you include change. `position` and `gameplayIdea`, if included, replace that ' +
        'whole field rather than merging into it — include every key of one you want kept. `updatedAt` is ' +
        'optional (from get_lux_atlas_map/list_lux_atlas_maps): if given and stale, the call is rejected ' +
        'with a conflict before the patch is applied. Either way, the call is always safe against a ' +
        'change that happens concurrently with it.',
      inputSchema: {
        mapId: uuidSchema.describe('The map id containing the card.'),
        cardId: uuidSchema.describe('The id of the card to update.'),
        updatedAt: z
          .string()
          .min(1)
          .optional()
          .describe('Optional ISO timestamp last seen for this map, for an earlier staleness check.'),
        title: z.string().min(1).optional(),
        icon: z.string().optional(),
        description: z.string().optional(),
        extraData: z.string().optional(),
        chapterId: uuidSchema.optional().describe('Move the card to a different chapter.'),
        order: z.number().int().optional(),
        position: z
          .object({ x: z.number(), y: z.number() })
          .optional()
          .describe('Replaces the whole position — include both x and y.'),
        linkedTo: z.array(uuidSchema).optional(),
        gameplayIdea: z
          .object({
            category: z.string().optional(),
            difficulty: z.string().optional(),
            durationEstimate: z.string().optional(),
            systemsRequired: z.array(z.string()).optional(),
            freeText: z.string().optional(),
          })
          .optional()
          .describe(
            'Replaces the whole gameplayIdea object — any key left out is cleared, not kept.',
          ),
      },
    },
    async ({ mapId, cardId, ...patch }) => {
      try {
        const result = await updateCardData(mapId, cardId, patch);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'clear_lux_atlas_map',
    {
      title: 'Clear Lux Atlas Map',
      description:
        'Empties a Lux Atlas story map\'s chapters and cards, keeping the map document itself ' +
        '(mapId, title, createdAt). `updatedAt` is optional (from get_lux_atlas_map/list_lux_atlas_maps): ' +
        'if given and stale, the call is rejected with a conflict instead of clearing.',
      inputSchema: {
        mapId: uuidSchema.describe('The map id to clear.'),
        updatedAt: z
          .string()
          .min(1)
          .optional()
          .describe('Optional ISO timestamp last seen for this map, to guard against a stale clear.'),
      },
    },
    async ({ mapId, updatedAt }) => {
      try {
        const result = await clearMapData(mapId, { updatedAt });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'delete_lux_atlas_map',
    {
      title: 'Delete Lux Atlas Map',
      description:
        'Deletes a Lux Atlas story map entirely (its content and the map document itself). ' +
        '`updatedAt` is optional (from get_lux_atlas_map/list_lux_atlas_maps): if given and stale, the ' +
        'call is rejected with a conflict instead of deleting.',
      inputSchema: {
        mapId: uuidSchema.describe('The map id to delete.'),
        updatedAt: z
          .string()
          .min(1)
          .optional()
          .describe('Optional ISO timestamp last seen for this map, to guard against a stale delete.'),
      },
    },
    async ({ mapId, updatedAt }) => {
      try {
        const result = await deleteMapData(mapId, { updatedAt });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    'delete_lux_atlas_card',
    {
      title: 'Delete Lux Atlas Card',
      description:
        'Deletes one card from a Lux Atlas story map. Also strips the deleted card\'s id from every ' +
        'other card\'s `linkedTo`, so the map stays valid. `updatedAt` is optional (from ' +
        'get_lux_atlas_map/list_lux_atlas_maps): if given and stale, the call is rejected with a conflict ' +
        'before the delete is applied. Either way, the call is always safe against a change that happens ' +
        'concurrently with it.',
      inputSchema: {
        mapId: uuidSchema.describe('The map id containing the card.'),
        cardId: uuidSchema.describe('The id of the card to delete.'),
        updatedAt: z
          .string()
          .min(1)
          .optional()
          .describe('Optional ISO timestamp last seen for this map, for an earlier staleness check.'),
      },
    },
    async ({ mapId, cardId, updatedAt }) => {
      try {
        const result = await deleteCardData(mapId, cardId, { updatedAt });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  return server;
}
