import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildLuxAtlasMapMcpServer } from './luxatlasmap-mcp.server.js';

const router = Router();

/**
 * Stateless Streamable HTTP MCP endpoint (POST-only; no session/SSE resume
 * support). A fresh server + transport per request avoids request-id
 * collisions across concurrent callers and keeps this safe to run behind
 * multiple app instances, since no session state is kept in memory.
 *
 * Mounted behind mcpAuth + checkOriginAllowed in app.js.
 */
router.post('/', async (req, res, next) => {
  const server = buildLuxAtlasMapMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

  res.on('close', () => {
    transport.close();
    server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    next(err);
  }
});

export default router;
