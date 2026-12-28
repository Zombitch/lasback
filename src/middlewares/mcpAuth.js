import { config } from '../utils/configLoader.js';
import { timingSafeEqual } from './apiKeyAuth.js';

/**
 * Bearer-token gate for MCP (Model Context Protocol) servers. Separate from
 * apiKeyAuth/config.apiKeys so agent credentials can be rotated or revoked
 * independently of the REST API's own keys.
 */
export function mcpAuth(req, res, next) {
  const authHeader = req.header('authorization');

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.set('WWW-Authenticate', 'Bearer');
    return res.status(401).json({
      success: false,
      message: 'Missing or invalid Authorization header',
    });
  }

  const token = authHeader.slice(7).trim();
  const isValid = config.mcpApiKeys.some((key) => timingSafeEqual(key, token));

  if (!isValid) {
    res.set('WWW-Authenticate', 'Bearer');
    return res.status(401).json({
      success: false,
      message: 'Invalid MCP token',
    });
  }

  next();
}
